// The pit's banners (docs/design/E25-theme-record.md): an asset painted from its record and the theme. `paintBanner` is a plain
// function of the two, so the same record and look give the same pixels in Node and in every browser.

import { defineComponent, defineKind, t, type DataOf, type Plugin } from 'display-engine/core';
import { shades, themeColor, type Look } from 'display-engine/theme';

export const BannerKind = defineKind('banner', {
  cloth: themeColor('accent'),
  trim: themeColor('text'),
  emblem: t.oneOf('sun', 'bar'),
  /** Metres. */
  width: t.num(1.2),
  height: t.num(2.4),
  /** Pixels a metre. */
  detail: t.num(24),
  /** How many folds the cloth hangs in. */
  folds: t.int(3),
}, {
  check: (b) => [
    ...(b.width > 0 && b.height > 0 && b.detail > 0 ? [] : ['width, height and detail must be above 0']),
    ...(b.folds > 0 ? [] : ['folds must be above 0']),
  ],
});
export type BannerRecord = Readonly<DataOf<typeof BannerKind.schema>>;

/** Raise it when `paintBanner` gives other pixels for the same record and look. */
export const BANNER_VERSION = 1;

/** Hangs a banner: its foot is at the entity, and it faces the entity's front. */
export const Banner = defineComponent('Banner', { banner: t.ref('banner') }, { args: ['banner'] });

export const banners: Plugin = { name: 'arena-banners', kinds: [BannerKind], components: [Banner] };

export interface Picture { width: number; height: number; /** RGBA, top row first. */ data: Uint8Array }

export function paintBanner(record: BannerRecord, look: Look): Picture {
  const width = Math.max(8, Math.round(record.width * record.detail)), height = Math.max(16, Math.round(record.height * record.detail));
  const data = new Uint8Array(width * height * 4);
  const cloth = shades(look, record.cloth), trim = shades(look, record.trim);
  const middle = (width - 1) / 2, tail = width / 2, radius = width * 0.27, heart = height * 0.4;
  /** The last row of cloth in a column: the foot is cut to two points. */
  const foot = (x: number): number => height - 1 - Math.round(tail * (1 - Math.abs(x - middle) / middle));
  const inside = (x: number, y: number): boolean => x >= 0 && x < width && y >= 0 && y <= foot(x);
  /** True when some pixel within `reach` is off the cloth. */
  const near = (x: number, y: number, reach: number): boolean =>
    !inside(x - reach, y) || !inside(x + reach, y) || !inside(x, y - reach) || !inside(x, y + reach);
  const onEmblem = (x: number, y: number): boolean => {
    const dx = x - middle, dy = y - heart, d = dx * dx + dy * dy;
    if (record.emblem === 'bar') return Math.abs(dy) < radius * 0.35;
    return d < radius * radius * 0.4 || (d > radius * radius * 0.7 && d < radius * radius * 1.25);
  };
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!inside(x, y)) continue;
      // A fold runs from its lit side to its dark one.
      const fold = (x * record.folds / width) % 1;
      const shade = fold < 0.25 ? 3 : fold < 0.6 ? 2 : fold < 0.85 ? 1 : 0;
      const color = near(x, y, 1) ? look.line : near(x, y, 3) || onEmblem(x, y) ? trim[shade]! : cloth[shade]!;
      data.set([(color >> 16) & 255, (color >> 8) & 255, color & 255, 255], (y * width + x) * 4);
    }
  }
  return { width, height, data };
}
