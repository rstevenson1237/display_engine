// Made sprites as a pack (docs/design/E27-asset-contracts.md section 3), in the form that the sprite player reads.

import { spriteProblems } from './problems.ts';
import { type MadeSprite, type Pixels } from './types.ts';

/** Says in `pack.json` that makers wrote the pack, so that artgen's half of `art:sync` leaves it alone. */
export const MADE_PACK = 'display-engine makers';
/** The width of an atlas, unless one frame is wider, and its greatest height. */
const ATLAS = 1024;
const ATLAS_TALLEST = 4096;

export interface SpriteInPack {
  id: string;
  /** The kind of its record. */
  kind: string;
  key: string;
  sprite: MadeSprite;
}

type Frame = [atlas: number, x: number, y: number, w: number, h: number, facing: number, state: string, frame: number, variant: number];

/** Lays the sprites of one pack out. Throws, saying why, for one that is not whole. */
export function packSprites(pack: string, sprites: readonly SpriteInPack[]): { manifest: object; atlases: Pixels[] } {
  for (const { id, sprite } of sprites) {
    const problems = spriteProblems(sprite);
    if (problems.length > 0) throw new Error(`sprite "${id}": ${problems.join('; ')}`);
  }
  const width = Math.max(ATLAS, ...sprites.map((s) => s.sprite.width));
  const atlases: { height: number; put: { x: number; y: number; w: number; h: number; data: ArrayLike<number> }[] }[] = [{ height: 0, put: [] }];
  let x = 0, y = 0, row = 0;
  // Left to right in rows, one pixel apart.
  const place = (w: number, h: number, data: ArrayLike<number>): [number, number, number] => {
    if (x + w > width) { x = 0; y += row + 1; row = 0; }
    if (y + h > ATLAS_TALLEST && y > 0) { atlases.push({ height: 0, put: [] }); x = y = row = 0; }
    const atlas = atlases.at(-1)!;
    const at: [number, number, number] = [atlases.length - 1, x, y];
    atlas.put.push({ x, y, w, h, data });
    atlas.height = Math.max(atlas.height, y + h);
    row = Math.max(row, h);
    x += w + 1;
    return at;
  };
  const assets: Record<string, object> = {};
  for (const { id, kind, key, sprite: s } of sprites) {
    const frames: Frame[] = [];
    for (const [state, def] of Object.entries(s.states)) {
      def.frames.forEach((list, facing) => list.forEach((data, i) => {
        frames.push([...place(s.width, s.height, data), s.width, s.height, facing, state, i, 0]);
      }));
    }
    assets[id] = {
      kind, view: 'made', size: [s.width, s.height], anchor: [...s.anchor], directions: s.facings.length, facings: [...s.facings],
      states: Object.fromEntries(Object.entries(s.states).map(([state, { durations, loop }]) => [state, {
        frames: durations.length, fps: Math.round((1000 * durations.length) / durations.reduce((a, b) => a + b, 0) * 1000) / 1000, loop, durations: [...durations],
      }])),
      frames, variants: ['base'], version: 'made', sourceHash: key,
    };
  }
  return {
    manifest: {
      format: 1, pack, generator: MADE_PACK, direction: { id: 'theme', version: 1 }, runtime: null,
      atlases: atlases.map((_, i) => `${pack}-${i}.png`), assets,
    },
    atlases: atlases.map(({ height, put }) => {
      const data = new Uint8Array(width * height * 4);
      for (const p of put) {
        for (let r = 0; r < p.h; r++) {
          for (let i = 0; i < p.w * 4; i++) data[((p.y + r) * width + p.x) * 4 + i] = p.data[r * p.w * 4 + i]!;
        }
      }
      return { width, height, data };
    }),
  };
}
