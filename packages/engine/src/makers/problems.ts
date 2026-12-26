// Whether what a maker gave is whole (docs/design/E27-asset-contracts.md section 4, rule N1). The writers refuse what is not, and the
// contracts' checks say the same in the same words.

import { type MadeModel, type MadePicture, type MadeSprite, type Pixels } from './types.ts';

const FACINGS = ['n', 'nne', 'ne', 'ene', 'e', 'ese', 'se', 'sse', 's', 'ssw', 'sw', 'wsw', 'w', 'wnw', 'nw', 'nnw'];
/** Names go into files that other tools read, and three.js drops some signs from them. */
const NAME = /^[a-z][a-z0-9-]*$/;
/** How far a length or a sum of weights may be from 1. */
const SLACK = 1e-3;

const finite = (list: ArrayLike<number>): boolean => {
  for (let i = 0; i < list.length; i++) if (!Number.isFinite(list[i])) return false;
  return true;
};
const isColor = (c: number): boolean => Number.isInteger(c) && c >= 0 && c <= 0xffffff;
const isShare = (n: number | undefined): boolean => n === undefined || (n >= 0 && n <= 1);

/** What is wrong with a model, or nothing. */
export function modelProblems(model: MadeModel): string[] {
  const out: string[] = [];
  const bones = new Set<string>();
  for (const b of model.bones ?? []) {
    if (!NAME.test(b.name)) out.push(`the bone "${b.name}" needs a name of lower-case letters, digits and hyphens`);
    if (bones.has(b.name)) out.push(`two bones are called "${b.name}"`);
    if (b.parent !== undefined && !bones.has(b.parent)) out.push(`the bone "${b.name}" hangs from "${b.parent}", which is not before it in the list`);
    if (b.at.length !== 3 || !finite(b.at)) out.push(`the bone "${b.name}" has no place`);
    bones.add(b.name);
  }
  for (const [name, s] of Object.entries(model.surfaces ?? {})) {
    if (!isShare(s.rough) || !isShare(s.metal)) out.push(`the surface "${name}" needs rough and metal from 0 to 1`);
    if (s.glow !== undefined && !isColor(s.glow)) out.push(`the surface "${name}" glows in no colour`);
  }
  if (model.parts.length === 0) out.push('it has no parts');
  model.parts.forEach((p, i) => {
    const part = `part ${i}`;
    const count = p.positions.length / 3;
    if (!Number.isInteger(count) || count === 0 || !finite(p.positions)) out.push(`${part} needs x, y and z for each vertex`);
    if (p.triangles.length === 0 || p.triangles.length % 3 !== 0) out.push(`${part} needs three vertices for each triangle`);
    for (let t = 0; t < p.triangles.length; t++) {
      const v = p.triangles[t]!;
      if (Number.isInteger(v) && v >= 0 && v < count) continue;
      out.push(`${part} has a triangle with the vertex ${v}, and there are ${count}`);
      break;
    }
    if (p.normals !== undefined) {
      if (p.normals.length !== p.positions.length) out.push(`${part} has ${p.normals.length / 3} normals for ${count} vertices`);
      else {
        for (let v = 0; v < count; v++) {
          const [x, y, z] = [p.normals[v * 3]!, p.normals[v * 3 + 1]!, p.normals[v * 3 + 2]!];
          if (Math.abs(Math.sqrt(x * x + y * y + z * z) - 1) <= SLACK) continue;
          out.push(`${part} has a normal whose length is not 1, at vertex ${v}`);
          break;
        }
      }
    }
    if (typeof p.color === 'number' ? !isColor(p.color) : p.color.length !== count || !Array.from(p.color).every(isColor)) {
      out.push(`${part} needs one colour, or one for each vertex, from 0 to 0xffffff`);
    }
    if (p.surface !== undefined && model.surfaces?.[p.surface] === undefined) out.push(`${part} has the surface "${p.surface}", which the model does not`);
    if (p.bone !== undefined && p.skin !== undefined) out.push(`${part} has both a bone and a skin`);
    if (bones.size > 0 && p.bone === undefined && p.skin === undefined) out.push(`${part} follows no bone, and the model has bones`);
    for (const b of p.skin?.bones ?? (p.bone === undefined ? [] : [p.bone])) if (!bones.has(b)) out.push(`${part} follows the bone "${b}", which the model does not have`);
    if (p.skin !== undefined) {
      const n = p.skin.bones.length;
      if (p.skin.weights.length !== count * n) out.push(`${part} needs ${n} weights for each of its ${count} vertices`);
      else {
        for (let v = 0; v < count; v++) {
          let sum = 0, used = 0, bad = false;
          for (let b = 0; b < n; b++) {
            const w = p.skin.weights[v * n + b]!;
            sum += w;
            if (w > 0) used++;
            if (!(w >= 0)) bad = true;
          }
          if (!bad && used <= 4 && Math.abs(sum - 1) <= SLACK) continue;
          out.push(`${part} needs weights from 0 that add up to 1, for four bones at most, at vertex ${v}`);
          break;
        }
      }
    }
  });
  for (const [state, clip] of Object.entries(model.clips ?? {})) {
    if (!NAME.test(state)) out.push(`the state "${state}" needs a name of lower-case letters, digits and hyphens`);
    if (!(clip.duration > 0) || !Number.isFinite(clip.duration)) out.push(`the clip "${state}" has no length`);
    if (clip.tracks.length === 0) out.push(`the clip "${state}" moves nothing`);
    const seen = new Set<string>();
    for (const t of clip.tracks) {
      const track = `the clip "${state}" for the bone "${t.bone}"`;
      if (!bones.has(t.bone)) out.push(`${track}: the model has no such bone`);
      if (seen.has(`${t.bone} ${t.what}`)) out.push(`${track} has two tracks that ${t.what} it`);
      seen.add(`${t.bone} ${t.what}`);
      const width = t.what === 'turn' ? 4 : 3;
      if (t.times.length === 0 || t.values.length !== t.times.length * width) {
        out.push(`${track} needs ${width} values for each of its ${t.times.length} times`);
        continue;
      }
      if (!finite(t.values) || !finite(t.times)) out.push(`${track} has a value that is no number`);
      for (let i = 0; i < t.times.length; i++) {
        if (t.times[i]! >= 0 && t.times[i]! <= clip.duration + 1e-6 && (i === 0 || t.times[i]! > t.times[i - 1]!)) continue;
        out.push(`${track} needs times that rise from 0 to ${clip.duration}`);
        break;
      }
      for (let i = 0; t.what === 'turn' && i < t.times.length; i++) {
        let sum = 0;
        for (let k = 0; k < 4; k++) sum += t.values[i * 4 + k]! * t.values[i * 4 + k]!;
        if (Math.abs(Math.sqrt(sum) - 1) <= SLACK) continue;
        out.push(`${track} has a turn whose length is not 1, at key ${i}`);
        break;
      }
    }
  }
  for (const [name, s] of Object.entries(model.sockets ?? {})) {
    if (!NAME.test(name)) out.push(`the socket "${name}" needs a name of lower-case letters, digits and hyphens`);
    if (s.at.length !== 3 || !finite(s.at)) out.push(`the socket "${name}" has no place`);
    if (s.bone !== undefined && !bones.has(s.bone)) out.push(`the socket "${name}" follows the bone "${s.bone}", which the model does not have`);
  }
  return out;
}

const isSize = (n: number): boolean => Number.isInteger(n) && n > 0;

/** What is wrong with a sprite, or nothing. */
export function spriteProblems(s: MadeSprite): string[] {
  const out: string[] = [];
  if (!isSize(s.width) || !isSize(s.height)) return ['its frames have no size'];
  const [x, y] = s.anchor;
  if (!(x >= 0 && x <= s.width && y >= 0 && y <= s.height)) out.push('its anchor is outside its frames');
  if (s.facings.length === 0) out.push('it has no facings');
  if (new Set(s.facings).size !== s.facings.length) out.push('it has a facing twice');
  for (const f of s.facings) if (!FACINGS.includes(f)) out.push(`"${f}" is no facing: use compass names such as s, se and e`);
  if (Object.keys(s.states).length === 0) out.push('it has no states');
  for (const [state, def] of Object.entries(s.states)) {
    if (!NAME.test(state)) out.push(`the state "${state}" needs a name of lower-case letters, digits and hyphens`);
    if (def.durations.length === 0 || !def.durations.every((d) => d > 0 && Number.isFinite(d))) out.push(`${state} needs a time above 0 for each frame`);
    if (def.frames.length !== s.facings.length) out.push(`${state} is drawn from ${def.frames.length} sides, and there are ${s.facings.length} facings`);
    def.frames.forEach((frames, f) => {
      if (frames.length !== def.durations.length) out.push(`${state} ${s.facings[f] ?? f} has ${frames.length} frames and ${def.durations.length} times`);
      if (frames.some((d) => d.length !== s.width * s.height * 4)) out.push(`${state} ${s.facings[f] ?? f} has a frame that is not ${s.width} by ${s.height}`);
    });
  }
  return out;
}

const pixelsProblem = (p: Pixels): string | undefined => {
  if (!isSize(p.width) || !isSize(p.height)) return 'has no size';
  const wanted = p.width * p.height * 4;
  return p.data.length === wanted ? undefined : `is ${p.width} by ${p.height}, which takes ${wanted} values, and has ${p.data.length}`;
};

/** What is wrong with a picture, or nothing. */
export function pictureProblems(p: Pick<MadePicture, 'views' | 'points'>): string[] {
  const out: string[] = [];
  const views = Object.entries(p.views ?? {});
  if (views.length === 0) out.push('it has no views');
  for (const [name, v] of views) {
    const problem = pixelsProblem(v);
    if (problem !== undefined) out.push(`its view "${name}" ${problem}`);
  }
  for (const [name, at] of Object.entries(p.points ?? {})) {
    const inside = views.every(([, v]) => at[0] >= 0 && at[0] < v.width && at[1] >= 0 && at[1] < v.height);
    if (!inside) out.push(`its point "${name}" is outside the picture`);
  }
  return out;
}
