/**
 * Generated maps to compare between JavaScript engines (#118): one digest per result, of every bit of it.
 * `tests/accept/maps.spec.ts` takes them in Node and in Chromium. Browser-safe: only the generators, no files.
 */
import { expandDesign, floorGrid, generateDungeon, LAYOUTS, layoutDungeon, layoutExits, layoutGraph, layoutHulls, newDungeon, type DungeonSpec } from './dungeon/index.ts';
import { generateMap, hexMap, newMap } from './terrain/index.ts';
import { dungeonTiles, mapTiles } from './tiles/index.ts';

const float = new Float64Array(1), words = new Uint32Array(float.buffer);

/** A digest of a value: numbers by their bits, typed arrays and maps by their entries, functions left out. */
export function digest(value: unknown): string {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  const add = (n: number) => { a = Math.imul(a ^ n, 2654435761); a ^= a >>> 15; b = Math.imul(b ^ n, 1597334677); b ^= b >>> 13; };
  const text = (s: string) => { add(s.length); for (let i = 0; i < s.length; i++) add(s.charCodeAt(i)); };
  const walk = (v: unknown): void => {
    if (typeof v === 'number') { float[0] = v; add(words[0]!); add(words[1]!); }
    else if (typeof v === 'string') text(v);
    else if (v === null || typeof v !== 'object') text(typeof v === 'function' ? '' : String(v));
    else if (ArrayBuffer.isView(v)) { const xs = v as Float32Array; add(xs.length); for (let i = 0; i < xs.length; i++) walk(xs[i]); }
    else if (Array.isArray(v) || v instanceof Map || v instanceof Set) { const xs = [...v]; add(xs.length); xs.forEach(walk); }
    else for (const [k, x] of Object.entries(v)) if (x !== undefined && typeof x !== 'function') { text(k); walk(x); }
  };
  walk(value);
  return (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0');
}

/** Every case's digests, by name: `seeds` terrain maps and dungeons of each kind, and each bundled layout solved as a design. */
export function engineCases(seeds = 40): Record<string, string> {
  const out: Record<string, string> = {}, put = (name: string, v: unknown) => { out[name] = digest(v); };
  const level = (name: string, spec: DungeonSpec) => {
    const l = layoutDungeon(spec);
    put(`${name} layoutDungeon`, l); put(`${name} floorGrid`, floorGrid(spec, l)); put(`${name} dungeonTiles`, dungeonTiles(spec)); put(`${name} exits`, layoutExits(spec, l));
    if (spec.hulls) put(`${name} hulls`, layoutHulls(spec, l));
  };
  for (let seed = 1; seed <= seeds; seed++) {
    for (const preset of ['regional', 'local'] as const) {
      const spec = newMap('m', preset, { seed }), field = generateMap(spec), name = `${preset} ${seed}`;
      put(`${name} generateMap`, field); put(`${name} mapTiles`, mapTiles(spec, field));
      if (spec.grid.type === 'hex') put(`${name} hexMap`, hexMap(spec, field).hexes);
    }
    const layout = (['scatter', 'dense', 'blocks'] as const)[seed % 3], base = newDungeon('d', { seed });
    const spec = generateDungeon({ ...base, gen: { ...base.gen, layout: layout!, rooms: 6 + (seed % 9), caves: 0.4, round: 0.3 } });
    // smooth, natural passages, and a ship's hull round some levels: the parts that use the most trigonometry
    if (seed % 2) spec.corridors = spec.corridors.map(c => ({ ...c, curve: 'smooth', style: 'natural' }));
    if (seed % 4 === 0) spec.hulls = [{ bow: 'n' }];
    put(`dungeon ${seed} generateDungeon`, spec); level(`dungeon ${seed}`, spec);
  }
  for (const l of LAYOUTS) level(`layout ${l.id}`, layoutGraph(expandDesign({ id: 'd', width: 2, tries: 1, pad: 1, partial: true, uses: [{ id: 'u', layout: l.id }] }, LAYOUTS).graph).spec);
  return out;
}
