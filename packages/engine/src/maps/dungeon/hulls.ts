/**
 * Ship hulls (`hulls` in `dungeon.json`): the outline the rooms of a deck stand inside. A hull follows its own polygon, or is
 * drawn round its rooms as a ship: a pointed bow toward `bow`, straight sides, and a stern drawn in to a flat transom. This is
 * geometry only: the renderer draws it, `fit` makes room for it and `check` finds rooms that stand outside it.
 */
import { inPolygon, type DungeonLayout } from './layout.ts';
import type { DungeonSpec, Hull, Side } from './spec.ts';
import * as exact from '../../primitives/exact.ts';

export const HULL_DEFAULTS = { thickness: 0.4, inset: 1, bow: 'n' } as const;

export interface HullGeom {
  index: number; id?: string; thickness: number;
  /** The way the bow points. */
  bow: Side;
  /** The hull's line as a closed ring (x,y pairs, cells). */
  ring: number[];
  /** The rooms the hull names (every room, unless it says) with a corner outside its line. */
  outside: string[];
}

/** The transom's width, as a share of the beam. */
const TRANSOM = 0.7;
/** How the bow narrows: half the beam times 1 - v^BOW_CURVE, v from 0 (full beam) to 1 (the stem). */
const BOW_CURVE = 2.2;
/** The bow's and the stern's lengths, as shares of the beam. */
const BOW_LENGTH = 0.9, STERN_LENGTH = 0.5;
/** Points along each curved side. */
const STEPS = 16;

/**
 * A ship's outline round points (x,y pairs), `inset` cells clear of them at the beam and half of that at the ends. It is the
 * shortest hull of its shape that holds them all.
 */
export function shipRing(pts: number[], bow: Side, inset: number): number[] {
  // in the ship's own frame: s runs from stern to bow, t across
  const along = (x: number, y: number) => (bow === 'n' ? -y : bow === 's' ? y : bow === 'e' ? x : -x), across = (x: number, y: number) => (bow === 'n' || bow === 's' ? x : y);
  const back = (s: number, t: number): [number, number] => (bow === 'n' ? [t, -s] : bow === 's' ? [t, s] : bow === 'e' ? [s, t] : [-s, t]);
  const ps = Array.from({ length: pts.length / 2 }, (_, i) => ({ s: along(pts[2 * i]!, pts[2 * i + 1]!), t: across(pts[2 * i]!, pts[2 * i + 1]!) }));
  const t0 = Math.min(...ps.map(p => p.t)), t1 = Math.max(...ps.map(p => p.t)), mid = (t0 + t1) / 2, half = (t1 - t0) / 2 + inset, pad = inset / 2;
  const bowL = 2 * half * BOW_LENGTH, sternL = 2 * half * STERN_LENGTH;
  // the bow's curve starts where every point still has its room; the stern's, the same from the other end
  let from = -Infinity, to = Infinity;
  for (const p of ps) {
    const need = Math.min(1, (Math.abs(p.t - mid) + pad) / half);
    from = Math.max(from, p.s + pad - bowL * exact.pow(1 - need, 1 / BOW_CURVE));
    to = Math.min(to, p.s - pad + sternL * Math.min(1, Math.sqrt((1 - need) / (1 - TRANSOM))));
  }
  // a short, wide deck: the bow's curve starts where the stern's ends
  from = Math.max(from, to);
  const side: [number, number][] = [];
  for (let i = STEPS; i >= 0; i--) side.push([to - (sternL * i) / STEPS, half * (1 - (1 - TRANSOM) * exact.pow(i / STEPS, 2))]);
  for (let i = from - to > 1e-9 ? 0 : 1; i <= STEPS; i++) side.push([from + (bowL * i) / STEPS, half * (1 - exact.pow(i / STEPS, BOW_CURVE))]);
  const other = side.slice(0, -1).reverse().map(([s, w]) => back(s, mid - w));
  return [...side.map(([s, w]) => back(s, mid + w)), ...other].flat();
}

function hullGeom(h: Hull, index: number, l: DungeonLayout): HullGeom {
  const rooms = l.rooms.filter(g => !h.rooms || h.rooms.includes(g.room.id)), bow = h.bow ?? HULL_DEFAULTS.bow;
  const ring = h.poly ?? shipRing(rooms.flatMap(g => g.outline), bow, h.inset ?? HULL_DEFAULTS.inset);
  // a corner on the hull's own line is inside: it is tried a hair toward the room's middle
  const inside = (g: (typeof rooms)[number]) => g.outline.every((_, i) => i % 2 === 1 || inPolygon(ring, g.outline[i]! + (g.cx - g.outline[i]!) * 0.02, g.outline[i + 1]! + (g.cy - g.outline[i + 1]!) * 0.02));
  return { index, ...(h.id !== undefined && { id: h.id }), thickness: h.thickness ?? HULL_DEFAULTS.thickness, bow, ring, outside: rooms.filter(g => !inside(g)).map(g => g.room.id) };
}

/** The planks' seams as segments `[x0, y0, x1, y1]`, every `step` cells across the ship and cut to its outline (not by an SVG clip: a PNG of a small window loses clips inside clips). */
export function hullSeams(h: Pick<HullGeom, 'ring' | 'bow'>, step = 0.5): [number, number, number, number][] {
  const upright = h.bow === 'n' || h.bow === 's', n = h.ring.length / 2, out: [number, number, number, number][] = [];
  const at = (i: number): [number, number] => { const x = h.ring[2 * (i % n)], y = h.ring[2 * (i % n) + 1]; return upright ? [x!, y!] : [y!, x!]; };
  const across = Array.from({ length: n }, (_, i) => at(i)[0]), end = Math.max(...across);
  for (let p = (Math.floor(Math.min(...across) / step) + 1) * step; p < end - 1e-9; p += step) {
    const cuts: number[] = [];
    for (let i = 0; i < n; i++) { const [a, c] = at(i), [b, d] = at(i + 1); if (a <= p !== b <= p) cuts.push(c + ((p - a) / (b - a)) * (d - c)); }
    cuts.sort((q, r) => q - r);
    for (let i = 0; i + 1 < cuts.length; i += 2) out.push(upright ? [p, cuts[i]!, p, cuts[i + 1]!] : [cuts[i]!, p, cuts[i + 1]!, p]);
  }
  return out;
}

/** The geometry of every hull in the file, in order (one that names no room and has no line of its own goes round them all). */
export function layoutHulls(spec: DungeonSpec, l: DungeonLayout): HullGeom[] {
  return l.rooms.length ? (spec.hulls ?? []).map((h, i) => hullGeom(h, i, l)) : [];
}
