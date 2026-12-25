/**
 * The ground under a dungeon (`underlay` in `dungeon.json`): a map's terrain, contours, rivers and roads, cropped to
 * the dungeon's extent and set under the rooms. The map is rendered by the map renderer with its own legend, title,
 * compass, scale bar, grid, labels and symbols off, and placed as a nested SVG; its ids are prefixed so they cannot
 * meet the dungeon's.
 */
import { generateMap, type MapField } from '../terrain/generate.ts';
import { renderMapSvg } from '../terrain/render.ts';
import type { MapSpec } from '../terrain/spec.ts';
import { clipped, n1 } from '../../primitives/svgdraw.ts';
import type { Crop, Frame } from '../../primitives/view.ts';
import type { DungeonSpec } from './spec.ts';

/** What the underlay needs of the sheet it lies under (a dungeon's or a settlement's). */
export type UnderlaySheet = Pick<DungeonSpec, 'cols' | 'rows' | 'underlay'>;

/**
 * The part of the map under the dungeon (or under `crop`, a window on the dungeon in its cells), in map units, cut to the
 * map; null when that lies wholly off it.
 */
export function underlayWindow(spec: UnderlaySheet, map: Pick<MapSpec, 'cols' | 'rows'>, crop: Crop = [0, 0, spec.cols, spec.rows]): Crop | null {
  const u = spec.underlay;
  if (!u) return null;
  const ox = u.origin[0] + crop[0] * u.scale, oy = u.origin[1] + crop[1] * u.scale;
  const x0 = Math.max(0, ox), y0 = Math.max(0, oy);
  const x1 = Math.min(map.cols, ox + crop[2] * u.scale), y1 = Math.min(map.rows, oy + crop[3] * u.scale);
  return x1 > x0 && y1 > y0 ? [x0, y0, x1 - x0, y1 - y0] : null;
}

/**
 * The underlay as SVG at `k` pixels per dungeon cell (empty when there is none, or it lies off the map). `theme` overrides
 * the underlay's own: a sheet drawn in black and white draws its ground in black and white too. Only the part under `crop`
 * is drawn, and its lines are as wide as the sheet's own (`lineUnit`: the pixels of a line one unit wide). It clips itself: it goes on the sheet with `clipSheet`, not inside the sheet's clip.
 */
export function underlaySvg(spec: UnderlaySheet, map: MapSpec, k: number, field?: MapField, theme?: 'color' | 'bw', crop?: Crop, lineUnit = k / 40): string {
  const u = spec.underlay, win = underlayWindow(spec, map, crop);
  if (!u || !win) return '';
  const ppu = k / u.scale;
  const svg = renderMapSvg(map, {
    theme: theme ?? u.theme ?? 'color', ppu, crop: win, lineUnit, hexes: false, field: field ?? generateMap(map),
    layers: { ...u.layers, legend: false, scale: false, compass: false, title: false, grid: false, labels: false, symbols: false },
  });
  const x = ((win[0] - u.origin[0]) / u.scale) * k, y = ((win[1] - u.origin[1]) / u.scale) * k;
  const placed = svg.replace(/^<svg ([^>]*?)width="[^"]*" height="[^"]*"/, (_m, pre: string) => `<svg ${pre}x="${n1(x)}" y="${n1(y)}" width="${n1(win[2] * ppu)}" height="${n1(win[3] * ppu)}" overflow="visible"`)
    .replace(/ id="([^"]+)"/g, ' id="u-$1"').replace(/url\(#([^)]+)\)/g, 'url(#u-$1)');
  return `<g id="underlay">${placed}</g>`;
}

/** Whether `fr` is a window on a `w` by `h` px sheet, not the whole of it. */
export const isWindow = (fr: Frame, w: number, h: number): boolean => fr.x > 0 || fr.y > 0 || fr.r < w || fr.b < h;

/**
 * A sheet's parts as drawn in the picture. The whole sheet is clipped to its frame, with an underlay among the parts left outside
 * the clip. A window on it (`window`) is not clipped: its layers clip and mask themselves, and no layer may stand in another
 * (see `clipped`). The picture's edge cuts the parts there, and paper is laid over what runs into the furniture band.
 */
export function clipSheet(parts: string[], fr: Frame, window: boolean, band: { right: number; bottom: number }, paper: string): string {
  if (window) {
    const lay = (x: number, y: number, w: number, h: number) => (w > 0 && h > 0 ? `<rect x="${n1(x)}" y="${n1(y)}" width="${n1(w)}" height="${n1(h)}" fill="${paper}"/>` : '');
    return parts.join('') + lay(fr.r, fr.y, band.right, fr.h + band.bottom) + lay(fr.x, fr.b, fr.w, band.bottom);
  }
  const at = parts.findIndex(g => g.startsWith('<g id="underlay">'));
  if (at < 0) return `<g clip-path="url(#map-clip)">${parts.join('')}</g>`;
  return clipped(parts.slice(0, at).join(''), fr) + parts[at] + clipped(parts.slice(at + 1).join(''), fr);
}
