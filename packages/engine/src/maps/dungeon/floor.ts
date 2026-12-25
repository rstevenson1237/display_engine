/**
 * The floor as drawn, read from the layout (never derived a second time): which room or corridor owns a point, which owns
 * each cell, which units meet along a cell edge, and whether each door stands on a wall between two floors. `facts` and
 * `check` read it, so a consumer does not rebuild the floor to test a file.
 *
 * A built corridor's floor is its centre line stroked to its width, square at the ends and mitred at the bends (as the
 * renderer draws it); a natural passage's floor is its outline; a room's floor is its outline.
 */
import { sharedEdges, type P } from './geom.ts';
import { inPolygon, type CorridorGeom, type DoorGeom, type DungeonLayout, type RoomGeom } from './layout.ts';
import { isFloor, type DungeonSpec } from './spec.ts';
import * as exact from '../../primitives/exact.ts';

/** The longest a mitred bend's point reaches past its corner, in half widths, before the bend is cut square (SVG's default). */
const MITRE_LIMIT = 4;

/**
 * A built corridor's floor as convex polygons, exactly as its stroke is drawn: a rectangle for each run, square ends reaching
 * half a width past the line's two ends, and a mitred piece on the outer side of each bend.
 */
export function bandPieces(pts: number[], width: number): number[][] {
  const h = width / 2, runs: { ax: number; ay: number; bx: number; by: number; ux: number; uy: number }[] = [];
  for (let i = 0; i + 3 < pts.length; i += 2) {
    const [ax, ay, bx, by] = pts.slice(i, i + 4), L = exact.hypot(bx! - ax!, by! - ay!);
    if (L >= 1e-9) runs.push({ ax: ax!, ay: ay!, bx: bx!, by: by!, ux: (bx! - ax!) / L, uy: (by! - ay!) / L });
  }
  const out: number[][] = [];
  runs.forEach(({ ax, ay, bx, by, ux, uy }, i) => {
    const nx = -uy * h, ny = ux * h, back = i === 0 ? h : 0, on = i === runs.length - 1 ? h : 0;
    const x0 = ax - ux * back, y0 = ay - uy * back, x1 = bx + ux * on, y1 = by + uy * on;
    out.push([x0 + nx, y0 + ny, x1 + nx, y1 + ny, x1 - nx, y1 - ny, x0 - nx, y0 - ny]);
    const next = runs[i + 1];
    if (!next) return;
    const turn = ux * next.uy - uy * next.ux, along = ux * next.ux + uy * next.uy;
    if (Math.abs(turn) < 1e-9) return;
    // the outer side of the bend, where the two runs' corners stand apart
    const side = turn > 0 ? -1 : 1, p: P = [bx + side * nx, by + side * ny], q: P = [bx - side * next.uy * h, by + side * next.ux * h];
    // the mitre's point lies on the bisector, h / cos(half the turn) from the corner
    const cosHalf = Math.sqrt((1 + along) / 2), reach = 1 / (1 + along);
    const tip = cosHalf * MITRE_LIMIT >= 1 ? [bx + (p[0] - bx + q[0] - bx) * reach, by + (p[1] - by + q[1] - by) * reach] : [];
    out.push([bx, by, ...p, ...tip, ...q]);
  });
  return out;
}

/** Whether (x, y) is in a convex polygon, or on its edge. */
function inConvex(p: number[], x: number, y: number): boolean {
  let side = 0;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
    const dx = p[i]! - p[j]!, dy = p[i + 1]! - p[j + 1]!, off = (dx * (y - p[j + 1]!) - dy * (x - p[j]!)) / (exact.hypot(dx, dy) || 1);
    if (Math.abs(off) <= 1e-9) continue;
    if (side && Math.sign(off) !== side) return false;
    side = Math.sign(off);
  }
  return true;
}

const PIECES = new WeakMap<number[], { width: number; pieces: number[][] }>();
/** `bandPieces`, kept for each centre line: a floor is asked about point by point. */
function piecesOf(pts: number[], width: number): number[][] {
  const had = PIECES.get(pts);
  if (had?.width === width) return had.pieces;
  const pieces = bandPieces(pts, width);
  PIECES.set(pts, { width, pieces });
  return pieces;
}

/** Whether (x, y) is on a built corridor's floor (see `bandPieces`). A line with no length has a square floor, its width across. */
export function inBand(pts: number[], width: number, x: number, y: number): boolean {
  const pieces = piecesOf(pts, width), h = width / 2 + 1e-9;
  if (!pieces.length) return pts.length >= 4 && Math.abs(x - pts[0]!) <= h && Math.abs(y - pts[1]!) <= h;
  return pieces.some(p => inConvex(p, x, y));
}

/** Whether (x, y) is on a corridor's floor. */
export const inCorridor = (c: CorridorGeom, x: number, y: number): boolean => (c.outline ? inPolygon(c.outline, x, y) : inBand(c.pts, c.width, x, y));

/** A unit of floor: a room (by its index in `rooms`) or a corridor (by its index in `corridors`). */
export type Owner = { room: number } | { corridor: number };

/** A unit's name in facts: `room:<id>` or `corridor:<index>`. */
export const ownerName = (spec: DungeonSpec, o: Owner): string => ('room' in o ? `room:${spec.rooms[o.room]!.id}` : `corridor:${o.corridor}`);

/** Every unit whose floor holds (x, y): rooms first, in file order, then corridors. Cellars and yards are not floor, unless `all`. */
export function ownersAt(l: DungeonLayout, x: number, y: number, all = false): Owner[] {
  const out: Owner[] = [];
  l.rooms.forEach((g, i) => { if ((all || isFloor(g.room) || g.room.fill === 'building') && inPolygon(g.outline, x, y)) out.push({ room: i }); });
  l.corridors.forEach((c, i) => { if (inCorridor(c, x, y)) out.push({ corridor: i }); });
  return out;
}

const same = (a: Owner, b: Owner) => ('room' in a ? 'room' in b && a.room === b.room : 'corridor' in b && a.corridor === b.corridor);
const has = (xs: Owner[], o: Owner) => xs.some(x => same(x, o));

/** The owner of each cell (by its centre): an index into `owners` (rooms, then corridors), -1 for rock. */
export interface FloorGrid { cols: number; rows: number; owners: Owner[]; cells: Int32Array; /** Every unit at each cell, where more than one. */ shared: Map<number, number[]> }

export function floorGrid(spec: DungeonSpec, l: DungeonLayout): FloorGrid {
  const owners: Owner[] = [...l.rooms.map((_, i) => ({ room: i })), ...l.corridors.map((_, i) => ({ corridor: i }))];
  const R = l.rooms.length, cells = new Int32Array(spec.cols * spec.rows).fill(-1), shared = new Map<number, number[]>();
  for (let y = 0; y < spec.rows; y++) for (let x = 0; x < spec.cols; x++) {
    const at = ownersAt(l, x + 0.5, y + 0.5).map(o => ('room' in o ? o.room : R + o.corridor));
    if (!at.length) continue;
    cells[y * spec.cols + x] = at[0]!;
    if (at.length > 1) shared.set(y * spec.cols + x, at);
  }
  return { cols: spec.cols, rows: spec.rows, owners, cells, shared };
}

/** Each row of the grid as runs: owner index, cells, owner index, cells, … (-1 for rock). */
export function gridRows(g: FloorGrid): number[][] {
  const rows: number[][] = [];
  for (let y = 0; y < g.rows; y++) {
    const row: number[] = [];
    for (let x = 0; x < g.cols; x++) {
      const v = g.cells[y * g.cols + x];
      if (row.length && row[row.length - 2] === v) row[row.length - 1]!++;
      else row.push(v!, 1);
    }
    rows.push(row);
  }
  return rows;
}

/** The pairs of units whose cells meet edge to edge, with how many cell edges they share (owner indices, a < b). */
export function adjacency(g: FloorGrid): { a: number; b: number; along: number }[] {
  const count = new Map<string, number>();
  const add = (p: number, q: number) => { if (p < 0 || q < 0 || p === q) return; const k = p < q ? `${p},${q}` : `${q},${p}`; count.set(k, (count.get(k) ?? 0) + 1); };
  for (let y = 0; y < g.rows; y++) for (let x = 0; x < g.cols; x++) {
    const v = g.cells[y * g.cols + x];
    if (x + 1 < g.cols) add(v!, g.cells[y * g.cols + x + 1]!);
    if (y + 1 < g.rows) add(v!, g.cells[(y + 1) * g.cols + x]!);
  }
  return [...count].map(([k, along]) => { const [a, b] = k.split(',').map(Number); return { a: a!, b: b!, along }; }).sort((p, q) => p.a - q.a || p.b - q.b);
}

/** How far either side of a door its two floors are looked for (cells). */
export const DOOR_PROBE = 0.25;

/**
 * Where a door stands: `wall` (between the floor it leads from and a different floor it leads to), `open` (the floor runs on
 * through it: a door in open floor), `rock` (one side is rock), or `end` (at a corridor's point end: a dead end or the way off
 * the map). `behind` and `ahead` are the units either side of it.
 */
export interface DoorStand { on: 'wall' | 'open' | 'rock' | 'end'; behind: Owner[]; ahead: Owner[] }

export function doorStand(spec: DungeonSpec, l: DungeonLayout, d: DoorGeom): DoorStand {
  const a = (d.angle * Math.PI) / 180, ux = exact.cos(a), uy = exact.sin(a);
  // every room counts here: a door may lead out of a cellar or a yard
  const behind = ownersAt(l, d.x - ux * DOOR_PROBE, d.y - uy * DOOR_PROBE, true), ahead = ownersAt(l, d.x + ux * DOOR_PROBE, d.y + uy * DOOR_PROBE, true);
  let from: Owner = { room: -1 }, to: Owner = { room: -1 };
  // a door in the run (`midDoors`) stands in the corridor's own floor: that is where it was put
  if (d.mid) return { on: 'open', behind, ahead };
  if (d.connection !== undefined) {
    const c = l.connections[d.connection], ia = l.rooms.findIndex(g => g.room.id === c!.a), ib = l.rooms.findIndex(g => g.room.id === c!.b);
    from = { room: ia }; to = { room: ib };
  } else {
    // a corridor's door stands at the end it leaves a room by: that room behind it, the corridor ahead
    const sc = spec.corridors[d.corridor], g = l.corridors[d.corridor];
    const k = g!.ends.findIndex(e => e && Math.abs(e.x - d.x) < 1e-9 && Math.abs(e.y - d.y) < 1e-9);
    const end = sc![k === 1 ? 'to' : 'from'];
    if ('at' in end) return { on: 'end', behind, ahead };
    from = 'room' in end ? { room: l.rooms.findIndex(r => r.room.id === end.room) } : { corridor: spec.corridors.findIndex(c => c.id === end.corridor) };
    to = { corridor: d.corridor };
  }
  if (!behind.length || !ahead.length) return { on: 'rock', behind, ahead };
  const leaves = has(behind, from) && !has(ahead, from);
  const enters = 'room' in to ? has(ahead, to) && !has(behind, to) : has(ahead, to);
  // any other floor on both sides (a room the door stands inside) runs on through it; a corridor's own floor reaches back past its door
  const through = behind.some(o => has(ahead, o) && !same(o, to));
  return { on: leaves && enters && !through ? 'wall' : 'open', behind, ahead };
}

/** A corridor's floor as polygons: a natural passage's outline, or a built corridor's pieces (see `bandPieces`). */
export const corridorPieces = (c: CorridorGeom): number[][] => (c.outline ? [c.outline] : piecesOf(c.pts, c.width));

/** How far a ray from (x, y) along the unit direction (dx, dy) runs before it is on one of `polys`: 0 when it starts on one, Infinity when it meets none. */
function rayTo(polys: number[][], x: number, y: number, dx: number, dy: number): number {
  let best = Infinity;
  for (const p of polys) {
    if (inPolygon(p, x, y)) return 0;
    for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
      const ex = p[i]! - p[j]!, ey = p[i + 1]! - p[j + 1]!, det = dx * ey - dy * ex;
      if (Math.abs(det) < 1e-12) continue;
      const qx = p[j]! - x, qy = p[j + 1]! - y, t = (qx * ey - qy * ex) / det, u = (qx * dy - qy * dx) / det;
      if (t >= 0 && u >= 0 && u <= 1) best = Math.min(best, t);
    }
  }
  return best;
}

/**
 * How far natural passage `index` may wander from its centre line, from (x, y) along the unit direction (dx, dy), and leave a wall
 * `wall` thick between its floor and every other. Where the passage at its plain width would run into a floor (the room it
 * leaves, a passage it joins or crosses), they are meant to meet and nothing holds it back. Passages are outlined in file
 * order: one that comes later is still at its plain width here, so the rock between the two is shared evenly.
 */
export function wanderRoom(rooms: RoomGeom[], corridors: CorridorGeom[], natural: (index: number) => boolean, index: number, wall: number): (x: number, y: number, dx: number, dy: number) => number {
  const own = corridors[index], h = own!.width / 2;
  const floors = rooms.filter(g => isFloor(g.room)).map(g => ({ plain: [g.outline], drawn: [g.outline], later: false }));
  corridors.forEach((c, i) => { if (i !== index) floors.push({ plain: piecesOf(c.pts, c.width), drawn: corridorPieces(c), later: natural(i) && !c.outline }); });
  // only floors near the passage can meet it: it never wanders further than its own width
  const box = (polys: number[][]) => { const p = polys.flat(), xs = p.filter((_, i) => i % 2 === 0), ys = p.filter((_, i) => i % 2); return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]; };
  const [x0, y0, x1, y1] = box([own!.pts]), pad = 2 * own!.width + wall;
  const near = floors.filter(f => { const [a, b, c, d] = box([...f.plain, ...f.drawn]); return a! <= x1! + pad && c! >= x0! - pad && b! <= y1! + pad && d! >= y0! - pad; });
  return (x, y, dx, dy) => {
    let most = Infinity;
    for (const f of near) {
      const plain = rayTo(f.plain, x, y, dx, dy);
      if (plain < h - 1e-6) continue;
      most = Math.min(most, f.later ? h + (plain - h) / 2 - wall / 2 : (f.drawn === f.plain ? plain : rayTo(f.drawn, x, y, dx, dy)) - wall);
    }
    return Math.max(most, 0.6 * h);
  };
}

/** Where two different units' floors meet along a line: `a`'s floor on one side, `b`'s on the other, and nothing else on either. */
export interface Boundary { a: Owner; b: Owner; seg: [P, P] }

const STEP = 0.125;

/** The stretches of `seg` along which only `a` lies on one side and only `b` on the other (a door, a third floor or an overlap breaks it). */
function apart(l: DungeonLayout, a: Owner, b: Owner, seg: [P, P]): [P, P][] {
  const [p, q] = seg, L = exact.hypot(q[0] - p[0], q[1] - p[1]);
  if (L < 1e-6) return [];
  const ux = (q[0] - p[0]) / L, uy = (q[1] - p[1]) / L, nx = -uy * 0.05, ny = ux * 0.05;
  const ok = (t: number) => {
    const x = p[0] + ux * t, y = p[1] + uy * t, s1 = ownersAt(l, x + nx, y + ny), s2 = ownersAt(l, x - nx, y - ny);
    const only = (s: Owner[], o: Owner) => s.length === 1 && same(s[0]!, o);
    return (only(s1, a) && only(s2, b)) || (only(s1, b) && only(s2, a));
  };
  const n = Math.max(1, Math.ceil(L / STEP)), out: [P, P][] = [];
  let start = -1;
  for (let k = 0; k <= n; k++) {
    const t = Math.min(L, (k + 0.5) * (L / n)), good = k < n && ok(t);
    if (good && start < 0) start = k;
    if (!good && start >= 0) {
      const t0 = start * (L / n), t1 = k * (L / n);
      out.push([[p[0] + ux * t0, p[1] + uy * t0], [p[0] + ux * t1, p[1] + uy * t1]]);
      start = -1;
    }
  }
  return out;
}

/**
 * Where a corridor's floor meets a room's floor or another corridor's along a line (touching, not overlapping): the walls
 * `style.sharedWalls: true` draws there. Floors that overlap (a corridor into its room, two corridors sharing cells) have no
 * boundary there, so an opening is left wherever a corridor runs into a floor.
 */
export function corridorBoundaries(l: DungeonLayout): Boundary[] {
  const out: Boundary[] = [], pieces = l.corridors.map(corridorPieces);
  const floors = l.rooms.filter(g => isFloor(g.room));
  const meet = (a: Owner, b: Owner, pa: number[], pb: number[]) => { for (const seg of sharedEdges(pa, pb)) for (const s of apart(l, a, b, seg)) out.push({ a, b, seg: s }); };
  l.corridors.forEach((c, i) => {
    if (c.outline) return;
    for (const g of floors) for (const piece of pieces[i]!) meet({ room: g.index }, { corridor: i }, g.outline, piece);
    for (let j = i + 1; j < l.corridors.length; j++) if (!l.corridors[j]!.outline) for (const pa of pieces[i]!) for (const pb of pieces[j]!) meet({ corridor: i }, { corridor: j }, pa, pb);
  });
  return out;
}
