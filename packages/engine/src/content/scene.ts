// Data files and glTF scenes for the compiler (docs/design/E12-levels-from-maps.md sections 2.1 and 5). The compiler
// reads a file once through `DataFiles`; `.json` and `.gltf` files are parsed, and a `.glb` gives its JSON chunk. A
// scene's nodes that name a prefab become spawns.

import { Matrix4, Quaternion, Vector3 } from 'three';
import { type SaveValue } from '../core/index.ts';

/** Where the compiler reads data files: the content layer folders, then the game's asset folder. */
export interface DataFiles {
  /** The file's bytes, or undefined when no folder holds it. */
  read(path: string): Uint8Array | undefined;
  /** The folders searched, for the message when a file is missing. */
  readonly searched: readonly string[];
}

/** Data files held in memory, for tests. */
export function memoryFiles(files: Record<string, string | Uint8Array>): DataFiles {
  const encoder = new TextEncoder();
  return {
    read: (path) => {
      const f = files[path];
      return f === undefined ? undefined : typeof f === 'string' ? encoder.encode(f) : f;
    },
    searched: ['(memory)'],
  };
}

const GLB_MAGIC = 0x46546c67;
const CHUNK_JSON = 0x4e4f534a;

/** A data file's parsed form: JSON as JSON, a glTF binary as its JSON chunk. Throws with a reason. */
export function parseDataFile(path: string, bytes: Uint8Array): SaveValue {
  if (path.toLowerCase().endsWith('.glb')) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (bytes.byteLength < 20 || view.getUint32(0, true) !== GLB_MAGIC) throw new Error('it is not a glTF binary file');
    const length = view.getUint32(12, true);
    if (view.getUint32(16, true) !== CHUNK_JSON) throw new Error('its first chunk is not JSON');
    return JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + length))) as SaveValue;
  }
  return JSON.parse(new TextDecoder().decode(bytes)) as SaveValue;
}

/** One node of a scene that names a prefab, in the scene's space. */
export interface ScenePlacement {
  prefab: string;
  /** `extras.name`, else null. */
  name: string | null;
  /** `extras.zone`: a new name for the prefab's zone. */
  zone: string | null;
  position: [number, number, number];
  rotation: [number, number, number, number];
  scale: [number, number, number];
  /** The node's mesh bounds in its own space, before its scale, when it has a mesh. */
  bounds: { min: [number, number, number]; max: [number, number, number] } | null;
}

interface GltfNode {
  name?: string;
  children?: number[];
  mesh?: number;
  matrix?: number[];
  translation?: number[];
  rotation?: number[];
  scale?: number[];
  extras?: Record<string, unknown>;
}
interface Gltf {
  scene?: number;
  scenes?: { nodes?: number[] }[];
  nodes?: GltfNode[];
  meshes?: { primitives: { attributes: Record<string, number> }[] }[];
  accessors?: { min?: number[]; max?: number[] }[];
}

/** The prefab a node names: `extras.prefab`, or a name `@<prefab>` with a Blender `.001` suffix dropped. */
function prefabOf(node: GltfNode): string | null {
  const fromExtras = node.extras?.['prefab'];
  if (typeof fromExtras === 'string' && fromExtras !== '') return fromExtras;
  const name = node.name ?? '';
  if (name.startsWith('@')) return name.slice(1).replace(/\.\d+$/, '');
  return null;
}

function localMatrix(node: GltfNode): Matrix4 {
  const m = new Matrix4();
  if (node.matrix !== undefined && node.matrix.length === 16) return m.fromArray(node.matrix);
  const t = node.translation ?? [0, 0, 0], r = node.rotation ?? [0, 0, 0, 1], s = node.scale ?? [1, 1, 1];
  return m.compose(new Vector3(t[0], t[1], t[2]), new Quaternion(r[0], r[1], r[2], r[3]), new Vector3(s[0], s[1], s[2]));
}

function meshBounds(gltf: Gltf, mesh: number): ScenePlacement['bounds'] {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (const prim of gltf.meshes?.[mesh]?.primitives ?? []) {
    const acc = gltf.accessors?.[prim.attributes['POSITION'] ?? -1];
    if (acc?.min === undefined || acc.max === undefined) continue;
    for (let i = 0; i < 3; i++) { min[i] = Math.min(min[i]!, acc.min[i]!); max[i] = Math.max(max[i]!, acc.max[i]!); }
  }
  if (!Number.isFinite(min[0])) return null;
  return { min: min as [number, number, number], max: max as [number, number, number] };
}

const clean = (n: number): number => {
  const r = Math.round(n * 1e6) / 1e6;
  return r === 0 ? 0 : r;
};

/** Every node of the default scene that names a prefab, with its transform composed through its parents. */
export function scenePlacements(json: SaveValue): ScenePlacement[] {
  const gltf = json as unknown as Gltf;
  const nodes = gltf.nodes ?? [];
  const roots = gltf.scenes?.[gltf.scene ?? 0]?.nodes ?? nodes.map((_, i) => i);
  const out: ScenePlacement[] = [];
  const p = new Vector3(), q = new Quaternion(), s = new Vector3();
  const walk = (index: number, parent: Matrix4, depth: number): void => {
    const node = nodes[index];
    if (node === undefined || depth > 64) return;
    const world = parent.clone().multiply(localMatrix(node));
    const prefab = prefabOf(node);
    if (prefab !== null) {
      world.decompose(p, q, s);
      const name = node.extras?.['name'], zone = node.extras?.['zone'];
      out.push({
        prefab,
        name: typeof name === 'string' ? name : null,
        zone: typeof zone === 'string' ? zone : null,
        position: [clean(p.x), clean(p.y), clean(p.z)],
        rotation: [clean(q.x), clean(q.y), clean(q.z), clean(q.w)],
        scale: [clean(s.x), clean(s.y), clean(s.z)],
        bounds: node.mesh === undefined ? null : meshBounds(gltf, node.mesh),
      });
    }
    for (const child of node.children ?? []) walk(child, world, depth + 1);
  };
  for (const r of roots) walk(r, new Matrix4(), 0);
  return out;
}
