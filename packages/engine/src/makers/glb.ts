// A made model as a `.glb` file (docs/design/E27-asset-contracts.md sections 2 and 3). The same model always gives the same bytes: places are
// rounded to a hundredth of a millimetre and colours to 16 bits, so the last digits of a sine do not reach the file. Its names are the ones
// that artgen's models use, so everything that draws those draws these: `<id>_LOD0`, `socket_<name>` and `extras.artgen`.

import { Color } from 'three';
import { modelProblems } from './problems.ts';
import { type Clip, type MadeModel, type ModelPart, type Surface } from './types.ts';

const PLACE = 1e5;
const TURN = 1e6;
const round = (v: number, steps: number): number => Math.round(v * steps) / steps + 0;

/** The parts of one surface, joined. */
interface Joined {
  surface: Surface;
  positions: number[];
  normals: number[];
  colors: number[];
  joints: number[];
  weights: number[];
  indices: number[];
}

/** What the engine needs to know of a model without opening its file: a `model` record's fields. */
export interface ModelFacts {
  height: number;
  /** The least x, y and z, then the greatest, at rest. */
  bounds: [number, number, number, number, number, number];
  triangles: number;
  rigged: boolean;
  clips: Record<string, { duration: number; loop: boolean }>;
}

export function modelFacts(model: MadeModel): ModelFacts {
  const bounds: ModelFacts['bounds'] = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  let triangles = 0;
  for (const p of model.parts) {
    triangles += p.triangles.length / 3;
    for (let i = 0; i < p.positions.length; i++) {
      const v = round(p.positions[i]!, PLACE), axis = i % 3;
      bounds[axis] = Math.min(bounds[axis]!, v);
      bounds[axis + 3] = Math.max(bounds[axis + 3]!, v);
    }
  }
  const clips = Object.fromEntries(Object.entries(model.clips ?? {}).map(([state, { duration, loop }]) => [state, { duration, loop }]));
  return { height: bounds[4], bounds, triangles, rigged: Object.keys(clips).length > 0, clips };
}

const linear = new Color();
/** A colour in light's own scale, as glTF wants it, in 16-bit steps. */
function linearSteps(color: number): [number, number, number] {
  linear.setHex(color);
  return [Math.round(linear.r * 65535), Math.round(linear.g * 65535), Math.round(linear.b * 65535)];
}

/** The four bones that a vertex follows, and how much. */
function followed(part: ModelPart, vertex: number, boneAt: ReadonlyMap<string, number>): [number, number][] {
  if (part.skin === undefined) return part.bone === undefined ? [] : [[boneAt.get(part.bone)!, 1]];
  const n = part.skin.bones.length;
  const all = part.skin.bones.map((b, i): [number, number] => [boneAt.get(b)!, part.skin!.weights[vertex * n + i]!]).filter(([, w]) => w > 0);
  const sum = all.reduce((s, [, w]) => s + w, 0);
  return all.map(([b, w]) => [b, w / sum]);
}

function join(into: Joined, part: ModelPart, boneAt: ReadonlyMap<string, number>): void {
  const at = (v: number): [number, number, number] => [part.positions[v * 3]!, part.positions[v * 3 + 1]!, part.positions[v * 3 + 2]!];
  const add = (v: number, normal: readonly [number, number, number]): void => {
    into.positions.push(...at(v).map((c) => round(c, PLACE)));
    into.normals.push(...normal.map((c) => round(c, TURN)));
    into.colors.push(...linearSteps(typeof part.color === 'number' ? part.color : part.color[v]!), 65535);
    if (boneAt.size === 0) return;
    const bones = followed(part, v, boneAt);
    for (let i = 0; i < 4; i++) {
      into.joints.push(bones[i]?.[0] ?? 0);
      into.weights.push(round(bones[i]?.[1] ?? 0, TURN));
    }
  };
  const first = into.positions.length / 3;
  if (part.normals !== undefined) {
    for (let v = 0; v < part.positions.length / 3; v++) add(v, [part.normals[v * 3]!, part.normals[v * 3 + 1]!, part.normals[v * 3 + 2]!]);
    for (let i = 0; i < part.triangles.length; i++) into.indices.push(first + part.triangles[i]!);
    return;
  }
  // Flat: each triangle has vertices of its own, which share its direction.
  for (let t = 0; t < part.triangles.length; t += 3) {
    const corners = [part.triangles[t]!, part.triangles[t + 1]!, part.triangles[t + 2]!];
    const normal = faceNormal(at(corners[0]!), at(corners[1]!), at(corners[2]!)) ?? [0, 1, 0];
    for (const [i, v] of corners.entries()) {
      add(v, normal);
      into.indices.push(first + t + i);
    }
  }
}

type Vec = readonly [number, number, number];

/** The direction that a triangle faces, or undefined for one with no area. */
export function faceNormal(a: Vec, b: Vec, c: Vec): [number, number, number] | undefined {
  const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]] as const, v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]] as const;
  const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]] as const;
  const length = Math.sqrt(n[0] * n[0] + n[1] * n[1] + n[2] * n[2]);
  return length > 1e-12 ? [n[0] / length, n[1] / length, n[2] / length] : undefined;
}

const FLOAT = 5126, SHORT = 5123, INT = 5125;
const WIDTH: Record<string, number> = { SCALAR: 1, VEC3: 3, VEC4: 4, MAT4: 16 };

/** Collects a file's numbers, each list from a multiple of four bytes on. */
class Numbers {
  readonly views: object[] = [];
  readonly accessors: object[] = [];
  readonly #parts: Uint8Array[] = [];
  length = 0;

  add(values: readonly number[], type: 'SCALAR' | 'VEC3' | 'VEC4' | 'MAT4', component: number, extra: object = {}): number {
    const size = component === SHORT ? 2 : 4;
    const bytes = new Uint8Array(Math.ceil((values.length * size) / 4) * 4);
    const view = new DataView(bytes.buffer);
    values.forEach((v, i) => {
      if (component === FLOAT) view.setFloat32(i * 4, v, true);
      else if (component === SHORT) view.setUint16(i * 2, v, true);
      else view.setUint32(i * 4, v, true);
    });
    this.views.push({ buffer: 0, byteOffset: this.length, byteLength: values.length * size });
    this.#parts.push(bytes);
    this.length += bytes.length;
    this.accessors.push({ bufferView: this.views.length - 1, componentType: component, count: values.length / WIDTH[type]!, type, ...extra });
    return this.accessors.length - 1;
  }

  bytes(): Uint8Array {
    const out = new Uint8Array(this.length);
    let at = 0;
    for (const p of this.#parts) { out.set(p, at); at += p.length; }
    return out;
  }
}

/** The least and greatest of each axis, as glTF asks for positions and times. Single precision, as the file holds them. */
function range(values: readonly number[], width: number): { min: number[]; max: number[] } {
  const min = Array<number>(width).fill(Infinity), max = Array<number>(width).fill(-Infinity);
  values.forEach((v, i) => {
    const f = Math.fround(v);
    min[i % width] = Math.min(min[i % width]!, f);
    max[i % width] = Math.max(max[i % width]!, f);
  });
  return { min, max };
}

/** Writes a model as a `.glb` file. Throws, saying why, for one that is not whole. */
export function modelFile(id: string, model: MadeModel): Uint8Array {
  const problems = modelProblems(model);
  if (problems.length > 0) throw new Error(`model "${id}": ${problems.join('; ')}`);
  const bones = model.bones ?? [];
  const boneAt = new Map(bones.map((b, i) => [b.name, i]));
  const joined = new Map<string, Joined>();
  for (const part of model.parts) {
    const name = part.surface ?? '';
    let into = joined.get(name);
    if (into === undefined) {
      into = { surface: name === '' ? {} : model.surfaces![name]!, positions: [], normals: [], colors: [], joints: [], weights: [], indices: [] };
      joined.set(name, into);
    }
    join(into, part, boneAt);
  }

  const numbers = new Numbers();
  const materials: object[] = [];
  const primitives = [...joined].map(([name, j]) => {
    const { rough = 1, metal = 0, glow, bothSides = false } = j.surface;
    materials.push({
      name: name === '' ? 'plain' : name, pbrMetallicRoughness: { roughnessFactor: rough, metallicFactor: metal },
      ...(glow === undefined ? {} : { emissiveFactor: linearSteps(glow).map((c) => c / 65535) }), ...(bothSides ? { doubleSided: true } : {}),
    });
    return {
      attributes: {
        POSITION: numbers.add(j.positions, 'VEC3', FLOAT, range(j.positions, 3)),
        NORMAL: numbers.add(j.normals, 'VEC3', FLOAT),
        COLOR_0: numbers.add(j.colors, 'VEC4', SHORT, { normalized: true }),
        ...(bones.length === 0 ? {} : { JOINTS_0: numbers.add(j.joints, 'VEC4', SHORT), WEIGHTS_0: numbers.add(j.weights, 'VEC4', FLOAT) }),
      },
      indices: numbers.add(j.indices, 'SCALAR', INT),
      material: materials.length - 1,
    };
  });

  // The nodes: the model, its mesh, its bones, its sockets.
  const facts = modelFacts(model);
  const level = `${id}_LOD0`;
  const nodes: { name: string; children?: number[]; [field: string]: unknown }[] = [{ name: id, children: [] }, { name: level, mesh: 0 }];
  const under = (parent: number, node: number): void => { (nodes[parent]!.children ??= []).push(node); };
  under(0, 1);
  const boneNode = (name: string): number => 2 + boneAt.get(name)!;
  const from = (bone: string | undefined): Vec => (bone === undefined ? [0, 0, 0] : bones[boneAt.get(bone)!]!.at);
  const offset = (at: Vec, parent: string | undefined): number[] => at.map((c, i) => round(c - from(parent)[i]!, PLACE));
  for (const b of bones) nodes.push({ name: b.name, translation: offset(b.at, b.parent) });
  for (const b of bones) under(b.parent === undefined ? 0 : boneNode(b.parent), boneNode(b.name));
  for (const [name, s] of Object.entries(model.sockets ?? {})) {
    nodes.push({ name: `socket_${name}`, translation: offset(s.at, s.bone) });
    under(s.bone === undefined ? 0 : boneNode(s.bone), nodes.length - 1);
  }

  const skins = bones.length === 0 ? [] : [{
    joints: bones.map((b) => boneNode(b.name)),
    inverseBindMatrices: numbers.add(bones.flatMap((b) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, ...b.at.map((c) => round(-c, PLACE)), 1]), 'MAT4', FLOAT),
  }];
  if (skins.length > 0) nodes[1]!['skin'] = 0;

  const animations = Object.entries(model.clips ?? {}).map(([name, clip]) => animation(name, clip, numbers, boneNode, (bone) => {
    const b = bones[boneAt.get(bone)!]!;
    return offset(b.at, b.parent);
  }));
  const binary = numbers.bytes();
  const json = {
    asset: { version: '2.0', generator: 'display-engine' },
    extras: {
      artgen: {
        metresPerUnit: 1, triangles: facts.triangles,
        lods: [{ node: 1, name: level, triangles: facts.triangles, budget: facts.triangles, distance: 0 }],
        ...(facts.rigged ? { rig: { plan: 'made', set: 'made', height: facts.height, bones: bones.map((b) => b.name) } } : {}),
        clips: Object.fromEntries(Object.entries(model.clips ?? {}).map(([s, c]) => [s, {
          duration: c.duration, loop: c.loop, keys: Math.max(...c.tracks.map((t) => t.times.length)),
        }])),
      },
    },
    scene: 0, scenes: [{ nodes: [0] }], nodes, meshes: [{ name: level, primitives }], materials,
    ...(skins.length > 0 ? { skins } : {}), ...(animations.length > 0 ? { animations } : {}),
    accessors: numbers.accessors, bufferViews: numbers.views, buffers: [{ byteLength: binary.length }],
  };
  return glb(json, binary);
}

/** One clip. Every track gets a key at the clip's end, since a glTF clip is as long as its last key. */
function animation(name: string, clip: Clip, numbers: Numbers, nodeOf: (bone: string) => number, rest: (bone: string) => number[]): object {
  const samplers: object[] = [], channels: object[] = [];
  for (const t of clip.tracks) {
    const width = t.what === 'turn' ? 4 : 3;
    const base = t.what === 'turn' ? [0, 0, 0, 0] : rest(t.bone);
    const times = Array.from(t.times, (v) => round(Math.min(v, clip.duration), TURN));
    const values = Array.from(t.values, (v, i) => round(base[i % width]! + v, TURN));
    const end = round(clip.duration, TURN);
    if (times.at(-1)! < end) {
      times.push(end);
      values.push(...values.slice(-width));
    }
    samplers.push({
      input: numbers.add(times, 'SCALAR', FLOAT, range(times, 1)), output: numbers.add(values, width === 4 ? 'VEC4' : 'VEC3', FLOAT), interpolation: 'LINEAR',
    });
    channels.push({ sampler: samplers.length - 1, target: { node: nodeOf(t.bone), path: t.what === 'turn' ? 'rotation' : 'translation' } });
  }
  return { name, samplers, channels };
}

function glb(json: object, binary: Uint8Array): Uint8Array {
  const text = new TextEncoder().encode(JSON.stringify(json));
  const jsonLength = Math.ceil(text.length / 4) * 4;
  const out = new Uint8Array(12 + 8 + jsonLength + 8 + binary.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, 0x46546c67, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, out.length, true);
  view.setUint32(12, jsonLength, true);
  view.setUint32(16, 0x4e4f534a, true);
  out.fill(0x20, 20, 20 + jsonLength);
  out.set(text, 20);
  view.setUint32(20 + jsonLength, binary.length, true);
  view.setUint32(24 + jsonLength, 0x004e4942, true);
  out.set(binary, 28 + jsonLength);
  return out;
}
