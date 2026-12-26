// A made model in a pose, for the checks: where every vertex is at a moment of a clip.

import { Matrix4, Quaternion, Vector3 } from 'three';
import { type MadeModel, type Track } from '../../../makers/index.ts';

function valueAt(track: Track, seconds: number, width: number): number[] {
  const { times, values } = track;
  const key = (i: number): number[] => Array.from({ length: width }, (_, k) => values[i * width + k]!);
  if (seconds <= times[0]!) return key(0);
  for (let i = 1; i < times.length; i++) {
    if (seconds > times[i]!) continue;
    const k = (seconds - times[i - 1]!) / (times[i]! - times[i - 1]!);
    const a = key(i - 1), b = key(i);
    if (width === 4) return new Quaternion().fromArray(a).slerp(new Quaternion().fromArray(b), k).toArray();
    return a.map((v, n) => v + (b[n]! - v) * k);
  }
  return key(times.length - 1);
}

/** x, y and z of every vertex of every part, at rest or `seconds` into a clip. */
export function posed(model: MadeModel, state?: string, seconds = 0): Float64Array {
  const bones = new Map<string, Matrix4>();
  const clip = state === undefined ? undefined : model.clips![state]!;
  const rests = new Map((model.bones ?? []).map((b) => [b.name, new Vector3(...b.at)]));
  for (const b of model.bones ?? []) {
    const track = (what: Track['what']): Track | undefined => clip?.tracks.find((t) => t.bone === b.name && t.what === what);
    const turn = track('turn'), move = track('move');
    const place = rests.get(b.name)!.clone().sub(b.parent === undefined ? new Vector3() : rests.get(b.parent)!);
    if (move !== undefined) place.add(new Vector3(...valueAt(move, seconds, 3) as [number, number, number]));
    const q = turn === undefined ? new Quaternion() : new Quaternion().fromArray(valueAt(turn, seconds, 4)).normalize();
    const world = new Matrix4().compose(place, q, new Vector3(1, 1, 1));
    if (b.parent !== undefined) world.premultiply(bones.get(b.parent)!);
    bones.set(b.name, world);
  }
  // From the model at rest to where each bone takes it.
  for (const [name, m] of bones) m.multiply(new Matrix4().makeTranslation(rests.get(name)!.clone().negate()));
  const out = new Float64Array(model.parts.reduce((n, p) => n + p.positions.length, 0));
  const rest = new Vector3(), v = new Vector3(), sum = new Vector3();
  let at = 0;
  for (const p of model.parts) {
    const names = p.skin?.bones ?? (p.bone === undefined ? [] : [p.bone]);
    for (let i = 0; i < p.positions.length / 3; i++) {
      rest.set(p.positions[i * 3]!, p.positions[i * 3 + 1]!, p.positions[i * 3 + 2]!);
      sum.set(0, 0, 0);
      names.forEach((name, b) => sum.addScaledVector(v.copy(rest).applyMatrix4(bones.get(name)!), p.skin === undefined ? 1 : p.skin.weights[i * names.length + b]!));
      (names.length === 0 ? rest : sum).toArray(out, at);
      at += 3;
    }
  }
  return out;
}

export interface Box { min: [number, number, number]; max: [number, number, number] }

export function boxOf(positions: ArrayLike<number>): Box {
  const box: Box = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
  for (let i = 0; i < positions.length; i++) {
    box.min[i % 3] = Math.min(box.min[i % 3]!, positions[i]!);
    box.max[i % 3] = Math.max(box.max[i % 3]!, positions[i]!);
  }
  return box;
}

/** The furthest that any vertex is from its place in another pose. */
export function furthest(a: Float64Array, b: Float64Array): number {
  let most = 0;
  for (let i = 0; i < a.length; i += 3) most = Math.max(most, Math.hypot(a[i]! - b[i]!, a[i + 1]! - b[i + 1]!, a[i + 2]! - b[i + 2]!));
  return most;
}
