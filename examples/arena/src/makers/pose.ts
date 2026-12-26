// Poses for the arena's fighters. A pose says where the hands and the feet are, and the elbows and knees follow. A clip goes from pose to pose.

import { Matrix4, Quaternion, Vector3 } from 'three';
import { type Bone, type Clip, type Track } from 'display-engine/contracts/model';
import { plain, vec, type Vec } from './mesh.ts';

/** Metres and degrees, in the directions of the model: x to its left, y up, z ahead. Turns are how far it leans ahead, turns left and tips. */
export interface Pose {
  hips: Vec;
  hipsTurn: Vec;
  chestTurn: Vec;
  headTurn: Vec;
  handR: Vec;
  /** Where the blade points, and where its edge does. */
  blade: Vec;
  edge: Vec;
  handL: Vec;
  footR: Vec;
  footL: Vec;
  /** Degrees that the toes point down. */
  toesR: number;
  toesL: number;
  /** How far the scarf swings: up behind, and to the left. */
  scarf: Vec;
}

export interface Key { at: number; pose: Pose; /** `out` starts fast, as a blow does. */ ease?: 'smooth' | 'out' | 'in' }

/** The places of the bones at rest, by name. */
export type Rest = ReadonlyMap<string, Vec>;

const RADIANS = Math.PI / 180;
const X = new Vector3(1, 0, 0), Y = new Vector3(0, 1, 0), Z = new Vector3(0, 0, 1);

function turned([ahead, left, tip]: Vec): Quaternion {
  const q = new Quaternion().setFromAxisAngle(Y, left * RADIANS);
  return q.multiply(new Quaternion().setFromAxisAngle(X, ahead * RADIANS)).multiply(new Quaternion().setFromAxisAngle(Z, tip * RADIANS));
}

/** The turn that takes x to `along`, with `beside` as near to y as it can be. */
function facing(along: Vector3, beside: Vector3): Quaternion {
  const x = along.clone().normalize(), z = x.clone().cross(beside).normalize();
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, z.clone().cross(x), z));
}
export const turnBetween = (fromA: Vec, fromB: Vec, toA: Vec, toB: Vec): Quaternion =>
  facing(vec(toA), vec(toB)).multiply(facing(vec(fromA), vec(fromB)).invert());

/** Where the elbow or knee is between two ends, bent towards `way`. The end comes nearer when it is out of reach. */
export function bend(from: Vec, to: Vec, upper: number, lower: number, way: Vec): { joint: Vec; end: Vec } {
  const a = vec(from), line = vec(to).sub(a);
  const far = Math.min(line.length(), (upper + lower) * 0.998);
  line.normalize();
  const along = (upper * upper - lower * lower + far * far) / (2 * far);
  const side = vec(way).addScaledVector(line, -vec(way).dot(line)).normalize();
  const joint = a.clone().addScaledVector(line, along).addScaledVector(side, Math.sqrt(Math.max(0, upper * upper - along * along)));
  return { joint: plain(joint), end: plain(a.addScaledVector(line, far)) };
}

/** The ways that elbows and knees bend. */
export const ELBOW_R: Vec = [-0.6, -0.5, -0.8], ELBOW_L: Vec = [0.7, -0.7, -0.5], KNEE_R: Vec = [-0.35, 0, 1], KNEE_L: Vec = [0.2, 0, 1];
export const BLADE: Vec = [-0.42, 0.42, 0.8], EDGE: Vec = [-0.5, -0.8, 0.2];

type World = Map<string, { at: Vector3; turn: Quaternion }>;

function worldOf(rest: Rest, pose: Pose): World {
  const world: World = new Map();
  const rested = (name: string): Vector3 => vec(rest.get(name)!);
  const hang = (name: string, parent: string, turn: Quaternion): Vector3 => {
    const p = world.get(parent)!;
    const at = rested(name).sub(rested(parent)).applyQuaternion(p.turn).add(p.at);
    world.set(name, { at, turn });
    return at;
  };
  world.set('hips', { at: vec(pose.hips), turn: turned(pose.hipsTurn) });
  hang('chest', 'hips', turned(pose.chestTurn));
  hang('head', 'chest', turned(pose.headTurn));
  const swing = turned([pose.scarf[0], 0, pose.scarf[1]]), chest = world.get('chest')!.turn;
  hang('scarf', 'chest', chest.clone().multiply(swing));
  hang('scarf-end', 'scarf', chest.clone().multiply(swing).multiply(swing));
  const limb = (parent: string, [upper, lower, end]: readonly [string, string, string], to: Vec, way: Vec, last: Quaternion): void => {
    const from = hang(upper, parent, new Quaternion());
    const [a, b, c] = [rested(upper), rested(lower), rested(end)] as const;
    const one = b.clone().sub(a), two = c.clone().sub(b);
    const { joint, end: reached } = bend(plain(from), to, one.length(), two.length(), way);
    const newOne = vec(joint).sub(from), newTwo = vec(reached).sub(vec(joint));
    // Both halves turn about the hinge of the joint, so that neither twists.
    const hinge = one.clone().cross(two), newHinge = newOne.clone().cross(newTwo);
    world.get(upper)!.turn = turnBetween(plain(one), plain(hinge), plain(newOne), plain(newHinge));
    world.set(lower, { at: vec(joint), turn: turnBetween(plain(two), plain(hinge), plain(newTwo), plain(newHinge)) });
    world.set(end, { at: vec(reached), turn: last });
  };
  // The hands go where the hips go, so that a pose need not say so twice.
  const carried = (at: Vec): Vec => plain(vec(at).add(vec(pose.hips)).sub(rested('hips')));
  limb('chest', ['arm-r', 'fore-r', 'hand-r'], carried(pose.handR), ELBOW_R, turnBetween(BLADE, EDGE, pose.blade, pose.edge));
  const left = vec(carried(pose.handL)).sub(rested('fore-l')), restLeft = rested('hand-l').sub(rested('fore-l'));
  limb('chest', ['arm-l', 'fore-l', 'hand-l'], carried(pose.handL), ELBOW_L, new Quaternion().setFromUnitVectors(restLeft.normalize(), left.normalize()));
  limb('hips', ['leg-r', 'shin-r', 'foot-r'], pose.footR, KNEE_R, turned([pose.toesR, 0, 0]));
  limb('hips', ['leg-l', 'shin-l', 'foot-l'], pose.footL, KNEE_L, turned([pose.toesL, 0, 0]));
  return world;
}

const mix = (a: number, b: number, k: number): number => a + (b - a) * k;

function poseAt(keys: readonly Key[], at: number): Pose {
  let i = 1;
  while (i < keys.length - 1 && at > keys[i]!.at) i++;
  const from = keys[i - 1]!, to = keys[i]!;
  const k = Math.max(0, Math.min(1, (at - from.at) / (to.at - from.at)));
  const eased = to.ease === 'out' ? 1 - (1 - k) * (1 - k) : to.ease === 'in' ? k * k : k * k * (3 - 2 * k);
  return Object.fromEntries(Object.entries(from.pose).map(([name, a]) => {
    const b = to.pose[name as keyof Pose];
    return [name, typeof a === 'number' ? mix(a, b as number, eased) : (a as Vec).map((v, n) => mix(v, (b as Vec)[n]!, eased))];
  })) as unknown as Pose;
}

/** A clip from poses, looked at `steps` times. `pose` gives the pose at a share of the clip, from 0 to 1. */
export function clipOf(bones: readonly Bone[], scale: number, duration: number, loop: boolean, steps: number, pose: readonly Key[] | ((share: number) => Pose)): Clip {
  const rest: Rest = new Map(bones.map((b) => [b.name, b.at]));
  const worlds = Array.from({ length: steps + 1 }, (_, i) => worldOf(rest, typeof pose === 'function' ? pose(i / steps) : poseAt(pose, i / steps)));
  const times = worlds.map((_, i) => (duration * i) / steps);
  const tracks: Track[] = [];
  for (const { name, parent } of bones) {
    let before: Quaternion | undefined;
    const turns = worlds.flatMap((world) => {
      const own = world.get(name)!.turn.clone();
      if (parent !== undefined) own.premultiply(world.get(parent)!.turn.clone().invert());
      // The same turn can be written in two ways. The one nearer to the key before keeps the way short.
      if (before !== undefined && before.dot(own) < 0) own.set(-own.x, -own.y, -own.z, -own.w);
      before = own;
      return own.normalize().toArray();
    });
    tracks.push({ bone: name, what: 'turn', times, values: turns });
  }
  const hips = rest.get('hips')!;
  tracks.push({ bone: 'hips', what: 'move', times, values: worlds.flatMap((w) => plain(w.get('hips')!.at).map((v, n) => (v - hips[n]!) * scale)) });
  return { duration, loop, tracks };
}
