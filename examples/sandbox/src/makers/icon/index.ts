// Things that a hero carries: a flask, a coin and a sword. The icon contract's example.

import { defineKind, t, type DataOf } from 'display-engine/core';
import { definePictureMaker, type IconMakers, type MadePicture } from 'display-engine/contracts/icon';
import { shades, themeColor, type Look } from 'display-engine/theme';

const ItemKind = defineKind('item', {
  shape: t.oneOf('flask', 'coin', 'sword'),
  /** The liquid, the metal or the blade. */
  main: themeColor('accent'),
  /** The glass, the mark or the grip. */
  other: themeColor('text'),
});

const SIZE = 24;
const MIDDLE = SIZE / 2;

/** What each shape shows at a place, measured from the middle in pixels: `main`, `other` or nothing. */
const SHAPES: Record<string, (x: number, y: number) => 'main' | 'other' | undefined> = {
  flask(x, y) {
    if (y < -8.5) return Math.abs(x) < 3 ? 'other' : undefined;
    if (y < -3) return Math.abs(x) < 2 ? 'other' : undefined;
    const d = x * x + (y - 2.5) * (y - 2.5);
    return d > 49 ? undefined : y > 0.5 && d < 36 ? 'main' : 'other';
  },
  coin(x, y) {
    const d = x * x + y * y;
    if (d > 90) return undefined;
    return Math.abs(x) + Math.abs(y) * 0.7 < 4.5 ? 'other' : 'main';
  },
  sword(x, y) {
    // Along the blade, from the grip at the lower left to the point at the upper right, and across it.
    const along = (x - y) * 0.7071, across = (x + y) * 0.7071;
    if (along > 13.5 || along < -13) return undefined;
    if (along > -5) return Math.abs(across) < Math.min(2.1, (13.5 - along) * 0.8) ? 'main' : undefined;
    if (along > -7.5) return Math.abs(across) < 5.5 ? 'other' : undefined;
    return Math.abs(across) < (along < -11 ? 2.2 : 1.5) ? 'other' : undefined;
  },
};

function makeItem(item: Readonly<DataOf<typeof ItemKind.schema>>, look: Look): MadePicture {
  const data = new Uint8Array(SIZE * SIZE * 4);
  const shape = SHAPES[item.shape]!;
  const colors = { main: shades(look, item.main), other: shades(look, item.other) };
  const at = (x: number, y: number) => (x < 2 || y < 2 || x >= SIZE - 2 || y >= SIZE - 2 ? undefined : shape(x + 0.5 - MIDDLE, y + 0.5 - MIDDLE));
  for (let y = 1; y < SIZE - 1; y++) {
    for (let x = 1; x < SIZE - 1; x++) {
      const part = at(x, y);
      const beside = [at(x - 1, y), at(x + 1, y), at(x, y - 1), at(x, y + 1)];
      // A line runs round the shape, and light falls on it from the upper left.
      if (part === undefined && beside.every((b) => b === undefined)) continue;
      const lit = at(x - 1, y) === undefined || at(x, y - 1) === undefined, dark = at(x + 1, y) === undefined || at(x, y + 1) === undefined;
      const color = part === undefined ? look.line : colors[part][lit && !dark ? 4 : dark && !lit ? 1 : 2]!;
      data.set([(color >> 16) & 255, (color >> 8) & 255, color & 255, 255], (y * SIZE + x) * 4);
    }
  }
  return { views: { default: { width: SIZE, height: SIZE, data } } };
}

export const icons: IconMakers = [definePictureMaker({ kind: ItemKind, version: 1, make: makeItem })];
