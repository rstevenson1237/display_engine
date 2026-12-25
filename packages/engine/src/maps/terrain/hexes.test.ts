// Hex maps: every hex takes the icon closest to its ground, the coast follows the generated one, and icons set by hand win.
import { describe, expect, test } from 'vitest';
import * as map from './index.ts';
import { HEX_GLYPHS, HEX_TILES, hexFacts, hexMap, matchHex, newMap, renderMapSvg, setHexes, validateMap } from './index.ts';
import { hexCorner, hexRiver, isSeaTile, NEIGHBOURS } from './hexes.ts';
import { GROUND_GROUPS } from './hextiles.ts';
import { TERRAINS } from './spec.ts';
import { underlaySvg } from '../dungeon/underlay.ts';

const hexed = (over: Partial<map.MapSpec> = {}) => newMap('t', 'regional', { cols: 16, rows: 12, seed: 5, hexes: { on: true }, ...over });
const all = { circle: [8, 6, 30] as [number, number, number] };

describe('the hex icons', () => {
  test('every icon has known drawings and fits that add up; no two look alike in black and white', () => {
    const looks = new Set<string>();
    for (const [id, t] of Object.entries(HEX_TILES)) {
      expect(t.glyphs.length, id).toBeGreaterThan(0);
      expect(t.glyphs.length, id).toBeLessThanOrEqual(4);
      for (const g of t.glyphs) expect(HEX_GLYPHS[g], `${id}: ${g}`).toBeTruthy();
      looks.add(t.glyphs.join(' '));
      for (const f of t.fits ?? []) {
        expect(Object.values(f.ground).reduce((a, b) => a + b, 0), id).toBeCloseTo(1);
        for (const k of Object.keys(f.ground)) expect([...TERRAINS, ...Object.keys(GROUND_GROUPS)]).toContain(k);
      }
    }
    expect(looks.size).toBe(Object.keys(HEX_TILES).length);
  });

  test('the closest fit follows terrain, its mix and its height', () => {
    expect(matchHex({ shares: { grass: 1 }, height: 0.2 })).toBe('grassland');
    expect(matchHex({ shares: { grass: 1 }, height: 0.55 })).toBe('hills');
    expect(matchHex({ shares: { forest: 1 }, height: 0.1 })).toBe('forest-heavy');
    expect(matchHex({ shares: { forest: 0.6, grass: 0.4 }, height: 0.1 })).toBe('forest');
    expect(matchHex({ shares: { forest: 0.9, grass: 0.1 }, height: 0.47 })).toBe('forested-hills');
    expect(matchHex({ shares: { marsh: 0.5, forest: 0.5 }, height: 0.1 })).toBe('swamp');
    expect(matchHex({ shares: { rock: 1 }, height: 0.7 })).toBe('mountains');
    expect(matchHex({ shares: { snow: 1 }, height: 0.9 })).toBe('mountains-snow');
    expect(matchHex({ shares: { deep: 1 }, height: 0 })).toBe('deep-water');
    // half under water is water; less is judged on its land alone
    expect(matchHex({ shares: { water: 0.5, forest: 0.5 }, height: 0.1 })).toBe('water');
    expect(matchHex({ shares: { water: 0.45, forest: 0.55 }, height: 0.1 })).toBe('forest-heavy');
  });
});

describe('a hex map', () => {
  test('covers the sheet with the grid\'s own hexes, and reads the ground under each', () => {
    const m = hexed(), f = map.generateMap(m), h = hexMap(m, f), cells = map.gridGeometry(m).cells;
    expect(h.hexes.filter(x => x.name).map(x => x.name).sort()).toEqual(cells.map(c => c.name).sort());
    for (const c of cells) expect(h.at(c.x, c.y)!.name).toBe(c.name);
    for (let y = 0.05; y < m.rows; y += 0.37) for (let x = 0.05; x < m.cols; x += 0.37) {
      const at = h.at(x, y)!;
      expect(at).toBeDefined();
      expect(Math.hypot(at.x - x, at.y - y)).toBeLessThanOrEqual(h.R + 1e-9);
    }
    for (const x of h.hexes) {
      expect(Object.values(x.shares).reduce((a, b) => a + b, 0)).toBeCloseTo(1);
      const sea = (x.shares.deep ?? 0) + (x.shares.water ?? 0);
      expect(isSeaTile(x.tile), x.name).toBe(sea >= 0.5);
    }
  });

  test('neighbours share the edge they are listed for; q and r are axial', () => {
    const h = hexMap(hexed()), a = h.at(8, 6)!;
    NEIGHBOURS.forEach(([dq, dr], i) => {
      const b = h.hexes.find(x => x.q === a.q + dq && x.r === a.r + dr)!, [x0, y0] = hexCorner(a, h.R, i), [x1, y1] = hexCorner(a, h.R, i + 1);
      expect((a.x + b.x) / 2).toBeCloseTo((x0 + x1) / 2);
      expect((a.y + b.y) / 2).toBeCloseTo((y0 + y1) / 2);
    });
    // osr-vtt's centre of q,r, for a hex of circumradius 1 with 0,0 at the origin
    const o = h.hexes.find(x => x.name === '0101')!;
    for (const x of h.hexes) { expect((x.x - o.x) / h.R).toBeCloseTo(1.5 * x.q); expect((x.y - o.y) / h.R).toBeCloseTo(Math.sqrt(3) * (x.r + x.q / 2)); }
  });

  test('works at any hex size, down to one smaller than a sample', () => {
    for (const size of [0.25, 0.5, 2.5, 20]) {
      const m = hexed({ cols: 8, rows: 6, grid: { type: 'hex', size, coords: false } });
      expect(hexMap(m).hexes.every(h => HEX_TILES[h.tile] && Number.isFinite(h.height)), String(size)).toBe(true);
    }
  });

  test('sand is a beach by the water and dunes inland', () => {
    const inland = hexMap(hexed({ edits: [{ op: 'paint', terrain: 'grass', shape: all }, { op: 'paint', terrain: 'sand', shape: { circle: [8, 6, 2] } }] }));
    expect(inland.at(8, 6)!.tile).toBe('dunes');
    const shore = hexMap(hexed({ edits: [{ op: 'paint', terrain: 'water', shape: all }, { op: 'paint', terrain: 'sand', shape: { circle: [8, 6, 0.8] } }] }));
    expect(shore.at(8, 6)!.tile).toBe('beach');
  });

  test('a river that ends in water reaches a water hex', () => {
    let checked = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const m = hexed({ seed, gen: { ...hexed().gen, rivers: 6 } }), f = map.generateMap(m), h = hexMap(m, f);
      for (const r of f.rivers.filter(r => r.mouth)) {
        const [ex, ey] = r.pts.slice(-2);
        if (!h.hexes.some(x => isSeaTile(x.tile) && Math.hypot(x.x - ex!, x.y - ey!) < 2)) continue;
        const p = hexRiver(h, r), end = h.at(p[p.length - 2]!, p[p.length - 1]!);
        if (end) { expect(isSeaTile(end.tile)).toBe(true); checked++; }
      }
    }
    expect(checked).toBeGreaterThan(5);
  });
});

describe('icons set by hand and the file', () => {
  test('a set icon wins, `auto` takes it back, and the ground is untouched', () => {
    const m = hexed(), auto = hexFacts(m).find(h => h.hex === '0304')!;
    setHexes(m, { set: { '0304': 'volcano' } });
    expect(m.hexes).toEqual({ on: true, set: { '0304': 'volcano' } });
    expect(hexFacts(m).find(h => h.hex === '0304')).toEqual({ ...auto, tile: 'volcano', set: true });
    setHexes(m, { set: { '0304': 'auto' } });
    expect(m.hexes).toEqual({ on: true });
    expect(() => setHexes(m, { set: { '9901': 'volcano' } })).toThrow(/no such hex/);
  });

  test('turning it on puts the map on a hex grid; the validator names a bad icon', () => {
    const m = newMap('t', 'local');
    expect(() => hexFacts(m)).toThrow(/hex grid/);
    setHexes(m, { on: true });
    expect(m.grid.type).toBe('hex');
    expect(validateMap({ ...m, hexes: { on: true, set: { C4: 'lava' } } })).toEqual([expect.stringContaining('hexes.set.C4: a hex'), expect.stringContaining('hexes.set.C4: unknown icon "lava"')]);
    expect(validateMap({ ...m, hexes: {} })).toEqual([expect.stringContaining('hexes:')]);
  });
});

describe('drawing it', () => {
  test('hexes replace the terrain and contours; off, or without the field, the map draws as before', () => {
    const m = hexed(), svg = renderMapSvg(m), { hexes: _, ...plain } = m;
    expect(svg).toContain('id="terrain"');
    expect(svg).toContain('id="water"');
    expect(svg).not.toContain('id="contours"');
    expect(renderMapSvg(m, { layers: { contours: true } })).toContain('id="contours"');
    expect(renderMapSvg(m, { hexes: false })).toBe(renderMapSvg(plain));
    expect(renderMapSvg(plain, { hexes: true })).toBe(svg);
    expect(renderMapSvg({ ...m, grid: { ...m.grid, type: 'square' } })).toBe(renderMapSvg({ ...plain, grid: { ...m.grid, type: 'square' } }));
  });

  test('the legend lists the icons in the window; black and white has no colour', () => {
    const m = hexed(), used = new Set(hexFacts(m).map(h => HEX_TILES[h.tile]!.name)), svg = renderMapSvg(m);
    for (const name of used) expect(svg).toContain(`>${name}</text>`);
    const win = renderMapSvg(m, { crop: [0, 0, 2, 2] });
    expect((win.match(/<g id="legend">.*?<\/g><\/g><\/g>/)?.[0] ?? win).length).toBeLessThan(svg.length);
    for (const c of renderMapSvg(m, { theme: 'bw' }).match(/#[0-9a-f]{6}/g)!) expect(c.slice(1, 3) === c.slice(3, 5) && c.slice(3, 5) === c.slice(5, 7), c).toBe(true);
  });

  test('a sheet laid over a hex map still shows its smooth ground', () => {
    const m = hexed(), { hexes: _, ...plain } = m, sheet = { cols: 10, rows: 10, underlay: { map: 'm.json', origin: [2, 2] as [number, number], scale: 0.5 } };
    expect(underlaySvg(sheet, m, 20)).toBe(underlaySvg(sheet, plain, 20));
  });
});
