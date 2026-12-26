// A slime that slides along by squashing itself. The sprite contract's example.

import { defineKind, sameSin, t, type DataOf } from 'display-engine/core';
import { defineSpriteMaker, type MadeSprite, type SpriteMakers, type SpriteState } from 'display-engine/contracts/sprite';
import { shades, themeColor, type Look } from 'display-engine/theme';

const SlimeKind = defineKind('slime', {
  body: themeColor('accent'),
  eyes: themeColor('text'),
  /** Pixels. */
  width: t.int(22),
  height: t.int(18),
}, { check: (s) => (s.width >= 8 && s.width <= 26 && s.height >= 8 && s.height <= 26 ? [] : ['width and height must be from 8 to 26']) });

const SIZE = 32;
const GROUND = 30;
/** Where the eyes look, as a share of the body's half width. None are seen from behind. */
const LOOKS: Record<string, number | undefined> = { s: 0, e: 0.55, n: undefined };

/** One frame. `squash` is 0 at rest, and up to 1 when it is flat. `lean` moves its top sideways, in pixels. */
function paint(s: Readonly<DataOf<typeof SlimeKind.schema>>, look: Look, facing: string, squash: number, lean: number, shut = false): Uint8Array {
  const data = new Uint8Array(SIZE * SIZE * 4);
  const body = shades(look, s.body), eye = shades(look, s.eyes);
  const high = s.height * (1 - 0.3 * squash), half = (s.width / 2) * (1 + 0.12 * squash);
  const put = (x: number, y: number, color: number): void => {
    if (x >= 0 && x < SIZE && y >= 0 && y < SIZE) data.set([(color >> 16) & 255, (color >> 8) & 255, color & 255, 255], (y * SIZE + x) * 4);
  };
  /** Where a pixel is in the body: across from -1 to 1, up from 0 to 1. */
  const at = (x: number, y: number): { across: number; up: number; inside: boolean } => {
    const up = (GROUND - y - 0.5) / high;
    const across = (x + 0.5 - SIZE / 2 - lean * up) / half;
    return { across, up, inside: up >= 0 && across * across + up * up * up <= 1 };
  };
  for (let y = 0; y < GROUND; y++) {
    for (let x = 0; x < SIZE; x++) {
      const { across, up, inside } = at(x, y);
      if (!inside) continue;
      const edge = !at(x - 1, y).inside || !at(x + 1, y).inside || !at(x, y - 1).inside;
      const light = up - across * 0.4;
      // From behind, a darker ridge runs down its back.
      const ridge = facing === 'n' && Math.abs(across) < 0.22 && up > 0.2;
      put(x, y, edge || y === GROUND - 1 ? look.line : body[ridge ? 1 : light > 0.85 ? 4 : light > 0.55 ? 3 : light > 0.15 ? 2 : 1]!);
    }
  }
  const way = LOOKS[facing];
  if (way !== undefined) {
    const row = Math.round(GROUND - high * 0.55), middle = SIZE / 2 + way * half * 0.7 + lean * 0.5;
    for (const side of way === 0 ? [-1, 1] : [-0.45, 0.45]) {
      const x = Math.round(middle + side * half * 0.36 - 1);
      for (let i = 0; i < 3; i++) {
        for (let r = -2; r < 2; r++) if (!shut || r === 0) put(x + i, row + r, shut ? look.line : eye[3]);
      }
      if (!shut) for (const r of [-1, 0]) put(x + (way === 0 ? 1 : 2), row + r, look.line);
    }
  }
  return data;
}

function makeSlime(s: Readonly<DataOf<typeof SlimeKind.schema>>, look: Look): MadeSprite {
  const facings = Object.keys(LOOKS);
  const state = (loop: boolean, durations: number[], frame: (facing: string, i: number) => Uint8Array): SpriteState =>
    ({ loop, durations, frames: facings.map((f) => durations.map((_, i) => frame(f, i))) });
  const wave = (i: number, of: number): number => (1 - sameSin(((i / of) + 0.25) * Math.PI * 2)) / 2;
  return {
    width: SIZE, height: SIZE, anchor: [SIZE / 2, GROUND], facings,
    states: {
      idle: state(true, [260, 260, 260, 260], (f, i) => paint(s, look, f, wave(i, 4) * 0.35, 0)),
      walk: state(true, [90, 90, 90, 90, 90, 90], (f, i) => paint(s, look, f, wave(i, 6), f === 'e' ? 3 * wave(i + 2, 6) : 0)),
      hurt: state(false, [70, 90, 90], (f, i) => paint(s, look, f, [1, 0.7, 0.2][i]!, [-3, 2, 0][i]!, true)),
    },
  };
}

export const sprites: SpriteMakers = [defineSpriteMaker({ kind: SlimeKind, version: 1, pack: 'made', make: makeSlime })];
