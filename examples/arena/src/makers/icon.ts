// The icons for what the player does. Each is a thing in its own colours and what happens to it in the mark's colour, so the three read as one
// set. The light is the portraits': from above and to the left.

import { defineKind, t, type DataOf } from 'display-engine/core';
import { definePictureMaker, type IconMakers, type MadePicture } from 'display-engine/contracts/icon';
import { shades, themeColor, type Look } from 'display-engine/theme';
import { Painter, type Point } from './paint.ts';

export const DeedKind = defineKind('deed', {
  shows: t.oneOf('strike', 'dodge', 'lock'),
  /** The thing: a blade, a boot, a foe. */
  main: themeColor('text'),
  /** Its lesser parts: a grip, a cuff, eyes. */
  trim: themeColor('muted'),
  /** What the player does with it. */
  mark: themeColor('accent'),
});
type Deed = Readonly<DataOf<typeof DeedKind.schema>>;

const SIZE = 24;
interface Colors { main: readonly number[]; trim: readonly number[]; mark: readonly number[]; line: number }

/** A blade in the middle of a cut, with the arc that it has drawn. */
function strike(p: Painter, c: Colors): void {
  const arc = p.lined(p.blob([[1.8, 11], [4.5, 5.5], [10, 2.2], [16.5, 2], [19.5, 3.4], [14.5, 4], [9.5, 5.8], [5.5, 9]]), c.mark[2]!, c.line);
  p.fill(p.both(arc, p.stroke([[4, 7.5], [9, 3.6], [15, 2.8]], 1.1)), c.mark[4]!);
  const blade = p.lined(p.blob([[7.8, 14.4], [13, 11], [17.5, 7], [21.8, 3.6], [21.6, 9], [17.5, 14], [10, 17.4]]), c.main[3]!, c.line);
  p.fill(p.both(blade, p.blob([[9, 16.4], [15, 13], [19, 9], [23, 3.6], [23, 12], [17, 18], [9, 19]])), c.main[1]!);
  p.lined(p.stroke([[7.5, 17], [3.5, 20.5]], 2), c.trim[2]!, c.line);
  p.lined(p.stroke([[5.7, 12.8], [11, 19.6]], 1.7), c.trim[4]!, c.line);
}

/** A boot that springs aside, with the ground rushing past behind it. */
function dodge(p: Painter, c: Colors): void {
  // The boot stands on its toe, tipped the way it goes.
  const cos = 0.96, sin = 0.28;
  const at = (points: readonly Point[]): Point[] => points.map(([x, y]) => {
    const u = (x - 15) * 0.88, v = (y - 11.5) * 0.88;
    return [15.4 + u * cos - v * sin, 11.8 + u * sin + v * cos];
  });
  const boot = p.lined(p.blob(at([[10, 3.5], [17, 2.5], [17.5, 8], [17, 11.5], [21.5, 14.5], [22, 17.5], [17, 18], [10, 17.5], [9.5, 12]])), c.main[2]!, c.line);
  p.fill(p.both(boot, p.blob(at([[10, 4], [13, 4], [12.7, 11], [12, 16], [9, 16]]))), c.main[4]!);
  p.fill(p.both(boot, p.blob(at([[15.7, 5], [18, 5], [17, 12], [23, 15], [23, 19], [14, 19], [16, 14]]))), c.main[1]!);
  p.lined(p.sharp(at([[9, 17.4], [21.8, 17.4], [21.4, 20], [15.5, 20], [15, 18.9], [13, 18.9], [13, 21], [9, 21]])), c.trim[1]!, c.line);
  p.lined(p.sharp(at([[8.6, 1.9], [18.6, 1.3], [18.6, 4.9], [8.6, 5.5]])), c.trim[3]!, c.line);
  for (const [y, from, to] of [[4, 4, 10], [9, 1.5, 8], [14, 3, 7]] as const) p.lined(p.sharp([[from, y], [to, y], [to, y + 2], [from + 2, y + 2]]), c.mark[3]!, c.line);
}

/** A helmed foe in the four corners of a mark. */
function lock(p: Painter, c: Colors): void {
  const helm = p.lined(p.blob([[7, 11.5], [8.5, 6.6], [12, 5.3], [15.5, 6.6], [17, 11.5], [16.2, 16], [12, 19.2], [7.8, 16]]), c.main[2]!, c.line);
  p.fill(p.both(helm, p.sharp([[12.6, 0], [20, 0], [20, 24], [12.6, 24]])), c.main[1]!);
  p.fill(p.both(helm, p.oval([9.8, 8.6], 1.4, 1.6)), c.main[4]!);
  p.fill(p.sharp([[8, 11], [16, 11], [16, 13], [13, 13], [13, 18], [11, 18], [11, 13], [8, 13]]), c.line);
  for (const x of [9, 14]) p.fill(p.sharp([[x, 11], [x + 1, 11], [x + 1, 12], [x, 12]]), c.trim[4]!);
  for (const [right, down] of [[false, false], [true, false], [false, true], [true, true]] as const) {
    const at = (x: number, y: number): Point => [right ? SIZE - x : x, down ? SIZE - y : y];
    p.lined(p.sharp([at(2, 2), at(8, 2), at(8, 4), at(4, 4), at(4, 8), at(2, 8)]), down ? c.mark[2]! : c.mark[3]!, c.line);
  }
}

const DRAWN = { strike, dodge, lock } as const;

function paintIcon(r: Deed, look: Look): MadePicture {
  const p = new Painter(SIZE);
  DRAWN[r.shows](p, { main: shades(look, r.main), trim: shades(look, r.trim), mark: shades(look, r.mark), line: look.line });
  return { views: { default: p.picture() } };
}

export const icons: IconMakers = [definePictureMaker({ kind: DeedKind, version: 1, make: paintIcon })];
