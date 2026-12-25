// The painted ground: neighbouring terrains meet with nothing else between them (#109), and an underlay's lines suit the sheet over it (#108).
import { describe, expect, test } from 'vitest';
import { chaikin, simplifyShared, type Line } from '../../primitives/trace.ts';
import * as M from '../index.ts';
import { generateMap, renderMapSvg, terrainLayers, type MapField, type TerrainLayer } from './index.ts';
import { newMap, TERRAINS } from './spec.ts';

/** Whether a point is inside closed rings, holes left out (evenodd, as they are filled). */
function inside(lines: Line[], x: number, y: number): boolean {
  let odd = false;
  for (const { pts } of lines) for (let i = 0, j = pts.length - 2; i < pts.length; j = i, i += 2)
    if ((pts[i + 1]! > y) !== (pts[j + 1]! > y) && x < pts[i]! + ((y - pts[i + 1]!) / (pts[j + 1]! - pts[i + 1]!)) * (pts[j]! - pts[i]!)) odd = !odd;
  return odd;
}
const painted = (layers: TerrainLayer[], x: number, y: number) => { for (let i = layers.length - 1; i > 0; i--) if (inside(layers[i]!.lines, x, y)) return layers[i]!.terrain; return layers[0]!.terrain; };
/** The terrains of the samples within `r` samples of a point's own. */
function near(f: MapField, x: number, y: number, r: number): Set<string> {
  const out = new Set<string>(), i = Math.floor(x * f.res), j = Math.floor(y * f.res);
  for (let b = j - r; b <= j + r; b++) for (let a = i - r; a <= i + r; a++) out.add(TERRAINS[f.terrain[Math.min(f.h - 1, Math.max(0, b)) * f.w + Math.min(f.w - 1, Math.max(0, a))]!]!);
  return out;
}

describe('#109 the ground is painted with no gap between terrains', () => {
  test('every point shows a terrain found beside it, at any seed and preset', () => {
    for (const preset of ['regional', 'local'] as const) for (const seed of [2, 5, 9]) {
      const s = newMap('t', preset, { cols: 14, rows: 12, seed }), f = generateMap({ ...s, gen: { ...s.gen, sea: 0.35, simplify: 0 } }), layers = terrainLayers(f), wrong: string[] = [];
      expect(layers.length).toBeGreaterThan(3);
      for (let y = 0.013; y < 12; y += 0.09) for (let x = 0.013; x < 14; x += 0.09) {
        const shown = painted(layers, x, y);
        if (!near(f, x, y, 2).has(shown)) wrong.push(`${preset} ${seed} ${x.toFixed(2)},${y.toFixed(2)} ${shown}`);
      }
      expect(wrong).toEqual([]);
    }
  });
  test('water is painted over land, deep water over both, whichever covers more', () => {
    const f: MapField = { ...generateMap(newMap('t', 'regional', { cols: 6, rows: 6 })), rivers: [], roads: [] };
    f.terrain.fill(TERRAINS.indexOf('deep'));
    f.terrain.fill(TERRAINS.indexOf('water'), 0, f.w * 6); f.terrain.fill(TERRAINS.indexOf('grass'), 0, f.w * 3);
    expect(terrainLayers(f).map(l => l.terrain)).toEqual(['grass', 'water', 'deep']);
  });
  test('rings that share a stretch keep the same points along it', () => {
    const ring = (pts: number[]): Line => chaikin({ pts, closed: true }, 2);
    // two shapes with one wavy side in common, their points listed from different starts and in opposite directions
    const wavy = Array.from({ length: 21 }, (_, i) => [i, 5 + Math.sin(i * 1.3) * 0.4]).flat(), back = Array.from({ length: 21 }, (_, i) => [20 - i, 5 + Math.sin((20 - i) * 1.3) * 0.4]).flat();
    const [a, b] = simplifyShared([[ring([...wavy, 20, 0, 0, 0])], [ring([20, 10, ...back, 0, 10])]], 0.3).map(lines => lines[0]!) as [Line, Line];
    const along = (l: Line) => { const out: string[] = []; for (let i = 0; i < l.pts.length; i += 2) if (l.pts[i]! > 1 && l.pts[i]! < 19 && Math.abs(l.pts[i + 1]! - 5) < 1) out.push(`${l.pts[i]},${l.pts[i + 1]}`); return out.sort(); };
    expect(along(a).length).toBeGreaterThan(3);
    expect(along(a).length).toBeLessThan(40);
    expect(along(a)).toEqual(along(b));
  });
});

describe('#108 the lines of an underlay', () => {
  const coast = newMap('c', 'regional', { cols: 24, rows: 24, seed: 2, gen: { ...newMap('c', 'regional').gen, sea: 0.4, rivers: 2 } }), field = generateMap(coast);
  const widths = (svg: string) => [...svg.slice(svg.indexOf('<g id="underlay">')).matchAll(/id="u-(terrain|rivers|contours)".*?<\/g>/gs)].flatMap(g => [...g[0].matchAll(/stroke-width="([\d.]+)"/g)].map(w => +w[1]!));
  const underlay = { map: 'c.json', origin: [6, 6] as [number, number], scale: 0.002 };
  test('are as wide as the sheet\'s own, however far its map is blown up', () => {
    const crypt = M.dungeon.newDungeon('d', { cols: 60, rows: 60, underlay }), under = M.dungeon.renderDungeonSvg(crypt, { ppu: 40, underlay: { map: coast, field } });
    expect(widths(under).length).toBeGreaterThan(2);
    expect(Math.max(...widths(under))).toBeLessThanOrEqual(2);
  });
  test('a map drawn on its own keeps its widths', () => {
    expect(renderMapSvg(coast, { field, ppu: 80 })).toContain('stroke="#3d6a8f" stroke-width="2.6"');
  });
});
