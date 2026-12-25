/**
 * Hex maps: the generated ground read hex by hex, each hex given the icon whose ground is the closest fit
 * (`hexes` in `map.json`). The terrain is generated as for any map; nothing here changes it, so the same file draws as
 * smooth terrain or as hexes.
 *
 * A hex at least half under water takes a water icon, any other a land icon judged on its land alone, so the coast
 * follows the generated one. Among those the closest is the one with the smallest {@link misfit}.
 */
import { generateMap, type MapField, type River } from './generate.ts';
import { gridGeometry } from './gridlines.ts';
import { GROUND_GROUPS, HEX_TILES, type GroundGroup, type HexFit } from './hextiles.ts';
import { percentShares, roundTo } from '../../primitives/round.ts';
import * as exact from '../../primitives/exact.ts';
import { TERRAINS, type MapSpec, type Terrain } from './spec.ts';

const SQRT3 = Math.sqrt(3);
const two = (n: number) => String(n).padStart(2, '0');

/** Whether a map draws as hex icons: `hexes.on`, on a hex grid. */
export const hexMode = (spec: Pick<MapSpec, 'hexes' | 'grid'>): boolean => !!spec.hexes?.on && spec.grid.type === 'hex';

export interface HexGround {
  /** Shares of the hex's samples (0..1) by terrain. */
  shares: Partial<Record<Terrain, number>>;
  /** Mean height of its land, 0..1 above the waterline (0 when it has none). */
  height: number;
}

export interface Hex extends HexGround {
  /** `0304`: column 3, row 4, as the grid's coordinates; empty for a hex cut by the sheet's edge whose centre is off it. */
  name: string;
  /** Axial coordinates (flat top): osr-vtt's hex key is `q,r`. */
  q: number;
  r: number;
  /** Centre, map units. */
  x: number;
  y: number;
  /** Its icon, a key of `HEX_TILES`. */
  tile: string;
  /** The icon was set by hand (`hexes.set`). */
  set?: true;
}

export interface HexMap { hexes: Hex[]; /** The hex a point (map units) lies in. */ at: (x: number, y: number) => Hex | undefined; /** Circumradius, map units. */ R: number }

/** Whether an icon is water: drawn over the rivers, and the coast runs round it. */
export const isSeaTile = (tile: string): boolean => tile === 'water' || tile === 'deep-water' || tile === 'reefs';

const LAND = TERRAINS.filter(t => t !== 'deep' && t !== 'water');
const seaOf = (g: HexGround) => (g.shares.deep ?? 0) + (g.shares.water ?? 0);

/** Height counts this much against ground: 0.1 off a fit's heights weighs as much as a quarter of the hex being other ground. */
const HEIGHT_WEIGHT = 2.5;

/** How far a hex's ground is from a fit: the share of the hex that is other ground, plus how far its height is off. */
export function misfit(g: HexGround, fit: HexFit): number {
  let covered = 0, off = 0, total = 0;
  for (const v of Object.values(g.shares)) total += v;
  for (const [key, want] of Object.entries(fit.ground)) {
    const have = (key in GROUND_GROUPS ? GROUND_GROUPS[key as GroundGroup] : [key as Terrain]).reduce((s, t) => s + (g.shares[t] ?? 0), 0);
    covered += have; off += Math.abs(want - have);
  }
  const [lo, hi] = fit.height ?? [0, 1];
  return (off + total - covered) / 2 + HEIGHT_WEIGHT * Math.max(0, lo - g.height, g.height - hi);
}

const SEA_KINDS = Object.keys(HEX_TILES).filter(isSeaTile), LAND_KINDS = Object.keys(HEX_TILES).filter(k => !isSeaTile(k));

/** The icon whose ground is the closest fit (the first listed where two are equal). */
export function matchHex(g: HexGround): string {
  const sea = seaOf(g), wet = sea >= 0.5;
  const land: HexGround = wet ? g : { height: g.height, shares: Object.fromEntries(LAND.map(t => [t, (g.shares[t] ?? 0) / (1 - sea)])) };
  let best = wet ? 'water' : 'grassland', least = Infinity;
  for (const kind of wet ? SEA_KINDS : LAND_KINDS) for (const fit of HEX_TILES[kind]!.fits ?? []) {
    const m = misfit(land, fit);
    if (m < least - 1e-9) { least = m; best = kind; }
  }
  return best;
}

/** Every hex that shows on the sheet, with the ground under it and its icon. */
export function hexMap(spec: MapSpec, field: MapField = generateMap(spec)): HexMap {
  const s = spec.grid.size, R = s / SQRT3, { cols: W, rows: H } = spec, byKey = new Map<string, Hex & { n: number; land: number; count: number[] }>();
  const key = (c: number, r: number) => `${c},${r}`;
  for (let c = -1; (c * 1.5) * R < W; c++) for (let r = -1; r * s < H; r++) {
    const x = R + c * 1.5 * R, y = s / 2 + r * s + (c & 1 ? s / 2 : 0);
    if (x + R <= 1e-9 || y + s / 2 <= 1e-9 || y - s / 2 >= H - 1e-9) continue;
    const on = c >= 0 && r >= 0 && x < W && y < H;
    byKey.set(key(c, r), { name: on ? `${two(c + 1)}${two(r + 1)}` : '', q: c, r: r - (c - (c & 1)) / 2, x, y, tile: '', shares: {}, height: 0, n: 0, land: 0, count: new Array<number>(TERRAINS.length).fill(0) });
  }
  const find = (x: number, y: number) => {
    // cube rounding, from the centre of the first hex
    const fq = ((2 / 3) * (x - R)) / R, fr = (y - s / 2) / s - fq / 2, fs = -fq - fr;
    let q = Math.round(fq), r = Math.round(fr);
    const dq = Math.abs(q - fq), dr = Math.abs(r - fr), ds = Math.abs(Math.round(fs) - fs);
    if (dq > dr && dq > ds) q = -r - Math.round(fs); else if (dr > ds) r = -q - Math.round(fs);
    return byKey.get(key(q, r + (q - (q & 1)) / 2));
  };
  const { res, w, h, terrain, elevation } = field;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const cell = find((i + 0.5) / res, (j + 0.5) / res), n = j * w + i, t = terrain[n];
    if (!cell) continue;
    cell.n++; cell.count[t!]!++;
    if (t! > 1) { cell.land++; cell.height += elevation[n]!; }
  }
  const hexes = [...byKey.values()].map(({ n, land, count, ...cell }): Hex => {
    if (!n) {
      // a sliver at the edge, or a hex smaller than a sample: the nearest sample stands for it
      const at = Math.min(h - 1, Math.max(0, Math.floor(cell.y * res))) * w + Math.min(w - 1, Math.max(0, Math.floor(cell.x * res)));
      n = 1; count[terrain[at]!] = 1; if (terrain[at]! > 1) { land = 1; cell.height = elevation[at]!; }
    }
    cell.height = land ? cell.height / land : 0;
    count.forEach((v, t) => { if (v) cell.shares[TERRAINS[t]!] = v / n; });
    const own = cell.name ? spec.hexes?.set?.[cell.name] : undefined;
    return { ...cell, tile: own ?? matchHex(cell), ...(own && { set: true as const }) };
  });
  const index = new Map(hexes.map(x => [`${x.q},${x.r}`, x]));
  // sand by itself is a beach only at the water's edge; inland it is dunes
  for (const x of hexes) if (x.tile === 'beach' && !x.set && !NEIGHBOURS.some(([dq, dr]) => isSeaTile(index.get(`${x.q + dq},${x.r + dr}`)?.tile ?? ''))) x.tile = 'dunes';
  return { hexes, R, at: (x, y) => { const c = find(x, y); return c && index.get(`${c.q},${c.r}`); } };
}

/** The six neighbours of a hex, by axial step: `NEIGHBOURS[i]` lies across the edge from corner i to corner i + 1. */
export const NEIGHBOURS: [number, number][] = [[1, 0], [0, 1], [-1, 1], [-1, 0], [0, -1], [1, -1]];

/** Corner `i` (0 east, then clockwise) of a hex, map units. */
export const hexCorner = (h: Pick<Hex, 'x' | 'y'>, R: number, i: number): [number, number] => [h.x + R * exact.cos((i * Math.PI) / 3), h.y + R * exact.sin((i * Math.PI) / 3)];

/**
 * A river's centre line on a hex map. One that ends in water whose shore now runs along hex edges is carried on into the
 * nearest water hex, up to two hexes off; the water is drawn over it.
 */
export function hexRiver(m: HexMap, river: River): number[] {
  const pts = river.pts, x = pts[pts.length - 2], y = pts[pts.length - 1], end = m.at(x!, y!);
  if (!river.mouth || !end || isSeaTile(end.tile)) return pts;
  let best: Hex | null = null, least = 2.01 * SQRT3 * m.R;
  for (const h of m.hexes) { const d = exact.hypot(h.x - x!, h.y - y!); if (isSeaTile(h.tile) && d < least) { least = d; best = h; } }
  return best ? [...pts, best.x, best.y] : pts;
}

/** One hex as `artgen map hexes` states it. */
export interface HexFact {
  /** `0304`: column 3, row 4. */
  hex: string;
  /** Axial coordinates, flat top. */
  q: number;
  r: number;
  /** Its icon, a key of `HEX_TILES`. */
  tile: string;
  /** Set by hand (`hexes.set`), not matched. */
  set?: true;
  /** Mean height of its land, to the nearest `topo.interval`. */
  height: number;
  /** The generated terrain in it, whole percent, most first. */
  ground: { terrain: Terrain; share: number }[];
}

/** Every hex whose centre is on the sheet, column by column: its icon and the ground it was matched to. */
export function hexFacts(spec: MapSpec, field?: MapField): HexFact[] {
  if (spec.grid.type !== 'hex') throw new Error(`${spec.id}: hexes need a hex grid (artgen map grid ${spec.id} hex)`);
  return hexMap(spec, field).hexes.filter(h => h.name).map(h => ({
    hex: h.name, q: h.q, r: h.r, tile: h.tile, ...(h.set && { set: h.set }), height: roundTo(h.height * spec.topo.maxElevation, spec.topo.interval),
    ground: percentShares(Object.entries(h.shares) as [Terrain, number][]).map(([terrain, share]) => ({ terrain, share })).sort((a, b) => b.share - a.share),
  }));
}

/**
 * Turn hex icons on (which puts the map on a hex grid) or off, and set icons by hand: hex coordinates to an icon, or to
 * `auto` for the closest fit again.
 */
export function setHexes(spec: MapSpec, change: { on?: boolean; set?: Record<string, string> }): void {
  const set = { ...spec.hexes?.set };
  if (change.on ?? spec.hexes?.on) spec.grid.type = 'hex';
  const cells = change.set && new Set(gridGeometry(spec).cells.map(c => c.name));
  for (const [hex, tile] of Object.entries(change.set ?? {})) {
    if (!cells!.has(hex)) throw new Error(`${hex}: no such hex on this map (coordinates such as 0304: column 3, row 4)`);
    if (tile === 'auto') delete set[hex]; else set[hex] = tile;
  }
  spec.hexes = { on: change.on ?? spec.hexes?.on ?? false, ...(Object.keys(set).length && { set }) };
}
