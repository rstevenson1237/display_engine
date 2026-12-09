// The recipe for public/assets/models/scenes/hall.glb, the glTF scene the `hall` level imports
// (docs/design/E12-levels-from-maps.md section 5). A level editor such as Blender would write the same kind of file:
// meshes that are only drawn, and nodes whose names (`@<prefab>`) or extras name a prefab to spawn there.
//
//   node examples/depths/recipes/hall-scene.ts
//
// The hall is 12 × 16 m. A wall with a doorway splits it; the door in the doorway is locked, and a level rule opens it
// when the player steps on the plate in the south half.

import { writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';

interface Box { name: string; at: number[]; size: number[]; color: string; extras?: Record<string, string> }
interface Empty { name: string; at: number[]; extras?: Record<string, string> }

const WALL = '#6a6058';
const boxes: Box[] = [
  { name: '@solid', at: [0, -0.1, 0], size: [12, 0.2, 16], color: '#4a4440' },
  { name: '@solid.001', at: [0, 1.5, -8], size: [12.4, 3, 0.4], color: WALL },
  { name: '@solid.002', at: [0, 1.5, 8], size: [12.4, 3, 0.4], color: WALL },
  { name: '@solid.003', at: [-6, 1.5, 0], size: [0.4, 3, 16], color: WALL },
  { name: '@solid.004', at: [6, 1.5, 0], size: [0.4, 3, 16], color: WALL },
  { name: '@solid.005', at: [-3.35, 1.5, 0], size: [5.3, 3, 0.4], color: WALL },
  { name: '@solid.006', at: [3.35, 1.5, 0], size: [5.3, 3, 0.4], color: WALL },
  { name: '@solid.007', at: [0, 2.7, 0], size: [1.4, 0.6, 0.4], color: WALL },
  { name: '@solid.008', at: [-3, 1.5, -4], size: [0.6, 3, 0.6], color: '#7a7068' },
  { name: '@solid.009', at: [3, 1.5, -4], size: [0.6, 3, 0.6], color: '#7a7068' },
  // Only drawn: the plate the trigger sits on.
  { name: 'plate', at: [3, 0.02, 4], size: [1.4, 0.04, 1.4], color: '#b08a3a' },
];
const empties: Empty[] = [
  { name: '@hall-door', at: [0, 0, 0], extras: { name: 'hall-door' } },
  { name: 'pressure-plate', at: [3, 0, 4], extras: { prefab: 'trigger', zone: 'plate' } },
  { name: '@hall-torch', at: [-5.6, 2.2, 4] },
  { name: '@hall-torch.001', at: [5.6, 2.2, -4] },
];

/** A box's 24 corners (four a face, so each face has its own normal), its normals and its 36 indices. */
function boxData(size: number[]): { pos: number[]; nrm: number[]; idx: number[] } {
  const [hx, hy, hz] = size.map((v) => v / 2) as [number, number, number];
  const faces: [number[], number[], number[]][] = [
    [[1, 0, 0], [0, 0, -1], [0, 1, 0]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]],
    [[0, 1, 0], [1, 0, 0], [0, 0, -1]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]],
    [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [-1, 0, 0], [0, 1, 0]],
  ];
  const pos: number[] = [], nrm: number[] = [], idx: number[] = [];
  for (const [n, u, v] of faces) {
    const base = pos.length / 3;
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
      pos.push((n[0]! + a * u[0]! + b * v[0]!) * hx, (n[1]! + a * u[1]! + b * v[1]!) * hy, (n[2]! + a * u[2]! + b * v[2]!) * hz);
      nrm.push(n[0]!, n[1]!, n[2]!);
    }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  return { pos, nrm, idx };
}

function linear(hex: string): number[] {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  return [...c.map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)), 1];
}

const chunks: Buffer[] = [];
let offset = 0;
const bufferViews: object[] = [];
const accessors: object[] = [];
function addView(data: Buffer, target: number): number {
  const pad = (4 - (data.length % 4)) % 4;
  bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: data.length, target });
  chunks.push(data, Buffer.alloc(pad));
  offset += data.length + pad;
  return bufferViews.length - 1;
}

const colors = [...new Set(boxes.map((b) => b.color))];
const materials = colors.map((c) => ({ pbrMetallicRoughness: { baseColorFactor: linear(c), metallicFactor: 0, roughnessFactor: 0.9 } }));
const meshes: object[] = [];
const nodes: object[] = [];
for (const b of boxes) {
  const d = boxData(b.size);
  const half = b.size.map((v) => v / 2);
  const p = addView(Buffer.from(new Float32Array(d.pos).buffer), 34962);
  accessors.push({ bufferView: p, componentType: 5126, count: d.pos.length / 3, type: 'VEC3', min: half.map((v) => -v), max: half });
  const n = addView(Buffer.from(new Float32Array(d.nrm).buffer), 34962);
  accessors.push({ bufferView: n, componentType: 5126, count: d.nrm.length / 3, type: 'VEC3' });
  const i = addView(Buffer.from(new Uint16Array(d.idx).buffer), 34963);
  accessors.push({ bufferView: i, componentType: 5123, count: d.idx.length, type: 'SCALAR' });
  meshes.push({ name: b.name, primitives: [{ attributes: { POSITION: p, NORMAL: n }, indices: i, material: colors.indexOf(b.color) }] });
  nodes.push({ name: b.name, mesh: meshes.length - 1, translation: b.at, ...(b.extras && { extras: b.extras }) });
}
for (const e of empties) nodes.push({ name: e.name, translation: e.at, ...(e.extras && { extras: e.extras }) });

const bin = Buffer.concat(chunks);
const gltf = {
  asset: { version: '2.0', generator: 'display-engine examples/depths/recipes/hall-scene.ts' },
  scene: 0,
  scenes: [{ nodes: nodes.map((_, i) => i) }],
  nodes, meshes, materials, accessors, bufferViews,
  buffers: [{ byteLength: bin.length }],
};
let json = Buffer.from(JSON.stringify(gltf));
json = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, 0x20)]);
const header = Buffer.alloc(12);
header.writeUInt32LE(0x46546c67, 0);
header.writeUInt32LE(2, 4);
header.writeUInt32LE(12 + 8 + json.length + 8 + bin.length, 8);
const chunk = (data: Buffer, type: number): Buffer => {
  const h = Buffer.alloc(8);
  h.writeUInt32LE(data.length, 0);
  h.writeUInt32LE(type, 4);
  return Buffer.concat([h, data]);
};
const out = path.join(import.meta.dirname, '../public/assets/models/scenes/hall.glb');
mkdirSync(path.dirname(out), { recursive: true });
writeFileSync(out, Buffer.concat([header, chunk(json, 0x4e4f534a), chunk(bin, 0x004e4942)]));
console.log(`wrote ${path.relative(process.cwd(), out)}`);
