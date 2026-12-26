// The faces of the pit's people. A face is built from flat planes under one light, from above and to the left: each form has a lit side, a
// dark side and a line. An expression moves the brows, the lids and the mouth, and leaves the rest of the picture as it is.

import { defineKind, t, type DataOf } from 'display-engine/core';
import { definePictureMaker, type MadePicture, type PortraitMakers } from 'display-engine/contracts/portrait';
import { shades, themeColor, type Look } from 'display-engine/theme';
import { Painter, type Point, type Shape } from './paint.ts';

export const FaceKind = defineKind('face', {
  person: t.oneOf('fighter', 'master'),
  skin: themeColor('text'),
  hair: themeColor('muted'),
  /** What it wears, and the metal and leather on it. */
  cloth: themeColor('accent'),
  leather: themeColor('muted'),
  metal: themeColor('accent'),
  eyes: themeColor('accent'),
  /** The whites of its eyes, and its teeth. */
  white: themeColor('text'),
  blood: themeColor('accent'),
  /** Pixels that the brows sink in anger. */
  scowl: t.num(4),
});
type Face = Readonly<DataOf<typeof FaceKind.schema>>;

const SIZE = 96, EYES: Point = [48, 41];
type Mood = 'calm' | 'angry' | 'hurt';
const MOODS: readonly Mood[] = ['calm', 'angry', 'hurt'];

type Shades = readonly number[];
interface Colors { skin: Shades; hair: Shades; cloth: Shades; leather: Shades; metal: Shades; eyes: Shades; white: Shades; blood: Shades; line: number }

const flip = (points: readonly Point[]): Point[] => points.map(([x, y]) => [SIZE - x, y]);
/** A shape that is the same on both sides of the face, from the points of its left half, top to bottom. */
const even = (half: readonly Point[]): Point[] => [...half, ...flip(half).reverse()];

/** How far the lids are open, from 0 to 1, and where the brows are: pixels down at the nose and at the temple. */
interface Side { open: number; low?: number; inner: number; outer: number }
const LIDS: Readonly<Record<Mood, (scowl: number) => { left: Side; right: Side }>> = {
  calm: () => ({ left: { open: 0.7, inner: 0.5, outer: 0 }, right: { open: 0.7, inner: 0.5, outer: 0 } }),
  angry: (scowl) => ({ left: { open: 0.72, low: 0.8, inner: scowl, outer: -2.5 }, right: { open: 0.72, low: 0.8, inner: scowl, outer: -2.5 } }),
  hurt: () => ({ left: { open: 0.5, inner: -3.5, outer: 2.5 }, right: { open: 0, inner: 1.5, outer: 3 } }),
};

/** One eye with its lids. `way` is -1 for the eye on the left of the picture and 1 for the other. */
function eye(p: Painter, c: Colors, way: -1 | 1, apart: number, half: number, side: Side): void {
  const x = EYES[0] + way * apart, y = EYES[1];
  const at = (out: number, down: number): Point => [x + way * out, y + down];
  if (side.open <= 0) {
    // Pressed shut: a hard fold that bends up, and creases beside it.
    p.fill(p.stroke([at(-half, 0), at(0, 2.2), at(half, 0.5)], [1.5, 2.6, 1.5]), c.line);
    p.fill(p.stroke([at(-half + 1, -2.5), at(0, -1), at(half - 1, -2.5)], 1.1), c.skin[0]!);
    p.fill(p.stroke([at(half + 1, 0), at(half + 4, -2)], 1.1), c.skin[0]!);
    p.fill(p.stroke([at(half + 1, 2), at(half + 4, 3)], 1.1), c.skin[0]!);
    return;
  }
  const tall = 4.6 * side.open, slant = side.inner * 0.35;
  const lid: Point[] = [at(-half, 1), at(-half * 0.45, -tall * 0.7 + slant), at(half * 0.25, -tall * 0.85), at(half, -0.5)];
  const low = 2.6 * (side.low ?? 1);
  const open = p.blob([...lid, at(half * 0.4, low), at(-half * 0.4, low)]);
  p.fill(open, way < 0 ? c.white[2]! : c.white[1]!);
  p.fill(p.both(open, p.oval([x + 0.5, y - 0.6], 3, 3.3)), c.eyes[1]!);
  p.fill(p.both(open, p.oval([x + 0.3, y + 0.6], 2, 1.6)), c.eyes[3]!);
  p.fill(p.both(open, p.oval([x + 0.5, y - 0.8], 1.45, 1.45)), c.line);
  p.fill(p.both(open, p.sharp([[x - 2, y - 2.5], [x, y - 2.5], [x, y - 1], [x - 2, y - 1]])), c.white[4]!);
  p.fill(p.stroke(lid, [1.2, 2.2, 2.2, 1.6]), c.line);
  p.fill(p.stroke([at(-half * 0.6, low + 1.4), at(half * 0.2, low + 1.8), at(half * 0.9, low)], 1.1), c.skin[1]!);
}

function brow(p: Painter, color: number, way: -1 | 1, side: Side, shape: { inner: number; outer: number; y: number; thick: readonly number[] }): void {
  const x = (out: number): number => EYES[0] + way * out;
  const middle = (shape.inner + shape.outer) / 2 + 1;
  p.fill(p.stroke([[x(shape.inner), shape.y + side.inner], [x(middle), shape.y - 1.6 + side.inner * 0.25 + side.outer * 0.6], [x(shape.outer), shape.y + 1.5 + side.outer]], shape.thick), color);
}

/** The mouth: shut, or open with the teeth showing. `half` is half its width. */
function mouth(p: Painter, c: Colors, mood: Mood, y: number, half: number): void {
  const x = EYES[0];
  if (mood === 'calm') {
    p.fill(p.stroke([[x - half, y + 0.3], [x - 3, y - 0.3], [x, y + 0.5], [x + 3, y - 0.3], [x + half, y]], [1.1, 1.7, 1.7, 1.7, 1.2]), c.line);
    p.fill(p.stroke([[x - half * 0.6, y + 2.4], [x, y + 3], [x + half * 0.5, y + 2.4]], 1.5), c.skin[3]!);
    p.fill(p.stroke([[x - half * 0.5, y + 5], [x, y + 5.6], [x + half * 0.5, y + 5]], 1.3), c.skin[1]!);
    return;
  }
  const angry = mood === 'angry';
  const gap = angry
    ? p.blob([[x - half - 1, y + 3.5], [x - half * 0.7, y - 2.2], [x, y - 1], [x + half * 0.7, y - 2.2], [x + half + 1, y + 3.5], [x + half * 0.6, y + 5.5], [x, y + 4.8], [x - half * 0.6, y + 5.5]])
    : p.blob([[x - half, y + 5], [x - half * 0.7, y + 0.5], [x, y - 1.5], [x + half * 0.8, y - 0.5], [x + half + 2, y + 4.5], [x + half * 0.7, y + 4.2], [x, y + 3.2], [x - half * 0.6, y + 4.5]]);
  p.lined(gap, c.blood[0]!, c.line);
  // Teeth: the upper row, and the lower one where they are set together.
  p.fill(p.both(gap, p.moved(gap, 0, angry ? -4 : -3)), c.white[2]!);
  if (angry) {
    p.fill(p.without(p.both(gap, p.moved(gap, 0, 3)), p.moved(gap, 0, -4)), c.white[1]!);
    for (const tooth of [-6, -2, 2, 6]) p.fill(p.both(gap, p.stroke([[x + tooth, y - 2], [x + tooth, y + 6]], 0.9)), c.white[0]!);
  }
  p.fill(p.stroke([[x - half * 0.5, y + 8], [x, y + 8.4], [x + half * 0.5, y + 8]], 1.3), c.skin[1]!);
}

/** A cut over an eye that bleeds down the face, and a split lip. */
function wound(p: Painter, c: Colors, face: Shape, x: number): void {
  const run = p.stroke([[x, 30], [x + 1.5, 36], [x + 5, 43], [x + 6, 52], [x + 4.5, 60]], [3, 2, 2.4, 2, 1]);
  p.fill(p.both(face, run), c.blood[2]!);
  p.fill(p.both(face, p.moved(p.both(run, p.moved(run, 1, 0)), 0, 0)), c.blood[1]!);
  p.fill(p.both(face, p.stroke([[x - 3, 28], [x + 3.5, 31.5]], [1, 2.4, 1])), c.blood[0]!);
}

/** The player's fighter: lean and young, hair tied back, a nose that was broken once and an old scar across the cheek. */
function fighter(p: Painter, c: Colors, mood: Mood, scowl: number): void {
  // The tail of hair, seen behind the neck.
  const tail = p.lined(p.blob([[62, 20], [76, 26], [80, 42], [76, 58], [70, 64], [72, 48], [66, 36]]), c.hair[1]!, c.line);
  p.fill(p.both(tail, p.stroke([[68, 26], [75, 38], [74, 56]], [1, 2.2, 1])), c.hair[2]!);
  // Shoulders: cloth under a leather harness.
  const shoulders = p.lined(p.blob([[2, 104], [6, 86], [22, 78], [38, 74], [58, 74], [74, 78], [90, 86], [94, 104]]), c.cloth[2]!, c.line);
  p.fill(p.both(shoulders, p.blob([[4, 96], [8, 86], [22, 80], [34, 79], [26, 86], [16, 98]])), c.cloth[3]!);
  p.fill(p.both(shoulders, p.blob([[60, 80], [78, 80], [92, 88], [96, 104], [66, 104]])), c.cloth[1]!);
  const neck = p.lined(p.blob([[37, 56], [59, 56], [60, 72], [64, 79], [48, 90], [32, 79], [36, 72]]), c.skin[1]!, c.line);
  p.fill(p.both(neck, p.blob([[36, 72], [42, 74], [46, 84], [40, 86], [32, 79]])), c.skin[2]!);
  p.fill(p.both(neck, p.blob([[36, 56], [62, 56], [62, 74], [48, 74], [38, 68]])), c.skin[0]!);
  const strap = p.lined(p.sharp([[14, 78], [25, 75], [56, 104], [40, 104]]), c.leather[2]!, c.line);
  p.fill(p.both(strap, p.stroke([[21, 74], [54, 106]], 1.6)), c.leather[3]!);
  const plate = p.lined(p.blob([[64, 84], [74, 74], [88, 77], [97, 90], [98, 104], [70, 104]]), c.leather[1]!, c.line);
  p.fill(p.both(plate, p.blob([[67, 84], [75, 76], [86, 78], [78, 84], [70, 94]])), c.leather[3]!);
  for (const at of [[72, 90], [82, 93]] as const) { p.fill(p.oval(at, 1.9, 1.9), c.metal[1]!); p.fill(p.oval([at[0] - 0.5, at[1] - 0.5], 1.1, 1.1), c.metal[4]!); }

  // Ears, then the head.
  const ear = p.lined(p.blob([[27, 38], [31, 38], [32, 50], [28, 48]]), c.skin[2]!, c.line);
  p.fill(p.both(ear, p.stroke([[29, 41], [30, 46]], 1.2)), c.skin[0]!);
  p.lined(p.blob([[65, 38], [69, 38], [68, 48], [64, 50]]), c.skin[0]!, c.line);
  const face = p.lined(p.blob(even([[43, 14], [32, 22], [30, 36], [31, 49], [36, 60], [43, 68]])), c.skin[2]!, c.line);
  p.fill(p.both(face, p.blob([[58, 20], [68, 22], [68, 56], [56, 72], [50, 70], [57, 60], [59, 50], [62, 44], [59, 34]])), c.skin[1]!);
  p.fill(p.both(face, p.blob([[63, 40], [68, 40], [66, 58], [55, 70], [60, 58]])), c.skin[0]!);
  p.fill(p.both(face, p.blob([[34, 24], [46, 21], [48, 29], [38, 32], [33, 32]])), c.skin[3]!);
  p.fill(p.both(face, p.blob([[33, 47], [39, 47], [42, 50], [38, 53], [34, 52]])), c.skin[3]!);
  // The hollow of the cheek.
  p.fill(p.both(face, p.stroke([[34, 54], [37, 57], [39, 62]], [1, 2.4, 1])), c.skin[1]!);
  // Eye sockets.
  for (const way of [-1, 1] as const) p.fill(p.blob([[48 + way * 3, 38], [48 + way * 8, 36], [48 + way * 14, 38], [48 + way * 14, 43], [48 + way * 7, 45], [48 + way * 4, 44]]), way < 0 ? c.skin[1]! : c.skin[0]!);
  // The nose, bent a little to the right where it was broken.
  p.fill(p.blob([[47, 36], [50, 38], [51.5, 44], [50, 49], [53, 52], [52, 54], [47, 54]]), c.skin[1]!);
  p.fill(p.stroke([[46.5, 36], [48, 43], [47, 50]], [1.6, 2.6, 2.6]), c.skin[3]!);
  p.fill(p.oval([47.2, 51], 1.5, 1.2), c.skin[4]!);
  p.fill(p.stroke([[43.5, 52.5], [45.5, 54.2], [48, 54.4], [51, 54.2], [53, 52.3]], [1, 1.5, 1.2, 1.5, 1]), c.skin[0]!);

  // Hair pulled back, with a strand that came loose.
  const hair = p.lined(p.blob([[29, 38], [27, 26], [32, 14], [44, 7], [58, 8], [68, 16], [70, 28], [67, 39], [65, 32], [62, 25], [54, 20], [44, 20], [36, 24], [32, 30]]), c.hair[1]!, c.line);
  p.fill(p.both(hair, p.blob([[30, 27], [35, 15], [46, 9], [54, 10], [44, 14], [36, 21]])), c.hair[3]!);
  for (const [from, to] of [[[40, 9], [34, 23]], [[48, 8], [44, 19]], [[56, 8], [55, 19]], [[63, 12], [63, 25]]] as const) p.fill(p.both(hair, p.stroke([from, to], 1.1)), c.hair[0]!);
  p.fill(p.stroke([[42, 18], [36, 26], [35, 36]], [2.4, 2, 1]), c.hair[1]!);

  const { left, right } = LIDS[mood](scowl);
  eye(p, c, -1, 8.5, 5.5, left);
  eye(p, c, 1, 8.5, 5.5, right);
  const shape = { inner: 3.8, outer: 15.5, y: 34, thick: [3, 3.2, 1.4] };
  brow(p, c.hair[0]!, -1, left, shape);
  brow(p, c.hair[0]!, 1, right, shape);
  if (mood === 'angry') {
    p.fill(p.stroke([[46.5, 31], [47, 36]], 1.1), c.skin[0]!);
    p.fill(p.stroke([[50.5, 31], [50, 36]], 1.1), c.skin[0]!);
    for (const way of [-1, 1]) p.fill(p.stroke([[48 + way * 6, 50], [48 + way * 10, 54], [48 + way * 11.5, 59]], 1.2), c.skin[0]!);
  }
  mouth(p, c, mood, mood === 'angry' ? 58.5 : 60, 7);
  // The scar.
  p.fill(p.stroke([[33.5, 46], [38, 50], [41, 56.5]], [0.9, 1.5, 0.9]), c.skin[4]!);
  p.fill(p.stroke([[34.5, 48], [38, 51.7], [40, 57]], [0.8, 1, 0.8]), c.skin[0]!);
  if (mood === 'hurt') wound(p, c, face, 57);
}

/** The one who runs the fights: old, broad and bald, a great forked beard, a fur collar and gold. */
function master(p: Painter, c: Colors, mood: Mood, scowl: number): void {
  const robe = p.lined(p.blob([[-4, 104], [-2, 84], [14, 74], [36, 70], [60, 70], [82, 74], [98, 84], [100, 104]]), c.cloth[2]!, c.line);
  p.fill(p.both(robe, p.blob([[62, 76], [100, 80], [100, 104], [58, 104]])), c.cloth[1]!);
  // The fur, in tufts from the shoulders to the chest.
  const tufts = (out: number, down: number): Point[] => even([[30 - out, 66], [18 - out, 70 + down], [15 - out, 76], [9 - out, 77 + down], [8 - out, 85], [3 - out, 88 + down], [6, 98], [16, 94 + down], [20, 100], [30, 104]]);
  const fur = p.lined(p.sharp(tufts(3, 0)), c.leather[1]!, c.line);
  p.fill(p.both(fur, p.sharp([[-4, 60], [34, 60], [30, 76], [22, 80], [21, 87], [13, 88], [12, 96], [-4, 96]])), c.leather[2]!);
  for (const [x, y] of [[12, 78], [20, 74], [7, 84], [13, 88], [19, 82], [26, 78], [4, 92], [22, 91]] as const) p.fill(p.both(fur, p.stroke([[x, y], [x - 3, y + 6]], [2, 0.8])), c.leather[3]!);
  for (const [x, y] of [[76, 74], [84, 80], [90, 86], [78, 84], [70, 80], [83, 90], [74, 92]] as const) p.fill(p.both(fur, p.stroke([[x, y], [x + 3, y + 6]], [2, 0.8])), c.leather[0]!);

  // A chain of office, which hangs between the points of the beard.
  for (let i = 0; i <= 12; i++) {
    const k = i / 6 - 1, at: Point = [48 + k * 34, 93 - 17 * k * k];
    p.lined(p.oval(at, 2.7, 2.1), c.metal[k < 0 ? 2 : 1]!, c.line);
    p.fill(p.oval([at[0] - 0.7, at[1] - 0.7], 1.1, 0.8), c.metal[k < 0.3 ? 4 : 3]!);
  }

  const ear = p.lined(p.blob([[21, 37], [26, 36], [28, 51], [23, 49]]), c.skin[2]!, c.line);
  p.fill(p.both(ear, p.stroke([[24, 40], [25.5, 47]], 1.4)), c.skin[0]!);
  p.lined(p.blob([[70, 36], [75, 37], [73, 49], [68, 51]]), c.skin[0]!, c.line);
  const face = p.lined(p.blob(even([[42, 8], [30, 14], [25, 27], [25, 42], [26, 56], [36, 70]])), c.skin[2]!, c.line);
  p.fill(p.both(face, p.blob([[60, 8], [74, 18], [74, 64], [56, 66], [62, 50], [66, 44], [62, 30], [64, 18]])), c.skin[1]!);
  p.fill(p.both(face, p.blob([[69, 30], [76, 30], [74, 62], [64, 62], [68, 50]])), c.skin[0]!);
  p.fill(p.both(face, p.blob([[31, 20], [36, 13], [47, 11], [50, 17], [40, 21], [34, 28]])), c.skin[3]!);
  p.fill(p.both(face, p.blob([[36, 15], [42, 13], [43, 16], [38, 18]])), c.skin[4]!);
  p.fill(p.both(face, p.blob([[28, 46], [35, 46], [40, 49], [36, 53], [29, 52]])), c.skin[3]!);
  // Lines across the forehead.
  p.fill(p.stroke([[37, 25.5], [46, 24], [58, 25.5]], [0.8, 1.2, 0.8]), c.skin[1]!);
  p.fill(p.stroke([[38, 29.5], [47, 28.2], [57, 29.5]], [0.8, 1.2, 0.8]), c.skin[1]!);
  for (const way of [-1, 1] as const) {
    p.fill(p.blob([[48 + way * 4, 38], [48 + way * 9, 36], [48 + way * 16, 38], [48 + way * 16, 44], [48 + way * 9, 47], [48 + way * 5, 45]]), way < 0 ? c.skin[1]! : c.skin[0]!);
  }
  // A heavy nose.
  p.fill(p.blob([[48, 36], [52, 39], [53, 46], [57, 50], [56, 54], [48, 56]]), c.skin[1]!);
  p.fill(p.blob([[45, 37], [49, 37], [49.5, 46], [51, 51], [48, 54], [42, 53], [41, 50], [44.5, 46]]), c.skin[3]!);
  p.fill(p.oval([46.5, 50], 2, 1.6), c.skin[4]!);
  p.fill(p.stroke([[40, 51], [42, 54.5], [48, 56], [54, 54.5], [56.5, 51]], [1, 1.6, 1.4, 1.6, 1]), c.skin[0]!);

  // The beard, open round the mouth, in two points.
  const beard = p.lined(p.blob([[25, 44], [28, 51], [34, 55], [42, 57], [54, 57], [62, 55], [68, 51], [71, 44], [73, 60], [68, 76], [60, 90], [54, 82], [48, 78], [42, 82], [36, 90], [28, 76], [23, 60]]), c.hair[2]!, c.line);
  p.fill(p.both(beard, p.blob([[56, 58], [70, 48], [76, 60], [68, 80], [60, 92], [55, 82], [58, 70]])), c.hair[1]!);
  p.fill(p.both(beard, p.blob([[26, 50], [32, 57], [34, 68], [36, 80], [28, 72], [24, 60]])), c.hair[3]!);
  for (const way of [[[31, 62], [35, 74], [37, 85]], [[37, 66], [40, 74], [41, 80]], [[59, 66], [57, 74], [56, 81]], [[65, 60], [62, 74], [60, 86]]] as const) p.fill(p.both(beard, p.stroke(way, [0.8, 1.5, 0.8])), c.hair[0]!);
  for (const y of [79, 82]) for (const x of [36, 59.5]) p.fill(p.both(beard, p.stroke([[x - 5, y], [x + 5, y]], 1.6)), y === 79 ? c.metal[4]! : c.metal[1]!);

  p.lined(p.oval([48, 91], 5, 5), c.metal[1]!, c.line);
  p.fill(p.oval([47.4, 90.4], 3.8, 3.8), c.metal[3]!);
  p.fill(p.oval([48, 91], 2, 2), c.cloth[2]!);
  p.fill(p.oval([47.4, 90.4], 0.9, 0.9), c.cloth[4]!);

  const { left, right } = LIDS[mood](scowl);
  eye(p, c, -1, 10, 5.5, { ...left, open: left.open * 0.85 });
  eye(p, c, 1, 10, 5.5, { ...right, open: right.open * 0.85 });
  // Bags under the eyes.
  if (mood !== 'hurt') for (const way of [-1, 1]) p.fill(p.stroke([[48 + way * 6, 46], [48 + way * 11, 47.6], [48 + way * 15, 45.5]], [0.8, 1.3, 0.8]), way < 0 ? c.skin[0]! : c.line);
  const shape = { inner: 4.5, outer: 18, y: 34, thick: [4.4, 5, 2] };
  for (const [way, side] of [[-1, left], [1, right]] as const) {
    brow(p, c.hair[0]!, way, side, { ...shape, y: 34.8 });
    brow(p, way < 0 ? c.hair[3]! : c.hair[2]!, way, side, { ...shape, thick: [3, 3.4, 1.2], y: 33.8 });
  }
  if (mood === 'angry') for (const x of [46, 50]) p.fill(p.stroke([[x, 31], [x + (48 - x) * 0.3, 36.5]], 1.2), c.skin[0]!);
  mouth(p, c, mood, 63, 7.5);
  // The moustache hangs over the mouth, and lifts with it.
  const lift = mood === 'angry' ? -1.6 : 0;
  for (const way of [-1, 1] as const) {
    const lip = p.lined(p.blob([[48, 57 + lift], [48 + way * 7, 56.5 + lift], [48 + way * 13, 61 + lift], [48 + way * 16, 69 + lift], [48 + way * 10.5, 64.5 + lift], [48 + way * 5, 61.5 + lift], [48, 61 + lift]]), way < 0 ? c.hair[3]! : c.hair[1]!, c.hair[0]!);
    p.fill(p.both(lip, p.stroke([[48 + way * 3, 59 + lift], [48 + way * 9, 60.5 + lift], [48 + way * 14, 67 + lift]], 1)), way < 0 ? c.hair[4]! : c.hair[2]!);
  }
  // A gold ring in the ear.
  const ring = p.without(p.oval([23, 53], 3.6, 4), p.oval([23, 53], 1.7, 2.1));
  p.fill(p.rim(ring), c.line);
  p.fill(ring, c.metal[2]!);
  p.fill(p.both(ring, p.sharp([[18, 48], [23, 48], [21, 54], [18, 54]])), c.metal[4]!);
  if (mood === 'hurt') wound(p, c, face, 58);
}

const PEOPLE = { fighter, master } as const;

function paintFace(r: Face, look: Look): MadePicture {
  const colors: Colors = {
    skin: shades(look, r.skin), hair: shades(look, r.hair), cloth: shades(look, r.cloth), leather: shades(look, r.leather), metal: shades(look, r.metal),
    eyes: shades(look, r.eyes), white: shades(look, r.white), blood: shades(look, r.blood), line: look.line,
  };
  const views = Object.fromEntries(MOODS.map((mood) => {
    const p = new Painter(SIZE);
    PEOPLE[r.person](p, colors, mood, r.scowl);
    return [mood, p.picture()];
  }));
  return { views, points: { eyes: [...EYES] } };
}

export const portraits: PortraitMakers = [definePictureMaker({ kind: FaceKind, version: 1, make: paintFace })];
