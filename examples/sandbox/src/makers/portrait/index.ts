// Villagers from the shoulders up, with three expressions. The portrait contract's example.

import { defineKind, t, type DataOf } from 'display-engine/core';
import { definePictureMaker, type MadePicture, type Pixels, type PortraitMakers } from 'display-engine/contracts/portrait';
import { shades, themeColor, type Look } from 'display-engine/theme';

const VillagerKind = defineKind('villager', {
  skin: themeColor('text'),
  hair: themeColor('muted'),
  cloth: themeColor('accent'),
  back: themeColor('panel'),
  style: t.oneOf('short', 'long', 'bald'),
  beard: t.bool(false),
  /** Half the width of the face, in pixels. */
  face: t.int(9),
}, { check: (v) => (v.face >= 7 && v.face <= 12 ? [] : ['face must be from 7 to 12']) });

const SIZE = 48;
const MIDDLE = SIZE / 2;
/** The row of the eyes, in every portrait. */
const EYES = 23;

type Mood = 'calm' | 'angry' | 'hurt';

function paint(v: Readonly<DataOf<typeof VillagerKind.schema>>, look: Look, mood: Mood): Pixels {
  const data = new Uint8Array(SIZE * SIZE * 4);
  const skin = shades(look, v.skin), hair = shades(look, v.hair), cloth = shades(look, v.cloth), back = shades(look, v.back);
  const put = (x: number, y: number, color: number): void => {
    if (x >= 0 && x < SIZE && y >= 0 && y < SIZE) data.set([(color >> 16) & 255, (color >> 8) & 255, color & 255, 255], (y * SIZE + x) * 4);
  };
  /** Fills a shape with shades that run from the light at the top left, inside a line. */
  const fill = (inside: (x: number, y: number) => boolean, light: (x: number, y: number) => number): void => {
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) {
        if (!inside(x, y)) continue;
        const edge = !inside(x - 1, y) || !inside(x + 1, y) || !inside(x, y - 1) || !inside(x, y + 1);
        put(x, y, edge ? look.line : light(x, y));
      }
    }
  };
  const oval = (cx: number, cy: number, rx: number, ry: number) => (x: number, y: number): boolean => {
    const dx = (x + 0.5 - cx) / rx, dy = (y + 0.5 - cy) / ry;
    return dx * dx + dy * dy <= 1;
  };
  const lit = (from: readonly number[], wide: number) => (x: number, y: number): number => {
    const l = (MIDDLE - x) / wide + (EYES - y) / (wide * 1.6);
    return from[l > 0.75 ? 3 : l > -0.35 ? 2 : 1]!;
  };
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) put(x, y, back[(x + y) % 16 < 8 ? 2 : 3]!);

  const crown = 25 - v.face * 0.3, wide = v.face + 2.5;
  if (v.style === 'long') fill((x, y) => oval(MIDDLE, 26, wide + 1.5, 17)(x, y), lit([hair[0], hair[0], hair[1], hair[1]], 14));
  fill((x, y) => oval(MIDDLE, 52, v.face * 1.9, 15)(x, y) || y >= 47 && Math.abs(x + 0.5 - MIDDLE) < v.face * 1.8, lit(cloth, 16));
  fill((x, y) => y >= 32 && y <= 40 && Math.abs(x + 0.5 - MIDDLE) <= 4, () => skin[1]);
  fill(oval(MIDDLE, 24.5, v.face, 12), lit(skin, v.face));
  if (v.style !== 'bald') {
    const cap = oval(MIDDLE, crown - 1, wide, 13);
    fill((x, y) => cap(x, y) && y < EYES - 4 + (Math.abs(x + 0.5 - MIDDLE) > v.face - 1.5 ? 6 : (x % 5 === 0 ? 1 : 0)), lit(hair, 12));
  }
  if (v.beard) {
    const chin = oval(MIDDLE, 25, v.face + 0.5, 14);
    fill((x, y) => chin(x, y) && y > EYES + 5, lit(hair, 12));
  }

  // The face: brows, eyes, nose and mouth. Only these change with the mood.
  const apart = Math.round(v.face * 0.45);
  for (const side of [-1, 1]) {
    const x = MIDDLE + side * apart - (side < 0 ? 1 : 0);
    const inner = x - side, outer = x + side;
    for (const c of [inner, x, outer]) {
      const brow = mood === 'angry' ? (c === inner ? -2 : c === x ? -3 : -4) : mood === 'hurt' ? (c === inner ? -4 : -3) : -4;
      put(c, EYES + brow, v.style === 'bald' ? look.line : hair[0]);
    }
    if (mood === 'hurt' && side > 0) for (const c of [inner, x, outer]) put(c, EYES, look.line);
    else {
      for (const c of [inner, x, outer]) for (const r of mood === 'angry' ? [0] : [-1, 0]) put(c, EYES + r, c === x ? look.line : skin[4]);
      if (mood === 'angry') for (const c of [inner, x, outer]) put(c, EYES - 1, look.line);
    }
  }
  for (const r of [2, 3, 4]) put(MIDDLE, EYES + r, skin[r === 4 ? 0 : 1]!);
  const mouth = EYES + 8;
  for (let c = -3; c < 3; c++) {
    const end = c === -3 || c === 2;
    put(MIDDLE + c, mouth + (mood === 'calm' ? (end ? -1 : 0) : (end ? 1 : 0)), look.line);
    if (mood === 'hurt' && !end) put(MIDDLE + c, mouth + 1, skin[4]);
  }
  return { width: SIZE, height: SIZE, data };
}

function makeVillager(v: Readonly<DataOf<typeof VillagerKind.schema>>, look: Look): MadePicture {
  return {
    views: { calm: paint(v, look, 'calm'), angry: paint(v, look, 'angry'), hurt: paint(v, look, 'hurt') },
    points: { eyes: [MIDDLE, EYES] },
  };
}

export const portraits: PortraitMakers = [definePictureMaker({ kind: VillagerKind, version: 1, make: makeVillager })];
