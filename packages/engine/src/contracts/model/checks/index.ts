// The model contract's checks (docs/design/E27-asset-contracts.md section 4), one for each rule in contracts/model/SKILL.md that a machine can
// judge. They run on every model that the game's makers make.

import { faceNormal } from '../../../makers/glb.ts';
import { modelFacts, modelFile, modelProblems, type MadeModel, type ModelMaker, type ModelPart } from '../../../makers/index.ts';
import { assetsOf, mustHaveStates, percent, sharedChecks, type Asset, type GameAssets } from '../../assets.ts';
import { must, type ContractCheck } from '../../checking.ts';
import { boxOf, furthest, posed } from './pose.ts';

/** How far a height may be from the brief's, as a share of it: what the review page allows too. */
const HEIGHT_SLACK = 0.1;
/** Moments at which each clip is looked at. */
const MOMENTS = 24;

type Each = (a: Asset<ModelMaker>, model: MadeModel, height: number) => void;

function each(rule: string, name: string, run: Each): ContractCheck<GameAssets<ModelMaker>> {
  return {
    rule, name,
    run: async (game) => { for (const a of assetsOf(game)) run(a, a.made, modelFacts(a.made).height); },
  };
}

function* colorsOf(model: MadeModel): Iterable<number> {
  for (const p of model.parts) {
    if (typeof p.color === 'number') yield p.color;
    else yield* Array.from(p.color);
  }
  for (const s of Object.values(model.surfaces ?? {})) if (s.glow !== undefined) yield s.glow;
}

type Vec = [number, number, number];

/** The pieces of a part that hang together, each a list of triangles as three corner places. */
function shells(p: ModelPart): Vec[][][] {
  const place = (v: number): Vec => [p.positions[v * 3]!, p.positions[v * 3 + 1]!, p.positions[v * 3 + 2]!];
  const key = (v: Vec): string => v.map((c) => Math.round(c * 1e5)).join();
  const group = new Map<string, string>();
  const root = (k: string): string => {
    let at = k;
    while (group.get(at) !== at) at = group.get(at)!;
    group.set(k, at);
    return at;
  };
  const triangles: Vec[][] = [];
  for (let t = 0; t < p.triangles.length; t += 3) {
    const corners = [place(p.triangles[t]!), place(p.triangles[t + 1]!), place(p.triangles[t + 2]!)];
    triangles.push(corners);
    const keys = corners.map(key);
    for (const k of keys) if (!group.has(k)) group.set(k, k);
    for (const k of keys) group.set(root(k), root(keys[0]!));
  }
  const out = new Map<string, Vec[][]>();
  for (const corners of triangles) {
    const k = root(key(corners[0]!));
    out.set(k, [...(out.get(k) ?? []), corners]);
  }
  return [...out.values()];
}

/** How far a shell faces outward: 1 for a ball, -1 for one that is inside out, near 0 for a flat sheet. */
function outward(shell: readonly Vec[][]): number {
  const faces = shell.flatMap(([a, b, c]) => {
    const normal = faceNormal(a!, b!, c!);
    if (normal === undefined) return [];
    const u = b!.map((v, i) => v - a![i]!), v = c!.map((w, i) => w - a![i]!);
    const area = Math.hypot(u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!) / 2;
    return [{ normal, area, middle: a!.map((w, i) => (w + b![i]! + c![i]!) / 3) }];
  });
  const total = faces.reduce((s, f) => s + f.area, 0);
  const centre = [0, 1, 2].map((i) => faces.reduce((s, f) => s + f.middle[i]! * f.area, 0) / total);
  let along = 0, all = 0;
  for (const f of faces) {
    const way = f.middle.map((m, i) => m - centre[i]!);
    along += way.reduce((s, w, i) => s + w * f.normal[i]!, 0) * f.area;
    all += Math.hypot(...way) * f.area;
  }
  return all === 0 ? 0 : along / all;
}

function facesOutward(name: string, p: ModelPart, i: number): void {
  if (p.normals !== undefined) {
    for (let t = 0; t < p.triangles.length; t += 3) {
      const at = [p.triangles[t]!, p.triangles[t + 1]!, p.triangles[t + 2]!];
      const [a, b, c] = at.map((v): Vec => [p.positions[v * 3]!, p.positions[v * 3 + 1]!, p.positions[v * 3 + 2]!]) as [Vec, Vec, Vec];
      const face = faceNormal(a, b, c);
      if (face === undefined) continue;
      const along = at.reduce((s, v) => s + face[0] * p.normals![v * 3]! + face[1] * p.normals![v * 3 + 1]! + face[2] * p.normals![v * 3 + 2]!, 0);
      must(along > 0, `${name}: part ${i} has a triangle that faces one way and is lit as if it faced the other`);
    }
  }
  for (const shell of shells(p)) must(outward(shell) > -0.2, `${name}: part ${i} is inside out: its triangles run clockwise as seen from outside`);
}

export const modelChecks: ContractCheck<GameAssets<ModelMaker>>[] = [
  ...sharedChecks<ModelMaker>({
    what: 'model', problems: modelProblems, colors: colorsOf, file: (made) => modelFile('check', made),
    brief: [
      { says: 'how high it is, in height', holds: (b) => b.height > 0 },
      { says: 'how many triangles it may have, in triangles', holds: (b) => b.triangles > 0 },
      { says: 'what it must show at a glance, in reads', holds: (b) => b.reads !== '' },
    ],
  }),
  each('M1', 'it stands on the ground, at its place', ({ name }, model, height) => {
    const { min, max } = boxOf(posed(model));
    must(Math.abs(min[1]) <= height * 0.02, `${name}: its lowest point is ${min[1].toFixed(3)} m from the ground`);
    must(min[0] <= 0 && max[0] >= 0 && min[2] <= 0 && max[2] >= 0, `${name} stands beside its place: x 0 and z 0 are not in it`);
  }),
  each('M2', 'it is as high as its brief says', ({ name, brief }, _model, height) => {
    must(Math.abs(height - brief.height) <= brief.height * HEIGHT_SLACK, `${name} is ${height.toFixed(2)} m high, and its brief says ${brief.height} m`);
  }),
  each('M3', 'it has no more triangles than its brief allows', ({ name, brief }, model) => {
    const { triangles } = modelFacts(model);
    must(triangles <= brief.triangles, `${name} has ${triangles} triangles, and its brief allows ${brief.triangles}`);
  }),
  each('M4', 'its triangles face outward', ({ name }, model) => {
    model.parts.forEach((p, i) => {
      if (p.surface === undefined || model.surfaces![p.surface]!.bothSides !== true) facesOutward(name, p, i);
    });
  }),
  each('M5', 'each surface earns its draw call', ({ name }, model) => {
    const surfaces = Object.entries(model.surfaces ?? {});
    const seen = new Map<string, string>();
    for (const [id, { rough = 1, metal = 0, glow = -1, bothSides = false }] of surfaces) {
      must(model.parts.some((p) => p.surface === id), `${name}: no part has the surface "${id}"`);
      const same = JSON.stringify([rough, metal, glow, bothSides]);
      must(!seen.has(same), `${name}: the surfaces "${seen.get(same) ?? ''}" and "${id}" are alike, so they cost two draw calls for one`);
      seen.set(same, id);
    }
  }),
  each('A1', 'it has the states that its brief asks for', ({ name, brief }, model) => mustHaveStates(name, brief, model.clips ?? {})),
  each('A2', 'each state moves it', ({ name }, model, height) => {
    for (const [state, clip] of Object.entries(model.clips ?? {})) {
      const start = posed(model, state, 0);
      let most = 0;
      for (let i = 1; i <= MOMENTS; i++) most = Math.max(most, furthest(start, posed(model, state, (clip.duration * i) / MOMENTS)));
      must(most >= height * 0.005, `${name}: nothing moves in "${state}" that anyone could see: ${(most * 1000).toFixed(1)} mm at most`);
    }
  }),
  each('A3', 'a state that loops ends as it began', ({ name }, model, height) => {
    for (const [state, clip] of Object.entries(model.clips ?? {})) {
      if (!clip.loop) continue;
      const jump = furthest(posed(model, state, 0), posed(model, state, clip.duration));
      must(jump <= height * 0.005, `${name}: "${state}" jumps by ${jump.toFixed(3)} m each time it goes round`);
    }
  }),
  each('A4', 'it stays at its place and above the ground', ({ name }, model, height) => {
    const middle = (positions: Float64Array): [number, number] => {
      const { min, max } = boxOf(positions);
      return [(min[0] + max[0]) / 2, (min[2] + max[2]) / 2];
    };
    const rest = middle(posed(model));
    for (const [state, clip] of Object.entries(model.clips ?? {})) {
      for (let i = 0; i <= MOMENTS; i++) {
        const now = posed(model, state, (clip.duration * i) / MOMENTS);
        const low = boxOf(now).min[1];
        must(low >= -height * 0.03, `${name}: "${state}" puts it ${(-low).toFixed(3)} m into the ground`);
        const at = middle(now);
        const away = Math.hypot(at[0] - rest[0], at[1] - rest[1]);
        must(away <= height * 0.5, `${name}: "${state}" carries it ${away.toFixed(2)} m away, and moving it is the game's work`);
      }
    }
  }),
  each('K1', 'it has the sockets that its brief asks for', ({ name, brief }, model, height) => {
    for (const socket of brief.sockets) must(model.sockets?.[socket] !== undefined, `${name} has no socket "${socket}", which its brief asks for`);
    const { min, max } = boxOf(posed(model));
    for (const [id, s] of Object.entries(model.sockets ?? {})) {
      const inside = s.at.every((v, i) => v >= min[i]! - height * 0.1 && v <= max[i]! + height * 0.1);
      must(inside, `${name}: the socket "${id}" is more than ${percent(0.1)} of its height away from it`);
      must((model.bones ?? []).length === 0 || s.bone !== undefined, `${name}: the socket "${id}" follows no bone, so it stays behind when the model moves`);
    }
  }),
];
