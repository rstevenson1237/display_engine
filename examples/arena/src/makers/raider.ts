// The pit's quick fighters: lean, stooped and hooded, with a curved blade held out to the side and a scarf that trails behind. The warden is
// upright, bare-headed and blue-grey, so a raider is told from it by its outline as well as by its red.

import { defineKind, t, type DataOf } from 'display-engine/core';
import { defineModelMaker, type Bone, type ModelMakers } from 'display-engine/contracts/model';
import { shades, themeColor, type Look } from 'display-engine/theme';
import { between, blend, Solid, type Corner, type Follow, type Ring, type Vec } from './mesh.ts';
import { bend, BLADE, clipOf, EDGE, ELBOW_L, ELBOW_R, KNEE_L, KNEE_R, type Key, type Pose } from './pose.ts';

export const RaiderKind = defineKind('raider', {
  /** Hood, scarf and sash. */
  cloth: themeColor('accent'),
  tunic: themeColor('muted'),
  leather: themeColor('muted'),
  skin: themeColor('text'),
  steel: themeColor('text'),
  /** Metres, from the ground to the top of the hood. */
  height: t.num(1.6),
  /** How thick its body and limbs are. 1 is lean. */
  girth: t.num(1),
  /** Metres of blade. */
  blade: t.num(0.7),
  /** Metres that it steps into a blow. */
  lunge: t.num(0.2),
  /** Metres from one footprint to the next. */
  stride: t.num(0.62),
  /** Seconds. */
  idleTime: t.num(1.8),
  walkTime: t.num(0.56),
  attackTime: t.num(0.6),
  hurtTime: t.num(0.3),
  /** The share of an attack that has passed when the blade crosses in front of it. */
  strikeAt: t.num(0.56),
}, {
  check: (r) => [
    ...([r.height, r.girth, r.blade, r.stride, r.idleTime, r.walkTime, r.attackTime, r.hurtTime].every((v) => v > 0) ? [] : ['sizes and times must be above 0']),
    ...(r.strikeAt >= 0.4 && r.strikeAt <= 0.7 ? [] : ['strike-at must be from 0.4 to 0.7']),
  ],
});
type Raider = Readonly<DataOf<typeof RaiderKind.schema>>;

// The body is drawn 1.6 m high, and made as high as its record says at the end.
const HIPS: Vec = [0, 0.8, -0.03], CHEST: Vec = [0, 0.95, -0.01], NECK: Vec = [0, 1.31, 0.095];
const SHOULDER_R: Vec = [-0.18, 1.235, 0.065], SHOULDER_L: Vec = [0.18, 1.235, 0.065];
const HAND_R: Vec = [-0.4, 0.93, 0.2], HAND_L: Vec = [0.29, 1, 0.33];
const LEG_R: Vec = [-0.085, 0.8, -0.03], LEG_L: Vec = [0.085, 0.8, -0.03];
const FOOT_R: Vec = [-0.17, 0.085, -0.21], FOOT_L: Vec = [0.14, 0.085, 0.17];
const SCARF: Vec = [0.05, 1.3, -0.04], SCARF_END: Vec = [0.09, 1.1, -0.27];
const ARM = [0.265, 0.245] as const, LEG = [0.42, 0.4] as const;
/** Degrees that the toes of the back foot and the front foot point outward. */
const OUT_R = 38, OUT_L = 8;

const GUARD: Pose = {
  hips: HIPS, hipsTurn: [0, -12, 0], chestTurn: [4, -22, 0], headTurn: [0, 0, 0], handR: HAND_R, blade: BLADE, edge: EDGE, handL: HAND_L,
  footR: FOOT_R, footL: FOOT_L, toesR: 0, toesL: 0, scarf: [0, 0, 0],
};

const moved = (v: Vec, x: number, y: number, z: number): Vec => [v[0] + x, v[1] + y, v[2] + z];

function idle(share: number): Pose {
  const breath = Math.sin(share * Math.PI * 2), late = Math.sin(share * Math.PI * 2 - 1);
  return {
    ...GUARD, hips: moved(HIPS, 0.008 * late, -0.012 + 0.012 * breath, 0), chestTurn: [5 + 2 * breath, -22, 0], headTurn: [-2 * breath, 0, 0],
    handR: moved(HAND_R, 0, 0.018 * late, 0.01 * breath), blade: moved(BLADE, 0, 0.09 * late, 0), handL: moved(HAND_L, 0, 0.02 * late, 0.012 * breath),
    scarf: [5 + 4 * late, 5 * breath, 0],
  };
}

/** One step is on the ground for a little over half of the time, and goes back at an even speed there, so that it does not slide. */
function step(share: number, stride: number): { ahead: number; up: number; toes: number } {
  const at = share - Math.floor(share), down = 0.5;
  if (at < down) return { ahead: stride * (0.5 - at / down), up: 0, toes: 0 };
  const k = (at - down) / (1 - down);
  return { ahead: stride * (k * k * (3 - 2 * k) - 0.5), up: 0.15 * Math.sin(k * Math.PI), toes: 45 * Math.sin(k * Math.PI) * (1 - k) - 14 * k * Math.sin(k * Math.PI) };
}

const walk = (stride: number) => (share: number): Pose => {
  const right = step(share, stride), left = step(share + 0.5, stride);
  const swing = Math.sin(share * Math.PI * 2 + Math.PI / 2), bounce = Math.cos(share * Math.PI * 4);
  return {
    ...GUARD, hips: moved(HIPS, 0, -0.035 - 0.022 * bounce, 0.03), hipsTurn: [4, 10 * swing, 0], chestTurn: [15, -14 * swing, 0], headTurn: [-12, 10 * swing, 0],
    handR: [-0.38, 0.99 + 0.02 * bounce, 0.08 - 0.1 * swing], blade: [-0.5, 0.25 + 0.08 * bounce, 0.75], edge: EDGE,
    handL: [0.27, 1.02, 0.2 + 0.2 * swing],
    footR: [-0.1, 0.085 + right.up, right.ahead], footL: [0.1, 0.085 + left.up, left.ahead], toesR: right.toes, toesL: left.toes,
    scarf: [38 + 6 * bounce, 9 * swing, 0],
  };
};

function attack(r: Raider): Key[] {
  const { strikeAt, lunge } = r;
  const drawn: Pose = {
    ...GUARD, hips: moved(HIPS, -0.03, -0.05, -0.1), hipsTurn: [-4, -30, 0], chestTurn: [-10, -58, -6], headTurn: [6, 42, 0],
    handR: [-0.3, 1.52, -0.14], blade: [-0.3, 0.75, -0.6], edge: [0.8, 0.45, 0.4], handL: [0.2, 1.2, 0.42], scarf: [-6, 0, 0],
  };
  const struck: Pose = {
    ...GUARD, hips: moved(HIPS, 0.02, -0.1, lunge * 0.8), hipsTurn: [8, 8, 0], chestTurn: [20, 12, 0], headTurn: [-14, -6, 0],
    handR: [-0.06, 1.18, 0.5], blade: [-0.1, 0.25, 0.95], edge: [0.6, -0.75, 0.2], handL: [0.36, 0.98, 0.0],
    footL: moved(FOOT_L, 0, 0, lunge), toesR: 22, footR: moved(FOOT_R, 0, 0.03, 0.02), scarf: [48, -10, 0],
  };
  const through: Pose = {
    ...struck, hips: moved(HIPS, 0.03, -0.12, lunge * 0.9), hipsTurn: [10, 26, 0], chestTurn: [24, 46, 4], headTurn: [-14, -30, 0],
    handR: [0.24, 0.92, 0.36], blade: [0.8, -0.35, 0.35], edge: [0.1, -0.9, -0.35], handL: [0.36, 0.95, -0.16], scarf: [40, -26, 0],
  };
  const end: Pose = { ...through, hips: moved(HIPS, 0.02, -0.08, lunge * 0.7), hipsTurn: [6, 18, 0], chestTurn: [17, 34, 3], scarf: [10, -8, 0] };
  return [
    { at: 0, pose: GUARD }, { at: strikeAt - 0.24, pose: drawn, ease: 'out' }, { at: strikeAt - 0.12, pose: { ...drawn, chestTurn: [-13, -62, -6] } },
    { at: strikeAt, pose: struck, ease: 'in' }, { at: strikeAt + 0.13, pose: through, ease: 'out' }, { at: 1, pose: end },
  ];
}

function hurt(): Key[] {
  const hit: Pose = {
    ...GUARD, hips: moved(HIPS, -0.02, -0.07, -0.15), hipsTurn: [-10, -24, 0], chestTurn: [-26, -44, -10], headTurn: [-20, 14, -10],
    handR: [-0.52, 1.12, 0.06], blade: [-0.75, -0.45, 0.3], edge: [0.35, -0.85, -0.2], handL: [0.4, 1.3, 0.2],
    footL: moved(FOOT_L, 0, 0.05, -0.04), toesL: -18, scarf: [-22, 24, 0],
  };
  const end: Pose = {
    ...hit, hips: moved(HIPS, -0.01, -0.06, -0.1), chestTurn: [6, -38, -4], hipsTurn: [0, -20, 0], headTurn: [8, 10, -4], handL: [0.24, 1.05, 0.26],
    handR: [-0.44, 0.92, 0.12], footL: FOOT_L, toesL: 0, scarf: [14, -8, 0],
  };
  return [{ at: 0, pose: GUARD }, { at: 0.38, pose: hit, ease: 'out' }, { at: 1, pose: end }];
}

function skeleton(): Bone[] {
  const elbowR = bend(SHOULDER_R, HAND_R, ARM[0], ARM[1], ELBOW_R).joint, elbowL = bend(SHOULDER_L, HAND_L, ARM[0], ARM[1], ELBOW_L).joint;
  const kneeR = bend(LEG_R, FOOT_R, LEG[0], LEG[1], KNEE_R).joint, kneeL = bend(LEG_L, FOOT_L, LEG[0], LEG[1], KNEE_L).joint;
  return [
    { name: 'hips', at: HIPS },
    { name: 'chest', parent: 'hips', at: CHEST }, { name: 'head', parent: 'chest', at: NECK },
    { name: 'scarf', parent: 'chest', at: SCARF }, { name: 'scarf-end', parent: 'scarf', at: SCARF_END },
    { name: 'arm-r', parent: 'chest', at: SHOULDER_R }, { name: 'fore-r', parent: 'arm-r', at: elbowR }, { name: 'hand-r', parent: 'fore-r', at: HAND_R },
    { name: 'arm-l', parent: 'chest', at: SHOULDER_L }, { name: 'fore-l', parent: 'arm-l', at: elbowL }, { name: 'hand-l', parent: 'fore-l', at: HAND_L },
    { name: 'leg-r', parent: 'hips', at: LEG_R }, { name: 'shin-r', parent: 'leg-r', at: kneeR }, { name: 'foot-r', parent: 'shin-r', at: FOOT_R },
    { name: 'leg-l', parent: 'hips', at: LEG_L }, { name: 'shin-l', parent: 'leg-l', at: kneeL }, { name: 'foot-l', parent: 'shin-l', at: FOOT_L },
  ];
}

const smooth = (from: number, to: number, v: number): number => {
  const k = Math.max(0, Math.min(1, (v - from) / (to - from)));
  return k * k * (3 - 2 * k);
};
const both = (a: string, b: string, share: number): Follow => ({ [a]: 1 - share, [b]: share });

type Shades = Record<'cloth' | 'tunic' | 'leather' | 'skin' | 'steel', readonly number[]> & { line: number };

/** An arm or a leg: rings along two bones, each a share of the way from the first joint (0) by the second (1) to the end (2). */
function limb(solid: Solid, joints: readonly [Vec, Vec, Vec], bones: readonly [string, string, string], sides: number, girth: number,
  rings: readonly { along: number; wide: number; deep?: number; color: number; then?: number }[]): void {
  solid.body(rings.map(({ along, wide, deep = wide, color, then }): Ring => ({
    at: along <= 1 ? between(joints[0], joints[1], along) : between(joints[1], joints[2], along - 1),
    wide: wide * girth, deep: deep * girth, color, ...(then === undefined ? {} : { then }),
    follow: both(bones[0], bones[1], smooth(0.72, 1.28, along)),
  })), sides);
}

function body(solid: Solid, c: Shades, bones: ReadonlyMap<string, Vec>, girth: number): void {
  const chest = (y: number): Follow => both('hips', 'chest', smooth(0.86, 1.02, y));
  const trunk = (at: Vec, wide: number, deep: number, color: number, then?: number): Ring =>
    ({ at, wide: wide * girth, deep: deep * girth, color, ...(then === undefined ? {} : { then }), follow: chest(at[1]), axis: [0, 1, 0.12] });
  solid.body([
    trunk([0, 0.84, -0.03], 0.125, 0.1, c.tunic[1]!), trunk([0, 0.95, -0.015], 0.115, 0.092, c.tunic[1]!), trunk([0, 1.06, 0.015], 0.14, 0.105, c.tunic[2]!),
    trunk([0, 1.17, 0.045], 0.165, 0.115, c.tunic[3]!), trunk([0, 1.255, 0.07], 0.155, 0.095, c.tunic[3]!), trunk([0, 1.3, 0.085], 0.085, 0.07, c.tunic[2]!),
  ], 10);

  // The skirt of the tunic follows the legs, so that a wide step does not come through it.
  const skirt = (at: Vec): Follow => {
    const low = 0.88 * smooth(0.86, 0.6, at[1]), left = smooth(-0.09, 0.09, at[0]);
    return { hips: 1 - low, 'leg-r': low * (1 - left), 'leg-l': low * left };
  };
  const hem = (side: number): number => (side % 3 === 0 ? 0.045 : side % 3 === 1 ? 0 : -0.03);
  const fall = (y: number, wide: number, deep: number, color: number, ragged = false): Ring =>
    ({ at: [0, y, -0.03], wide: wide * girth, deep: deep * girth, color, follow: (_a, at) => skirt(at), axis: [0, 1, 0], ...(ragged ? { ragged: hem } : {}) });
  solid.body([
    fall(0.74, 0.1, 0.09, c.line), fall(0.6, 0.212, 0.205, c.tunic[0]!, true), fall(0.595, 0.225, 0.22, c.tunic[1]!, true),
    fall(0.66, 0.217, 0.202, c.tunic[2]!), fall(0.74, 0.197, 0.165, c.tunic[2]!), fall(0.84, 0.158, 0.124, c.tunic[2]!), fall(0.9, 0.1, 0.08, c.tunic[1]!),
  ], 12, ([x, y, z]) => [x, y, z + 0.13 * smooth(0.86, 0.6, y) * Math.max(0.25, Math.min(1, x / 0.1))]);

  // The sash, with the end of it hanging in front of the left leg.
  const belt = (y: number, wide: number, deep: number, color: number): Ring =>
    ({ at: [0, y, -0.022], wide: wide * girth, deep: deep * girth, color, follow: { hips: 0.75, chest: 0.25 }, axis: [0.1, 1, 0.1] });
  solid.body([belt(0.855, 0.12, 0.09, c.cloth[1]!), belt(0.865, 0.143, 0.118, c.cloth[2]!), belt(0.905, 0.142, 0.117, c.cloth[3]!), belt(0.925, 0.115, 0.09, c.cloth[2]!)], 10);
  const tail = (at: Vec, wide: number, color: number): Ring =>
    ({ at, wide, deep: 0.01, color, follow: { hips: 0.3, 'leg-l': 0.7 }, axis: [0, -1, 0.4] });
  solid.body([tail([0.075, 0.88, 0.09 * girth], 0.032, c.cloth[3]!), tail([0.085, 0.72, 0.2 * girth], 0.04, c.cloth[2]!), tail([0.095, 0.58, 0.28 * girth], 0.034, c.cloth[1]!)], 4);

  // A strap from the left shoulder to the right hip.
  const strap = (out: number, up: number, color: number): Ring =>
    ({ at: [0, 1.09 + up, 0.022], wide: 0.182 * girth * out, deep: 0.121 * girth * out, color, follow: { chest: 1 }, axis: [-0.62, 1, 0.12] });
  solid.body([strap(0.9, -0.022, c.leather[0]!), strap(1.1, -0.026, c.leather[1]!), strap(1.1, 0.026, c.leather[2]!), strap(0.9, 0.022, c.leather[1]!)], 10);

  const at = (name: string): Vec => bones.get(name)!;
  for (const side of ['r', 'l'] as const) {
    const [upper, lower, hand] = [`arm-${side}`, `fore-${side}`, `hand-${side}`] as const;
    limb(solid, [at(upper), at(lower), at(hand)], [upper, lower, hand], 8, girth, [
      { along: -0.12, wide: 0.035, color: c.tunic[3]! }, { along: 0, wide: 0.062, color: c.tunic[3]! }, { along: 0.36, wide: 0.06, color: c.tunic[2]! },
      { along: 0.42, wide: 0.046, color: c.tunic[0]!, then: c.skin[2]! }, { along: 0.72, wide: 0.046, color: c.skin[2]! },
      { along: 1, wide: 0.04, color: c.skin[1]! }, { along: 1.2, wide: 0.043, color: c.skin[2]!, then: c.leather[2]! },
      { along: 1.26, wide: 0.05, color: c.leather[3]! }, { along: 1.84, wide: 0.038, color: c.leather[1]! }, { along: 1.9, wide: 0.03, color: c.leather[0]! },
    ]);
    const wrist = at(hand), from = at(lower);
    const out = between(from, wrist, 1.02), tip = between(from, wrist, 1.27);
    solid.body([
      { at: between(from, wrist, 0.9), wide: 0.028, deep: 0.03, color: c.skin[1]!, follow: { [hand]: 1 } }, { at: out, wide: 0.036, deep: 0.042, color: c.skin[2]!, follow: { [hand]: 1 } },
      { at: between(from, wrist, 1.16), wide: 0.036, deep: 0.042, color: c.skin[2]!, follow: { [hand]: 1 } }, { at: tip, wide: 0.022, deep: 0.026, color: c.skin[1]!, follow: { [hand]: 1 } },
    ], 6);
    const [thigh, shin, foot] = [`leg-${side}`, `shin-${side}`, `foot-${side}`] as const;
    // The thigh is thin where the skirt hides it, so that it stays under the cloth in every pose.
    limb(solid, [at(thigh), at(shin), at(foot)], [thigh, shin, foot], 8, girth, [
      { along: 0.05, wide: 0.045, color: c.leather[0]! }, { along: 0.35, wide: 0.05, color: c.leather[0]! }, { along: 0.62, wide: 0.066, color: c.leather[1]! },
      { along: 0.86, wide: 0.06, color: c.leather[1]! }, { along: 1.02, wide: 0.06, color: c.leather[2]! }, { along: 1.22, wide: 0.058, color: c.leather[1]!, then: c.cloth[1]! },
      { along: 1.24, wide: 0.068, color: c.cloth[2]! }, { along: 1.34, wide: 0.066, color: c.cloth[1]!, then: c.leather[2]! },
      { along: 1.36, wide: 0.058, color: c.leather[2]! }, { along: 1.85, wide: 0.042, color: c.leather[1]! }, { along: 2.05, wide: 0.04, color: c.leather[1]! },
    ]);
    const angle = ((side === 'r' ? -OUT_R : OUT_L) * Math.PI) / 180, sin = Math.sin(angle), cos = Math.cos(angle), ankle = at(foot);
    const sole = (z: number, high: number, wide: number, color: number): Ring =>
      ({ at: [0, high, z], wide, deep: high, color, follow: { [foot]: 1 }, axis: [0, 0, 1] });
    solid.body([sole(-0.075, 0.03, 0.03, c.leather[0]!), sole(-0.055, 0.045, 0.044, c.leather[1]!), sole(0.02, 0.05, 0.048, c.leather[2]!),
      sole(0.09, 0.034, 0.05, c.leather[2]!), sole(0.15, 0.022, 0.036, c.leather[1]!), sole(0.185, 0.012, 0.014, c.leather[0]!)], 8,
    ([x, y, z]) => [ankle[0] + x * cos + z * sin, y, ankle[2] - x * sin + z * cos]);
  }

  // One shoulder is armoured: three plates down the arm, each coming out from under the one above it.
  const arm = at('fore-l').map((v, i) => SHOULDER_L[i]! - v) as unknown as Vec;
  const up: Vec = [arm[0] + 0.1, arm[1] + 0.12, arm[2]];
  for (const [n, down] of [0.4, 0.2, 0].entries()) {
    const joint = between(SHOULDER_L, at('fore-l'), down), follow = both('chest', 'arm-l', 0.92);
    const ring = (rise: number, wide: number, color: number): Ring =>
      ({ at: [joint[0] + 0.008 + up[0] * rise, joint[1] + up[1] * rise, joint[2] + up[2] * rise], wide: wide * girth, deep: wide * girth, color, follow, axis: up });
    const wide = 0.08 + n * 0.007;
    solid.body([ring(-0.12, wide * 0.8, c.leather[0]!), ring(-0.12, wide, c.leather[3]!), ring(0.02, wide * 0.95, c.leather[2]!), ring(0.17, wide * 0.62, c.leather[3]!), ring(0.22, wide * 0.2, c.leather[3]!)], 10);
  }
}

function head(solid: Solid, c: Shades): void {
  const follow: Follow = { head: 1 };
  const face = (y: number, wide: number, deep: number, color: number, then?: number): Ring =>
    ({ at: [0, y, 0.15], wide, deep, color, ...(then === undefined ? {} : { then }), follow, axis: [0, 1, 0] });
  // The face is bare from the brow to the nose, and wrapped below it.
  solid.body([
    face(1.325, 0.03, 0.045, c.cloth[0]!), face(1.35, 0.055, 0.08, c.cloth[1]!), face(1.395, 0.073, 0.098, c.cloth[1]!), face(1.428, 0.078, 0.102, c.cloth[2]!, c.skin[2]!),
    face(1.43, 0.075, 0.092, c.skin[3]!), face(1.475, 0.074, 0.088, c.skin[2]!), face(1.52, 0.06, 0.07, c.skin[0]!),
  ], 12);
  for (const side of [-1, 1]) {
    const eye = (y: number, wide: number): Ring => ({ at: [side * 0.031, y, 0.232], wide, deep: 0.011, color: c.line, follow, axis: [side * -0.35, 1, 0] });
    solid.body([eye(1.444, 0.012), eye(1.4515, 0.018), eye(1.459, 0.012)], 6);
  }
  const hood = (at: Vec, wide: number, high: number, color: number, then?: number): Ring =>
    ({ at, wide, deep: high, color, ...(then === undefined ? {} : { then }), follow, axis: [0, 0.12, -1] });
  solid.body([
    hood([0, 1.44, 0.16], 0.07, 0.085, c.line), hood([0, 1.45, 0.218], 0.088, 0.112, c.cloth[0]!, c.cloth[3]!), hood([0, 1.455, 0.232], 0.1, 0.13, c.cloth[4]!),
    hood([0, 1.455, 0.18], 0.114, 0.143, c.cloth[3]!), hood([0, 1.452, 0.1], 0.12, 0.145, c.cloth[2]!), hood([0, 1.445, 0.02], 0.1, 0.118, c.cloth[2]!),
    hood([0, 1.43, -0.055], 0.062, 0.075, c.cloth[1]!), hood([0, 1.395, -0.125], 0.03, 0.036, c.cloth[1]!), hood([0, 1.345, -0.175], 0.008, 0.01, c.cloth[0]!),
  ], 12);
  // The scarf lies on the shoulders and trails behind.
  const wrap = (y: number, wide: number, deep: number, color: number): Ring => ({ at: [0, y, 0.07], wide, deep, color, follow: { chest: 1 }, axis: [0, 1, 0.3] });
  solid.body([wrap(1.255, 0.1, 0.09, c.cloth[0]!), wrap(1.258, 0.16, 0.14, c.cloth[1]!), wrap(1.3, 0.155, 0.145, c.cloth[3]!), wrap(1.345, 0.115, 0.115, c.cloth[2]!), wrap(1.36, 0.07, 0.08, c.cloth[0]!)], 10);
  const tail = (at: Vec, wide: number, color: number, follows: Follow): Ring => ({ at, wide, deep: 0.011, color, follow: follows, axis: [0.08, -0.75, -0.6] });
  solid.body([
    tail([0.04, 1.32, -0.02], 0.05, c.cloth[2]!, { chest: 1 }), tail([0.055, 1.27, -0.11], 0.062, c.cloth[3]!, both('chest', 'scarf', 0.7)),
    tail([0.075, 1.18, -0.2], 0.066, c.cloth[2]!, { scarf: 1 }), tail([0.09, 1.08, -0.285], 0.07, c.cloth[2]!, both('scarf', 'scarf-end', 0.6)),
    tail([0.1, 0.97, -0.36], 0.072, c.cloth[1]!, { 'scarf-end': 1 }), tail([0.125, 0.87, -0.42], 0.03, c.cloth[0]!, { 'scarf-end': 1 }),
  ], 6);
}

/** The curved blade: a row of slices, each with its back, its edge and a ridge on both sides. */
function blade(solid: Solid, grip: Solid, c: Shades, length: number): void {
  const follow: Follow = { 'hand-r': 1 };
  const size = Math.sqrt(BLADE[0] ** 2 + BLADE[1] ** 2 + BLADE[2] ** 2);
  const along = BLADE.map((v) => v / size) as unknown as Vec;
  const dot = EDGE[0] * along[0] + EDGE[1] * along[1] + EDGE[2] * along[2];
  const raw = EDGE.map((v, i) => v - along[i]! * dot), rawSize = Math.sqrt(raw[0]! ** 2 + raw[1]! ** 2 + raw[2]! ** 2);
  const edge = raw.map((v) => v / rawSize) as unknown as Vec;
  const flat: Vec = [along[1] * edge[2] - along[2] * edge[1], along[2] * edge[0] - along[0] * edge[2], along[0] * edge[1] - along[1] * edge[0]];
  const spot = (a: number, e: number, f: number): Vec => HAND_R.map((v, i) => v + along[i]! * a + edge[i]! * e + flat[i]! * f) as unknown as Vec;
  const slice = (share: number, wide: number): { before: Corner[]; after: Corner[] } => {
    const a = 0.055 + length * share, back = -0.12 * length * share * share * 1.5 - 0.012;
    const corners: Corner[] = [
      { at: spot(a, back, 0), color: c.steel[1]!, follow }, { at: spot(a, back + wide * 0.45, 0.008), color: c.steel[2]!, follow },
      { at: spot(a, back + wide, 0), color: c.steel[4]!, follow }, { at: spot(a, back + wide * 0.45, -0.008), color: c.steel[2]!, follow },
    ];
    return { before: corners, after: corners };
  };
  solid.slices([slice(0, 0.034), slice(0.3, 0.042), slice(0.6, 0.06), slice(0.8, 0.062), slice(1, 0.006)]);
  const rod = (a: number, wide: number, deep: number, color: number): Ring => ({ at: spot(a, 0, 0), wide, deep, color, follow, axis: along });
  grip.body([rod(-0.09, 0.012, 0.012, c.leather[0]!), rod(-0.08, 0.022, 0.022, c.leather[2]!), rod(-0.055, 0.015, 0.015, c.leather[1]!), rod(0.035, 0.015, 0.015, c.leather[1]!)], 6);
  solid.body([rod(0.034, 0.05, 0.05, c.steel[1]!), rod(0.05, 0.056, 0.056, c.steel[3]!), rod(0.058, 0.03, 0.03, c.steel[2]!)], 6);
}

const SURFACES = { cloth: { rough: 0.9 }, steel: { rough: 0.38, metal: 0.35 } };
/** Pictures of each clip a second, from which its keys are taken. */
const KEYS = 30;

function makeRaider(r: Raider, look: Look) {
  const c: Shades = {
    cloth: shades(look, r.cloth), tunic: shades(look, r.tunic), leather: shades(look, r.leather), skin: shades(look, r.skin), steel: shades(look, r.steel), line: look.line,
  };
  const rest = skeleton(), places = new Map(rest.map((b) => [b.name, b.at]));
  const soft = new Solid(), steel = new Solid();
  body(soft, c, places, r.girth);
  head(soft, c);
  const drawn = soft.corners.reduce((top, corner) => Math.max(top, corner.at[1]), 0);
  const scale = r.height / drawn;
  blade(steel, soft, c, r.blade / scale);
  // Light falls from above: what is low on the body is a little darker.
  for (const [i, corner] of soft.corners.entries()) soft.corners[i] = { ...corner, color: blend(corner.color, c.line, 0.22 * smooth(0.75, 0, corner.at[1])) };
  const names = rest.map((b) => b.name);
  const steps = (seconds: number): number => Math.max(8, Math.round(seconds * KEYS));
  const { idleTime, walkTime, attackTime, hurtTime } = r;
  const size = (v: Vec): Vec => [v[0] * scale, v[1] * scale, v[2] * scale];
  return {
    parts: [soft.part('cloth', names, scale, 50), steel.part('steel', names, scale, 25)],
    surfaces: structuredClone(SURFACES),
    bones: rest.map((b) => ({ ...b, at: size(b.at) })),
    clips: {
      idle: clipOf(rest, scale, idleTime, true, steps(idleTime), idle),
      walk: clipOf(rest, scale, walkTime, true, steps(walkTime), walk(r.stride / scale)),
      attack: clipOf(rest, scale, attackTime, false, steps(attackTime), attack({ ...r, lunge: r.lunge / scale })),
      hurt: clipOf(rest, scale, hurtTime, false, steps(hurtTime), hurt()),
    },
    sockets: { hand: { bone: 'hand-r', at: size(HAND_R) } },
  };
}

export const models: ModelMakers = [defineModelMaker({ kind: RaiderKind, version: 1, make: makeRaider })];
