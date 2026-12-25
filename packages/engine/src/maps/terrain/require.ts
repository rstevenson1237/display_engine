/**
 * `artgen map check`: each `require` entry of a map measured against the ground the generator made, and whether it is
 * met. Terrain shares are read as `map facts` reads them (whole percent over the samples of the area), so what a
 * consumer is told here is what it would read there. Nothing is reseeded and nothing is repaired: an unmet requirement
 * is named, and the remedy is the consumer's.
 */
import { coverage } from './geometry.ts';
import { samplesOf, shares } from './facts.ts';
import { generateMap, heightsOf, leastPatch, type MapField } from './generate.ts';
import { TERRAINS, type MapSpec, type Requirement, type RequirementKind, type Terrain } from './spec.ts';
import * as exact from '../../primitives/exact.ts';

export interface RequirementResult {
  id: string;
  kind: RequirementKind;
  /** What was measured: a terrain, `low-high unit`, `stream` or `road`, or `rivers`. */
  what: string;
  /** The share of the area that meets it, the farthest a required point lies from the path (map units), or the generated rivers inside a clear area. Null when there is nothing to measure (no such path). */
  measured: number | null;
  needed: number;
  /** How `measured` is held to `needed`. */
  op: '>=' | '<=';
  met: boolean;
  /** Unmet: why, where the ground shows it (what came out instead, and what kept it from what was asked). */
  why?: string;
  /** `C-forest terrain forest 0.71 < 0.80 unmet`. */
  text: string;
}

const two = (v: number) => v.toFixed(2);

/** Distance from (x, y) to the nearest point of any of the polylines. */
function distanceToLines(lines: number[][], x: number, y: number): number {
  let best = Infinity;
  for (const p of lines) for (let i = 2; i < p.length; i += 2) {
    const ax = p[i - 2], ay = p[i - 1], dx = p[i]! - ax!, dy = p[i + 1]! - ay!, l2 = dx * dx + dy * dy, t = l2 ? Math.max(0, Math.min(1, ((x - ax!) * dx + (y - ay!) * dy) / l2)) : 0;
    best = Math.min(best, exact.hypot(x - ax! - t * dx, y - ay! - t * dy));
  }
  return best;
}

function measure(spec: MapSpec, f: MapField, r: Requirement): Omit<RequirementResult, 'id' | 'kind' | 'text'> {
  if (r.kind === 'terrain') {
    const ids = samplesOf(f, r.area), measured = (shares(f, ids).find(s => s.terrain === r.terrain)?.share ?? 0) / 100;
    return { what: r.terrain, measured, needed: r.share, op: '>=', met: measured >= r.share - 1e-9 };
  }
  if (r.kind === 'height') {
    const ids = samplesOf(f, r.area), top = spec.topo.maxElevation, eps = top * 1e-6, need = r.share ?? 0.9;
    const inside = ids.filter(n => { const h = f.elevation[n]! * top; return h >= r.low - eps && h <= r.high + eps; }).length;
    const measured = ids.length ? Math.round((inside / ids.length) * 100) / 100 : 0;
    return { what: `${r.low}-${r.high} ${spec.topo.unit}`, measured, needed: need, op: '>=', met: measured >= need - 1e-9 };
  }
  if (r.kind === 'path') {
    const lines = r.path === 'stream' ? f.rivers.filter(v => v.for === r.id).map(v => v.pts) : f.roads.filter(v => v.for === r.id).map(v => v.pts), tol = r.tolerance ?? 1;
    let far = 0;
    for (let i = 0; i < r.points.length; i += 2) far = Math.max(far, distanceToLines(lines, r.points[i]!, r.points[i + 1]!));
    const measured = Number.isFinite(far) ? Math.round(far * 100) / 100 : null;
    return { what: r.path, measured, needed: tol, op: '<=', met: measured !== null && measured <= tol + 1e-9 };
  }
  // clear: the generated rivers whose centre line or banks come into the area
  const crossing = f.rivers.filter(v => v.source === 'generated' && [v.pts, v.outline].some(p => { for (let i = 0; i < p.length; i += 2) if (coverage(r.area, p[i]!, p[i + 1]!) > 0) return true; return false; }));
  return { what: 'rivers', measured: crossing.length, needed: 0, op: '<=', met: crossing.length === 0 };
}

type Of<K extends RequirementKind> = Extract<Requirement, { kind: K }>;

/** The share (0..1) of samples `a` that are among `b`. */
const overlap = (a: number[], b: Set<number>): number => (a.length ? a.filter(n => b.has(n)).length / a.length : 0);

/** Why a terrain or a height came out as something else: what is there, then the first cause that holds. Undefined when none is known. */
function reason(spec: MapSpec, f: MapField, r: Requirement): string | undefined {
  if (r.kind !== 'terrain' && r.kind !== 'height') return undefined;
  const ids = samplesOf(f, r.area), top = spec.topo.maxElevation, unit = spec.topo.unit, local = spec.preset === 'local', all = spec.require ?? [];
  if (!ids.length) return 'the area holds no ground: it is off the map or smaller than a sample';
  const mine = new Set(ids), hold = (o: Requirement & { area: Of<'terrain'>['area'] }) => { const other = samplesOf(f, o.area); return overlap(ids, new Set(other)) > 0.3 || overlap(other, mine) > 0.3; };
  const feet = (e: number) => Math.round(e * top), range = (t: Terrain): string => { const h = heightsOf(t, local); return t === 'deep' || t === 'water' ? 'at 0' : `at ${feet(h[0])} to ${feet(h[1])} ${unit}`; };
  /** Whether a terrain can stand between two heights (rock can at any height that is asked for with it). */
  const canStand = (t: Terrain, low: number, high: number): boolean => { const h = heightsOf(t, local); return t === 'rock' ? high > 0 : h[1] * top >= low && h[0] * top <= high && !((t === 'deep' || t === 'water') && high > 0); };

  if (r.kind === 'height') {
    const e = ids.map(n => f.elevation[n]).sort((a, b) => a! - b!), is = `the ground here is at ${feet(e[Math.floor(e.length * 0.1)]!)} to ${feet(e[Math.ceil(e.length * 0.9) - 1]!)} ${unit}`;
    const t = all.find((o): o is Of<'terrain'> => o.kind === 'terrain' && !canStand(o.terrain, r.low, r.high) && hold(o));
    if (t) return `${is}; ${t.id} asks for ${t.terrain} here, which is found ${range(t.terrain)}`;
    const h = all.find((o, i): o is Of<'height'> => o.kind === 'height' && i > all.indexOf(r) && (o.low > r.high || o.high < r.low) && hold(o));
    if (h) return `${is}; ${h.id}, later in the list, asks for ${h.low} to ${h.high} ${unit} here`;
    const wet = ids.filter(n => TERRAINS[f.terrain[n]!] === 'water' || TERRAINS[f.terrain[n]!] === 'deep').length / ids.length;
    return wet > 0.1 && r.low > 0 ? `${is}; ${Math.round(wet * 100)}% of it is water` : is;
  }
  const others = shares(f, ids).filter(s => s.terrain !== r.terrain && s.share >= 10).slice(0, 2).map(s => `${s.terrain} ${s.share}%`), out = others.length ? `it came out as ${others.join(' and ')}` : '';
  const say = (why: string) => (out ? `${out}; ${why}` : why);
  const paint = [...spec.edits].reverse().find(ed => ed.op === 'paint' && ed.terrain !== r.terrain && overlap(ids, new Set(samplesOf(f, ed.shape))) > 0.1);
  if (paint?.op === 'paint') return say(`a paint edit lays ${paint.terrain} over it`);
  const h = all.find((o): o is Of<'height'> => o.kind === 'height' && !canStand(r.terrain, o.low, o.high) && hold(o));
  if (h) return say(`${h.id} asks for ${h.low} to ${h.high} ${unit} here, and ${r.terrain} is found ${range(r.terrain)}`);
  const t = all.find((o, i): o is Of<'terrain'> => o.kind === 'terrain' && o.terrain !== r.terrain && i > all.indexOf(r) && hold(o));
  if (t) return say(`${t.id}, later in the list, asks for ${t.terrain} here`);
  if (ids.length < leastPatch(spec)) return say(`the area is smaller than the least patch gen.simplify ${spec.gen.simplify} keeps`);
  const mid = ids.map(n => f.elevation[n]).sort((a, b) => a! - b!)[ids.length >> 1], hs = heightsOf(r.terrain, local);
  if (r.terrain !== 'deep' && r.terrain !== 'water' && (mid! < hs[0] || mid! > hs[1])) return say(`the ground here is at about ${feet(mid!)} ${unit}, and ${r.terrain} is found ${range(r.terrain)}`);
  return out || undefined;
}

/** Every requirement of the map, measured, in the file's order. A map without any gives an empty list. */
export function checkRequirements(spec: MapSpec, field: MapField = generateMap(spec)): RequirementResult[] {
  return (spec.require ?? []).map(r => {
    const m = measure(spec, field, r), cmp = m.met ? m.op : m.op === '>=' ? '<' : '>';
    const why = m.met ? undefined : reason(spec, field, r);
    return { id: r.id, kind: r.kind, ...m, ...(why && { why }), text: `${r.id} ${r.kind} ${m.what} ${m.measured === null ? 'no path' : two(m.measured)} ${cmp} ${two(m.needed)} ${m.met ? 'met' : 'unmet'}` };
  });
}
