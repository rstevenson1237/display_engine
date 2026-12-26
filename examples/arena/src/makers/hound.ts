// The pit's fighting dogs. A hound is a skeleton of round, tapered pieces that is posed once and looked at from each side, so its body,
// its light and its steps agree from every facing. Each picture is then cut down to a few shades and given a line, as a pixel artist would.

import { defineKind, t, type DataOf } from 'display-engine/core';
import { defineSpriteMaker, type MadeSprite, type SpriteMakers, type SpriteState } from 'display-engine/contracts/sprite';
import { shades, themeColor, type Look } from 'display-engine/theme';
import { type Vec } from './mesh.ts';
import { bend } from './pose.ts';

export const HoundKind = defineKind('hound', {
  coat: themeColor('muted'),
  /** Muzzle, chest and feet. */
  mark: themeColor('text'),
  collar: themeColor('accent'),
  spikes: themeColor('text'),
  eyes: themeColor('accent'),
  mouth: themeColor('accent'),
  /** Metres, from the ground to the tips of its ears. */
  height: t.num(0.8),
  /** How thick its body is. 1 is a lean, strong dog. */
  girth: t.num(1),
  /** Metres that a foot goes back while it is on the ground. */
  stride: t.num(0.3),
  /** Metres that it throws itself ahead when it bites. */
  lunge: t.num(0.16),
  /** Milliseconds. */
  idleFrame: t.int(210),
  walkFrame: t.int(70),
  /** Of the crouch, the crouch at its lowest, the leap, the bite, the shake and the end. */
  attackFrames: t.list(t.int(100), { value: [110, 190, 60, 90, 90, 120] }),
  hurtFrames: t.list(t.int(100), { value: [70, 110, 130] }),
}, {
  check: (h) => [
    ...(h.height > 0 && h.girth > 0 ? [] : ['height and girth must be above 0']),
    ...(h.attackFrames.length === 6 ? [] : ['attack-frames needs 6 times']),
    ...(h.hurtFrames.length === 3 ? [] : ['hurt-frames needs 3 times']),
    ...([h.idleFrame, h.walkFrame, ...h.attackFrames, ...h.hurtFrames].every((v) => v > 0) ? [] : ['each frame needs a time above 0']),
  ],
});
type Hound = Readonly<DataOf<typeof HoundKind.schema>>;

/** The pack that hounds go in. Its record says the same number of pixels to a metre. */
const PACK = 'beasts', PIXELS = 48;
const WIDTH = 96, HEIGHT = 60, ANCHOR = [48, 56] as const;
/** Radians that the viewer looks down, so that the far feet stand a little higher than the near ones. */
const LOOK_DOWN = 0.2;
/** Where the light comes from on the screen: x to the right, y up, z to the viewer. The same for every side. */
const LIGHT: Vec = [-0.45, 0.74, 0.5];

/** How much larger than life the head is, so that the face can be read. */
const HEAD = 1.16;

/** Which way a paw is from its place at rest, in metres ahead and up. */
type Step = readonly [ahead: number, up: number];
interface Stance {
  /** Metres that the body is ahead and up. */
  body: Step;
  /** Radians that the front of the body goes down. */
  tilt: number;
  /** Metres that the head is ahead and up, seen from the shoulders, and radians that the nose points down and to its left. */
  head: Step;
  nose: number;
  glance: number;
  /** Radians that the mouth is open. */
  jaw: number;
  /** 0 is up, 1 is flat. */
  ears: number;
  /** Radians that the tail is raised, and metres that it is to its left. */
  tail: number;
  wag: number;
  /** Front right, front left, back right, back left. */
  paws: readonly [Step, Step, Step, Step];
}

const STILL: Stance = {
  body: [0, 0], tilt: 0, head: [0, 0], nose: 0.12, glance: 0, jaw: 0.1, ears: 0.25, tail: -0.4, wag: 0, paws: [[0, 0], [0.03, 0], [-0.02, 0], [0.05, 0]],
};

type Paint = 'coat' | 'back' | 'mark' | 'collar' | 'mouth' | 'spikes' | 'eyes' | 'line';
/** A round piece from one place to another. */
interface Piece { from: Vec; to: Vec; thick: number; thin: number; paint: Paint; /** Seen only as a dot of one shade. */ dot?: number }

/** The dog in metres: x to its left, y up, z ahead. */
function pieces(s: Stance, girth: number): Piece[] {
  const out: Piece[] = [];
  const sin = Math.sin(s.tilt), cos = Math.cos(s.tilt);
  const onBody = ([x, y, z]: Vec): Vec => {
    const up = y - 0.48, ahead = z + 0.05;
    return [x, 0.48 + up * cos - ahead * sin + s.body[1], -0.05 + ahead * cos + up * sin + s.body[0]];
  };
  const add = (from: Vec, to: Vec, thick: number, thin: number, paint: Paint): void => { out.push({ from, to, thick, thin, paint }); };
  const g = girth;
  // The trunk: a deep chest and a narrow waist.
  add(onBody([0, 0.475, 0.2]), onBody([0, 0.47, 0.03]), 0.152 * g, 0.14 * g, 'coat');
  add(onBody([0, 0.47, 0.03]), onBody([0, 0.515, -0.16]), 0.14 * g, 0.095 * g, 'coat');
  add(onBody([0, 0.515, -0.16]), onBody([0, 0.515, -0.27]), 0.1 * g, 0.118 * g, 'coat');
  add(onBody([0, 0.575, 0.2]), onBody([0, 0.575, -0.26]), 0.075 * g, 0.065 * g, 'back');
  for (const side of [-1, 1]) add(onBody([side * 0.06 * g, 0.47, 0.17]), onBody([side * 0.055 * g, 0.46, 0]), 0.112 * g, 0.115 * g, 'coat');
  for (const side of [-1, 1]) add(onBody([side * 0.05, 0.4, 0.25]), onBody([side * 0.03, 0.36, 0.18]), 0.08 * g, 0.08 * g, 'mark');

  const headAt = onBody([0, 0.72, 0.4]);
  const skull: Vec = [headAt[0], headAt[1] + s.head[1], headAt[2] + s.head[0]];
  const throat = onBody([0, 0.53, 0.25]), mid = (k: number): Vec => throat.map((v, i) => v + (skull[i]! - v) * k) as unknown as Vec;
  add(throat, mid(0.85), 0.122 * g, 0.082 * g, 'coat');
  add(mid(0.4), mid(0.56), 0.119 * g, 0.111 * g, 'collar');
  const nose = Math.sin(s.nose), level = Math.cos(s.nose), aside = Math.sin(s.glance), on = Math.cos(s.glance);
  /** A place on the head: x to its left, y up and z ahead of the skull. */
  const onHead = (at: Vec, open = 0): Vec => {
    const [x, y, z] = [at[0] * HEAD, at[1] * HEAD, at[2] * HEAD];
    const down = z * Math.sin(open), out2 = z * Math.cos(open);
    const up = y - down, ahead = out2;
    const v = up * level - ahead * nose, w = ahead * level + up * nose;
    return [skull[0] + x * on + w * aside, skull[1] + v, skull[2] + w * on - x * aside];
  };
  add(onHead([0, 0, 0]), onHead([0, -0.005, 0.045]), 0.094, 0.084, 'coat');
  add(onHead([0, -0.012, 0.07]), onHead([0, -0.018, 0.19]), 0.06, 0.046, 'mark');
  add(onHead([0, 0.02, 0.07]), onHead([0, 0.008, 0.18]), 0.036, 0.026, 'coat');
  add(onHead([0, 0.006, 0.212]), onHead([0, 0.006, 0.216]), 0.03, 0.03, 'line');
  add(onHead([0, -0.05, 0.03]), onHead([0, -0.055, 0.165], s.jaw), 0.045, 0.03, 'mark');
  if (s.jaw > 0.25) {
    add(onHead([0, -0.04, 0.06], s.jaw * 0.5), onHead([0, -0.045, 0.14], s.jaw * 0.6), 0.03, 0.024, 'mouth');
    for (const x of [-0.024, 0.024]) {
      out.push({ from: onHead([x, -0.062, 0.18]), to: onHead([x, -0.075, 0.18]), thick: 0.011, thin: 0.008, paint: 'spikes', dot: 4 });
      out.push({ from: onHead([x, -0.028, 0.155], s.jaw), to: onHead([x, -0.018, 0.155], s.jaw), thick: 0.01, thin: 0.008, paint: 'spikes', dot: 4 });
    }
  }
  for (const side of [-1, 1]) {
    const back = s.ears;
    add(onHead([side * 0.062, 0.05, -0.005]), onHead([side * (0.115 + 0.02 * back), 0.14 - 0.085 * back, -0.02 - 0.075 * back]), 0.036, 0.013, 'back');
    out.push({ from: onHead([side * 0.05, 0.034, 0.075]), to: onHead([side * 0.05, 0.034, 0.08]), thick: 0.017, thin: 0.017, paint: 'eyes', dot: 4 });
  }
  // Spikes stand up from the collar all round.
  const collar = mid(0.48), axis = [0, skull[1] - throat[1], skull[2] - throat[2]] as const, long = Math.sqrt(axis[1] ** 2 + axis[2] ** 2);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2, x = Math.cos(a), r = Math.sin(a);
    const way: Vec = [x, (r * axis[2]) / long, (-r * axis[1]) / long];
    const at = (far: number): Vec => collar.map((v, k) => v + way[k]! * far) as unknown as Vec;
    out.push({ from: at(0.118 * g), to: at(0.14 * g), thick: 0.012, thin: 0.01, paint: 'spikes', dot: 3 });
  }

  s.paws.forEach(([ahead, up], i) => {
    const side = i % 2 === 0 ? -1 : 1, x = side * 0.135 * g;
    if (i < 2) {
      const top = onBody([side * 0.13 * g, 0.44, 0.18]), wrist: Vec = [x, 0.115 + up, 0.215 + ahead - up * 0.5];
      const { joint, end } = bend(top, wrist, 0.18, 0.18, [0, 0, -1]);
      add(onBody([side * 0.115 * g, 0.5, 0.16]), top, 0.08 * g, 0.075 * g, 'coat');
      add(top, joint, 0.072 * g, 0.048, 'coat');
      add(joint, end, 0.046, 0.034, 'mark');
      const toe: Vec = [x, Math.max(0.033, end[1] - 0.082), end[2] + 0.045];
      add(end, toe, 0.034, 0.034, 'mark');
      add(toe, [toe[0], toe[1], toe[2] + 0.02], 0.036, 0.032, 'mark');
    } else {
      const top = onBody([side * 0.1 * g, 0.48, -0.27]), hock: Vec = [x, 0.175 + up * 0.9, -0.375 + ahead - up * 0.6];
      const { joint, end } = bend(top, hock, 0.21, 0.19, [0, 0.1, 1]);
      add(top, joint, 0.102 * g, 0.062, 'coat');
      add(joint, end, 0.056, 0.034, 'coat');
      const toe: Vec = [x, Math.max(0.033, end[1] - 0.14), end[2] + 0.055 - up * 0.3];
      add(end, toe, 0.033, 0.032, 'mark');
      add(toe, [toe[0], toe[1], toe[2] + 0.03], 0.036, 0.032, 'mark');
    }
  });
  const root = onBody([0, 0.575, -0.35]), rise = Math.sin(s.tail), far = Math.cos(s.tail);
  const half: Vec = [s.wag * 0.4, root[1] + 0.13 * rise, root[2] - 0.13 * far];
  add(root, half, 0.034, 0.027, 'back');
  add(half, [s.wag, half[1] + 0.13 * Math.sin(s.tail + 0.5), half[2] - 0.13 * Math.cos(s.tail + 0.5)], 0.027, 0.014, 'back');
  return out;
}

/** Metres to the tips of the ears, as it is drawn here. */
const DRAWN = 0.9;

/** How a side is looked at: which way of the dog is to the right on the screen, and which is towards the viewer. */
const SIDES: Readonly<Record<string, { right: Vec; near: Vec }>> = {
  s: { right: [1, 0, 0], near: [0, 0, 1] },
  e: { right: [0, 0, 1], near: [-1, 0, 0] },
  n: { right: [-1, 0, 0], near: [0, 0, -1] },
};

type Colors = Readonly<Record<Paint, readonly number[]>>;

/** One picture of the dog. */
function draw(all: readonly Piece[], side: string, scale: number, colors: Colors, line: number): Uint8Array {
  const { right, near } = SIDES[side]!;
  const depth = new Float64Array(WIDTH * HEIGHT).fill(-Infinity), color = new Int32Array(WIDTH * HEIGHT).fill(-1);
  const sin = Math.sin(LOOK_DOWN), cos = Math.cos(LOOK_DOWN), size = PIXELS * scale;
  const seen = ([x, y, z]: Vec): Vec => {
    const across = x * right[0] + z * right[2], close = x * near[0] + z * near[2];
    return [ANCHOR[0] + across * size, ANCHOR[1] - 1 - (y * cos - close * sin) * size, (close * cos + y * sin) * size];
  };
  // The lowest paw stands on the anchor's row and is flat below. Its line is that row.
  const low = Math.max(...all.map((p) => seen(p.to)[1] + p.thin * size));
  const drop = ANCHOR[1] - 0.4 - low, ground = ANCHOR[1] - 2;
  for (const p of all) {
    const a = seen(p.from), b = seen(p.to);
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1]), Math.abs(b[2] - a[2])) * 2));
    for (let i = 0; i <= steps; i++) {
      const k = i / steps, r = (p.thick + (p.thin - p.thick) * k) * size;
      const cx = a[0] + (b[0] - a[0]) * k, cy = a[1] + (b[1] - a[1]) * k + drop, cz = a[2] + (b[2] - a[2]) * k;
      for (let y = Math.max(0, Math.floor(cy - r)); y <= Math.min(ground, cy + r); y++) {
        for (let x = Math.max(0, Math.floor(cx - r)); x <= Math.min(WIDTH - 1, cx + r); x++) {
          const dx = x + 0.5 - cx, dy = y + 0.5 - cy, rest = r * r - dx * dx - dy * dy;
          if (rest < 0) continue;
          const up = Math.sqrt(rest), at = y * WIDTH + x;
          if (cz + up <= depth[at]!) continue;
          depth[at] = cz + up;
          const lit = (dx * LIGHT[0] - dy * LIGHT[1] + up * LIGHT[2]) / r;
          const shade = p.dot ?? (lit > 0.86 ? 4 : lit > 0.6 ? 3 : lit > 0.22 ? 2 : lit > -0.15 ? 1 : 0);
          color[at] = colors[p.paint][shade]!;
        }
      }
    }
  }
  const out = new Uint8Array(WIDTH * HEIGHT * 4);
  const set = (at: number, c: number): void => { out.set([(c >> 16) & 255, (c >> 8) & 255, c & 255, 255], at * 4); };
  const next = [-1, 1, -WIDTH, WIDTH];
  for (let y = 1; y < HEIGHT - 1; y++) {
    for (let x = 1; x < WIDTH - 1; x++) {
      const at = y * WIDTH + x;
      if (color[at]! >= 0) {
        // A line where something nearer passes in front.
        const jumps = (from: number, n: number): boolean => color[from + n]! >= 0 && depth[from + n]! - depth[from]! > 0.085 * size;
        // A back that slopes away steeply jumps at every pixel, and gets the line at its brow only.
        const behind = next.some((n) => jumps(at, n) && !(at + 2 * n >= 0 && at + 2 * n < color.length && jumps(at + n, n)));
        set(at, behind ? line : color[at]!);
      } else if (next.some((n) => color[at + n]! >= 0)) set(at, line);
    }
  }
  return out;
}

const TURN = Math.PI * 2;

function stances(h: Hound): Record<string, { loop: boolean; durations: readonly number[]; frames: Stance[] }> {
  const idle = [0, 1, 2, 3].map((i): Stance => ({
    ...STILL, body: [0, [0, 0.008, 0.02, 0.008][i]!], head: [0, [0, 0, 0.012, 0.018][i]!], jaw: [0.1, 0.1, 0.3, 0.3][i]!, ears: i === 3 ? 0.4 : 0.25, wag: [0, 0.04, 0, -0.04][i]!,
    tail: [-0.4, -0.35, -0.3, -0.35][i]!,
  }));
  const STEPS = 8;
  // A trot: a front paw goes with the back paw of the other side.
  const paw = (share: number): Step => {
    const at = share - Math.floor(share);
    if (at < 0.5) return [h.stride * (0.5 - at * 2), 0];
    const k = at * 2 - 1;
    return [h.stride * (k - 0.5), 0.11 * Math.sin(k * Math.PI)];
  };
  const walk = Array.from({ length: STEPS }, (_, i): Stance => {
    const k = i / STEPS, bounce = Math.cos(k * TURN * 2);
    const one = paw(k), two = paw(k + 0.5);
    return {
      ...STILL, body: [0, -0.012 - 0.014 * bounce], tilt: 0.02 * Math.sin(k * TURN * 2), head: [0.04, -0.035 - 0.012 * bounce], nose: 0.2, jaw: 0.3, ears: 0.55 + 0.15 * bounce,
      tail: -0.2 + 0.12 * bounce, wag: 0.05 * Math.sin(k * TURN), paws: [one, two, two, one],
    };
  });
  const { lunge } = h;
  const attack: Stance[] = [
    { ...STILL, body: [-0.06, -0.06], tilt: 0.12, head: [-0.05, -0.08], nose: 0.15, jaw: 0.1, ears: 0.8, tail: 0.15, paws: [[0.05, 0], [0.09, 0], [0, 0], [0.05, 0]] },
    { ...STILL, body: [-0.13, -0.12], tilt: 0.2, head: [-0.09, -0.1], nose: 0.05, jaw: 0.45, ears: 1, tail: 0.9, paws: [[0.06, 0], [0.1, 0], [-0.02, 0], [0.03, 0]] },
    { ...STILL, body: [lunge * 0.7, 0.07], tilt: -0.3, head: [0.05, 0.0], nose: -0.15, jaw: 0.85, ears: 1, tail: -0.1, paws: [[0.24, 0.22], [0.3, 0.16], [-0.08, 0], [-0.04, 0]] },
    { ...STILL, body: [lunge, 0], tilt: -0.05, head: [0.1, -0.04], nose: 0.25, jaw: 0.7, ears: 1, tail: 0, paws: [[0.26, 0.05], [0.3, 0], [-0.07, 0], [-0.03, 0]] },
    { ...STILL, body: [lunge * 0.9, -0.05], tilt: 0.12, head: [0.07, -0.1], nose: 0.5, glance: 0.35, jaw: 0.05, ears: 0.9, tail: 0.3, paws: [[0.22, 0], [0.26, 0], [-0.04, 0], [0, 0]] },
    { ...STILL, body: [lunge * 0.4, -0.03], tilt: 0.05, head: [0.02, -0.05], nose: 0.2, jaw: 0.25, ears: 0.6, tail: 0.4, paws: [[0.1, 0], [0.14, 0], [-0.02, 0], [0.03, 0]] },
  ];
  const hurt: Stance[] = [
    { ...STILL, body: [-0.08, 0.01], tilt: -0.18, head: [-0.08, 0.05], nose: -0.55, glance: 0.5, jaw: 0.6, ears: 1, tail: -0.5, paws: [[0.03, 0.09], [0.0, 0.02], [0.02, 0], [0.06, 0]] },
    { ...STILL, body: [-0.12, -0.09], tilt: -0.02, head: [-0.1, -0.1], nose: 0.3, glance: 0.7, jaw: 0.35, ears: 1, tail: -0.9, paws: [[0, 0], [-0.03, 0], [0, 0], [0.05, 0]] },
    { ...STILL, body: [-0.07, -0.1], tilt: 0.08, head: [-0.06, -0.15], nose: 0.45, glance: 0.3, jaw: 0.1, ears: 1, tail: -0.9, paws: [[0, 0], [0.02, 0], [0, 0], [0.05, 0]] },
  ];
  return {
    idle: { loop: true, durations: idle.map(() => h.idleFrame), frames: idle }, walk: { loop: true, durations: walk.map(() => h.walkFrame), frames: walk },
    attack: { loop: false, durations: h.attackFrames, frames: attack }, hurt: { loop: false, durations: h.hurtFrames, frames: hurt },
  };
}

function makeHound(h: Hound, look: Look): MadeSprite {
  const coat = shades(look, h.coat);
  const colors: Colors = {
    // The back is a shade darker than the flanks.
    coat, back: [coat[0], coat[0], coat[1], coat[2], coat[3]], mark: shades(look, h.mark), collar: shades(look, h.collar), mouth: shades(look, h.mouth),
    spikes: shades(look, h.spikes), eyes: shades(look, h.eyes), line: [look.line, look.line, look.line, look.line, coat[1]],
  };
  const facings = Object.keys(SIDES), scale = h.height / DRAWN;
  const states = Object.fromEntries(Object.entries(stances(h)).map(([name, { loop, durations, frames }]): [string, SpriteState] => {
    const posed = frames.map((s) => pieces(s, h.girth));
    return [name, { loop, durations: [...durations], frames: facings.map((side) => posed.map((p) => draw(p, side, scale, colors, look.line))) }];
  }));
  return { width: WIDTH, height: HEIGHT, anchor: [...ANCHOR], facings, states };
}

export const sprites: SpriteMakers = [defineSpriteMaker({ kind: HoundKind, version: 1, pack: PACK, make: makeHound })];
