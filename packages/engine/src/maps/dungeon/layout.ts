/**
 * Dungeon geometry: each room's outline as a polygon, each corridor's centre line, and where its doors sit. The
 * renderer draws from this; the web tool uses it to find what was clicked.
 */
import { rng } from '../../primitives/rng.ts';
import { chaikin } from '../../primitives/trace.ts';
import * as exact from '../../primitives/exact.ts';
import { junctionPort, naturalOutline, portRoute, routeAround, sidePort, smoothLine, snap, tidy, type Port } from './corridors.ts';
import { nearestOnLine, pointAlong, segmentDistance, sharedEdges, type P } from './geom.ts';
import { corridorBoundaries, inBand, wanderRoom } from './floor.ts';
import { corridorOrder, corridorWallsOn, corridorWidth, isFloor, sharedWallsOn, type Corridor, type DoorKind, type DungeonSpec, type Room } from './spec.ts';
import { layoutHulls } from './hulls.ts';
import { layoutWalls } from './walls.ts';
import { routeMazes } from './maze.ts';

export interface RoomGeom { room: Room; index: number; outline: number[]; cx: number; cy: number; number?: number | string | undefined }
/** Where a corridor leaves a room (on its outline), or its point end; the angle is the direction away from the room. `along` is how far the corridor runs inside the room to get there (cells; 0 at a point end). */
export interface EndGeom { x: number; y: number; angle: number; along: number }
/** A corridor's centre line and width, where it leaves each end, and for a natural passage the outline of its floor. `unrouted`: a maze corridor no passage fitted, drawn as an elbow. */
export interface CorridorGeom { index: number; pts: number[]; width: number; ends: [EndGeom | null, EndGeom | null]; outline?: number[]; unrouted?: boolean }
/** A door: where it stands, the way through it (degrees) and its width. A corridor's door stands on the room's outer wall; a connection's (`inner`) in the wall two rooms share, with `corridor` -1. */
export interface DoorGeom { kind: DoorKind; x: number; y: number; angle: number; width: number; corridor: number; connection?: number; inner?: boolean; /** Stands in the middle of a corridor's run (`midDoors`), not at a wall. */ mid?: boolean;
  /** For a corridor's door, its ends (at -width/2 and +width/2 across the way through) that sit on a room wall running on in the way through, so the corridor's side wall carries straight on from the room's and nothing parts the two floors there. */
  flush?: [boolean, boolean] | undefined;
  /**
   * For a corridor's door where the corridor meets the room's wall at a slant (a curve, a slanted side): where its two side walls
   * meet the room's outline. The opening drawn in the wall runs between them, so the door is drawn across them, not across `width`.
   */
  span?: [P, P] }
/** A connection between two rooms: where its door or opening is, the way through from `a` to `b`, and the shared wall it is in (null when the rooms share none). */
export interface ConnectionGeom { index: number; a: string; b: string; kind: DoorKind | 'open'; x: number; y: number; angle: number; width: number; wall: [P, P] | null }
export interface DungeonLayout {
  rooms: RoomGeom[]; corridors: CorridorGeom[]; doors: DoorGeom[];
  connections: ConnectionGeom[];
  /**
   * The walls where floors meet, as x0,y0,x1,y1 segments: between touching floor rooms, less the openings of their connections,
   * and (with `style.sharedWalls: true`) where a corridor's floor touches a room's or another corridor's, less where it runs into one.
   */
  partitions: number[][];
  /** For each partition, in step with `partitions`: its own stroke weight (a factor like `style.partition`) and whether it is dashed; null for the plain wall. */
  partitionStyle: (PartitionStyle | null)[];
}
/** How one wall between floors differs from the plain one (see `connections[].weight` and `line`, `rooms[].partition`). */
export interface PartitionStyle { weight?: number; dashed?: boolean }

/** Stable seed from a room id, so a cave keeps its outline when other rooms change. */
export const idSeed = (id: string) => [...id].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 0x01000193) >>> 0, 0x811c9dc5);

/** A room's outline as x,y pairs (cells), clockwise in screen space. */
export function roomOutline(r: Room): number[] {
  const { x, y, w, h } = r, cx = x + w / 2, cy = y + h / 2;
  if (r.shape === 'rect') return [x, y, x + w, y, x + w, y + h, x, y + h];
  if (r.shape === 'poly') return r.points!.slice();
  if (r.shape === 'hexagon') {
    return r.orient === 'pointy'
      ? [cx, y, x + w, y + h / 4, x + w, y + (3 * h) / 4, cx, y + h, x, y + (3 * h) / 4, x, y + h / 4]
      : [x + w / 4, y, x + (3 * w) / 4, y, x + w, cy, x + (3 * w) / 4, y + h, x + w / 4, y + h, x, cy];
  }
  if (r.shape === 'octagon') {
    // the cut: `cut` of the shorter side exactly, else 0.3 of it to the half cell
    const c = r.cut !== undefined ? Math.min(w, h) * r.cut : Math.max(0.5, Math.round(Math.min(w, h) * 0.3 * 2) / 2);
    return [x + c, y, x + w - c, y, x + w, y + c, x + w, y + h - c, x + w - c, y + h, x + c, y + h, x, y + h - c, x, y + c];
  }
  const n = r.shape === 'circle' ? 64 : 22, out: number[] = [];
  if (r.shape === 'circle') {
    for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; out.push(cx + exact.cos(a) * w / 2, cy + exact.sin(a) * h / 2); }
    return out;
  }
  // cave: a wobbly ring (a few low harmonics with seeded phases), rounded off
  const rand = rng(r.seed ?? idSeed(r.id)), ph = [rand(), rand(), rand(), rand()].map(v => v * Math.PI * 2), amp = [0.12, 0.08, 0.05];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const f = 0.84 + amp[0]! * exact.sin(2 * a + ph[0]!) + amp[1]! * exact.sin(3 * a + ph[1]!) + amp[2]! * exact.sin(5 * a + ph[2]!) + 0.04 * (rand() - 0.5);
    out.push(cx + exact.cos(a) * (w / 2) * Math.min(1, f + 0.08), cy + exact.sin(a) * (h / 2) * Math.min(1, f + 0.08));
  }
  return chaikin({ pts: out, closed: true }, 2).pts;
}

export function inPolygon(p: number[], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
    const xi = p[i], yi = p[i + 1], xj = p[j], yj = p[j + 1];
    if ((yi! > y) !== (yj! > y) && x < ((xj! - xi!) * (y - yi!)) / (yj! - yi!) + xi!) inside = !inside;
  }
  return inside;
}

/** Distance from a point to a polygon's nearest edge. */
function edgeDistance(p: number[], x: number, y: number): number {
  let d = Infinity;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
    const ax = p[j], ay = p[j + 1], bx = p[i], by = p[i + 1], L = (bx! - ax!) * (bx! - ax!) + (by! - ay!) * (by! - ay!);
    const t = L ? Math.max(0, Math.min(1, ((x - ax!) * (bx! - ax!) + (y - ay!) * (by! - ay!)) / L)) : 0;
    d = Math.min(d, exact.hypot(x - ax! - t * (bx! - ax!), y - ay! - t * (by! - ay!)));
  }
  return d;
}

/**
 * The point a corridor starts from, and the badge sits on: the room's `anchor`, else its centre, or for a poly room the
 * half-cell point deepest inside it (an L-shaped room's centre can sit on its wall or outside it).
 */
function roomAnchor(r: Room, outline: number[]): [number, number] {
  if (r.anchor) return [r.anchor[0], r.anchor[1]];
  const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
  if (r.shape !== 'poly') return [cx, cy];
  let best: [number, number] = [cx, cy], score = -Infinity;
  for (let j = r.y + 0.5; j < r.y + r.h; j += 0.5) for (let i = r.x + 0.5; i < r.x + r.w; i += 0.5) {
    if (!inPolygon(outline, i, j)) continue;
    const s = Math.min(edgeDistance(outline, i, j), 1.5) - 0.01 * exact.hypot(i - cx, j - cy);
    if (s > score) { score = s; best = [i, j]; }
  }
  return best;
}


/** The core of a room a straight corridor can be sure to reach (round and cave rooms are narrower at the edges). */
function core(g: RoomGeom): [number, number, number, number] {
  const r = g.room, s = r.shape === 'rect' || r.shape === 'poly' ? 0 : 0.2;
  return [r.x + r.w * s, r.y + r.h * s, r.x + r.w * (1 - s), r.y + r.h * (1 - s)];
}

function route(a: RoomGeom | [number, number], b: RoomGeom | [number, number], width: number, how: string, rooms: RoomGeom[]): number[] {
  const pa: [number, number] = Array.isArray(a) ? a : [a.cx, a.cy], pb: [number, number] = Array.isArray(b) ? b : [b.cx, b.cy];
  if (how === 'straight') return [...pa, ...pb];
  if (how === 'auto' && !Array.isArray(a) && !Array.isArray(b)) {
    // rooms that line up get one straight corridor through the shared span
    const [ax0, ay0, ax1, ay1] = core(a), [bx0, by0, bx1, by1] = core(b);
    // (for a poly room, only where the run starts inside it: its box is not its floor)
    const holds = (g: RoomGeom, x: number, y: number) => inPolygon(g.outline, x, y);
    const lo = Math.max(ax0, bx0), hi = Math.min(ax1, bx1);
    if (hi - lo >= width + 1) { const x = Math.min(hi - width / 2, Math.max(lo + width / 2, snap((lo + hi) / 2, width))); if (holds(a, x, pa[1]) && holds(b, x, pb[1])) return [x, pa[1], x, pb[1]]; }
    const lo2 = Math.max(ay0, by0), hi2 = Math.min(ay1, by1);
    if (hi2 - lo2 >= width + 1) { const y = Math.min(hi2 - width / 2, Math.max(lo2 + width / 2, snap((lo2 + hi2) / 2, width))); if (holds(a, pa[0], y) && holds(b, pb[0], y)) return [pa[0], y, pb[0], y]; }
  }
  const ax = Array.isArray(a) ? pa[0] : snap(pa[0], width), ay = Array.isArray(a) ? pa[1] : snap(pa[1], width);
  const bx = Array.isArray(b) ? pb[0] : snap(pb[0], width), by = Array.isArray(b) ? pb[1] : snap(pb[1], width);
  const hv = [ax, ay, bx, ay, bx, by], vh = [ax, ay, ax, by, bx, by];
  if (how === 'hv') return hv;
  if (how === 'vh') return vh;
  // auto: the elbow whose bend is not inside some other room (or across then down)
  const blocked = (x: number, y: number) => rooms.some(g => g !== a && g !== b && inPolygon(g.outline, x, y));
  return blocked(bx, ay) && !blocked(ax, by) ? vh : hv;
}

/**
 * The way out of a room's wall at a point on it, in degrees: square to the wall there (a round room's own curve, else the
 * nearest edge of the outline), facing out. A door is set along the wall, so a path that meets the wall at a slant still
 * gets a flush door.
 */
export function wallNormal(g: RoomGeom, x: number, y: number): number {
  const r = g.room;
  let nx: number, ny: number;
  if (r.shape === 'circle') { const a = r.w / 2, b = r.h / 2; nx = (x - (r.x + a)) / (a * a); ny = (y - (r.y + b)) / (b * b); }
  else {
    const p = g.outline;
    let best = Infinity;
    nx = 1; ny = 0;
    for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
      const d = segmentDistance(x, y, [p[j]!, p[j + 1]!], [p[i]!, p[i + 1]!]);
      if (d < best - 1e-9) { best = d; nx = p[i + 1]! - p[j + 1]!; ny = -(p[i]! - p[j]!); }
    }
    const L = exact.hypot(nx, ny) || 1;
    nx /= L; ny /= L;
    if (inPolygon(p, x + nx * 0.01, y + ny * 0.01)) { nx = -nx; ny = -ny; }
  }
  const a = (exact.atan2(ny, nx) * 180) / Math.PI;
  return Math.abs(a) < 1e-9 ? 0 : a;
}

/** Where a path leaves a room it starts in: the point, the way out square to the wall there, and how far it ran inside. */
function exitPoint(g: RoomGeom, pts: number[]): EndGeom | null {
  const outline = g.outline;
  let along = 0;
  for (let i = 0; i + 3 < pts.length; i += 2) {
    const x0 = pts[i], y0 = pts[i + 1], x1 = pts[i + 2], y1 = pts[i + 3];
    if (inPolygon(outline, x1!, y1!)) { along += exact.hypot(x1! - x0!, y1! - y0!); continue; }
    let lo = 0, hi = 1;
    if (!inPolygon(outline, x0!, y0!)) return null;
    for (let k = 0; k < 30; k++) { const t = (lo + hi) / 2; if (inPolygon(outline, x0! + (x1! - x0!) * t, y0! + (y1! - y0!) * t)) lo = t; else hi = t; }
    const x = x0! + (x1! - x0!) * lo, y = y0! + (y1! - y0!) * lo;
    // a wall the path runs square into keeps its exact heading (no rounding drift on straight walls)
    const travel = (exact.atan2(y1! - y0!, x1! - x0!) * 180) / Math.PI, normal = wallNormal(g, x, y);
    return { x, y, angle: Math.abs(((travel - normal + 540) % 360) - 180) < 1e-6 ? travel : normal, along: along + exact.hypot(x1! - x0!, y1! - y0!) * lo };
  }
  return null;
}

/** The point on a room's outline nearest (x, y), where a `port` end starts. */
export function onOutline(outline: number[], x: number, y: number): P {
  let best: P = [outline[0]!, outline[1]!], d = Infinity;
  for (let i = 0, j = outline.length - 2; i < outline.length; j = i, i += 2) {
    const ax = outline[j], ay = outline[j + 1], bx = outline[i], by = outline[i + 1], L = (bx! - ax!) * (bx! - ax!) + (by! - ay!) * (by! - ay!);
    const t = L ? Math.max(0, Math.min(1, ((x - ax!) * (bx! - ax!) + (y - ay!) * (by! - ay!)) / L)) : 0, px = ax! + t * (bx! - ax!), py = ay! + t * (by! - ay!), e = exact.hypot(px - x, py - y);
    if (e < d) { d = e; best = [px, py]; }
  }
  return best;
}

const reversed = (p: number[]) => { const out: number[] = []; for (let i = p.length - 2; i >= 0; i -= 2) out.push(p[i]!, p[i + 1]!); return out; };

/** Where a path that ends at a point leaves it: the point, and the direction away along the path. */
const pointEnd = (path: number[]): EndGeom => ({ x: path[0]!, y: path[1]!, angle: (exact.atan2(path[1]! - path[3]!, path[0]! - path[2]!) * 180) / Math.PI, along: 0 });

/** One corridor's geometry: its centre line from end to end, and where it leaves each room. */
function corridorGeom(c: Corridor, index: number, rooms: RoomGeom[], byId: Map<string, RoomGeom>, lineOf: Map<string, number[]>, spec: DungeonSpec, startA?: P, startB?: P): CorridorGeom {
  const width = corridorWidth(c, spec), how = c.route ?? 'auto';
  const simple = (e: Corridor['from']) => 'at' in e || ('room' in e && e.side === undefined && e.port === undefined);
  let pts: number[];
  if (simple(c.from) && simple(c.to)) {
    // rooms by their centres and points: the plain routes, as they always were
    const end = (e: Corridor['from']): RoomGeom | [number, number] => ('room' in e ? byId.get(e.room)! : (e as { at: [number, number] }).at);
    // a maze corridor starts where the router put it inside each room (behind its door), not at the anchor
    const a = end(c.from), b = end(c.to), pa: P = startA ?? (Array.isArray(a) ? a : [a.cx, a.cy]), pb: P = startB ?? (Array.isArray(b) ? b : [b.cx, b.cy]);
    // a run with bends meets a room square on: from the room's centre line level with its first bend, not on a slant from the anchor
    const A = !startA && !Array.isArray(a) && c.via?.length ? squareStart(a, [c.via[0]!, c.via[1]!], width) : pa;
    const B = !startB && !Array.isArray(b) && c.via?.length ? squareStart(b, [c.via[c.via.length - 2]!, c.via[c.via.length - 1]!], width) : pb;
    pts = c.via?.length ? [...A, ...c.via, ...B]
      : how === 'around' ? around(pa, pb, a, b, width, rooms, spec) ?? route(a, b, width, 'auto', rooms)
      : route(a, b, width, how, rooms);
  } else {
    const port = (e: Corridor['from'], other: P): Port => {
      if ('room' in e && e.port) {
        // a point on the wall: the corridor starts there, heading out square to the wall
        const g = byId.get(e.room)!, p = onOutline(g.outline, e.port[0], e.port[1]), a = (wallNormal(g, p[0], p[1]) * Math.PI) / 180;
        return { p, dir: [Math.round(exact.cos(a) * 1e9) / 1e9, Math.round(exact.sin(a) * 1e9) / 1e9], room: g };
      }
      if ('room' in e) { const g = byId.get(e.room)!; return e.side ? sidePort(g, e.side, e.offset, width) : { p: [g.cx, g.cy], room: g }; }
      if ('at' in e) return { p: e.at };
      return junctionPort(lineOf.get(e.corridor) ?? [0, 0, 0, 0], e.near ?? other);
    };
    // a junction end looks toward the other end: lay the other end out first
    const guess = (e: Corridor['from']): P => ('room' in e ? [byId.get(e.room)!.cx, byId.get(e.room)!.cy] : 'at' in e ? e.at : e.near ?? [spec.cols / 2, spec.rows / 2]);
    const b0 = 'corridor' in c.to ? null : port(c.to, guess(c.from)), a = port(c.from, b0 ? b0.stub ?? b0.p : guess(c.to)), b = b0 ?? port(c.to, a.stub ?? a.p);
    const A = a.stub ?? a.p, B = b.stub ?? b.p;
    const mid = c.via?.length ? [...A, ...c.via, ...B]
      : how === 'straight' ? [...A, ...B]
      : how === 'around' ? around(A, B, a.room ?? A, b.room ?? B, width, rooms, spec) ?? portRoute(a, b, width)
      : how === 'hv' ? [...A, B[0], A[1], ...B] : how === 'vh' ? [...A, A[0], B[1], ...B]
      : portRoute(a, b, width);
    pts = tidy([...a.p, ...mid, ...b.p]);
    // a `via` that repeats a port (rounded a hair off the wall) would leave a run too short to point anywhere at that end, and the
    // corridor's square end would face back out of the room, short of a curved wall: the point is dropped, the port kept
    const NEAR = 0.05;
    if ('room' in c.from && c.from.port && pts.length > 4 && exact.hypot(pts[2]! - pts[0]!, pts[3]! - pts[1]!) < NEAR) pts.splice(2, 2);
    const e = pts.length;
    if ('room' in c.to && c.to.port && e > 4 && exact.hypot(pts[e - 4]! - pts[e - 2]!, pts[e - 3]! - pts[e - 1]!) < NEAR) pts.splice(e - 4, 2);
  }
  if (c.curve === 'smooth') pts = smoothLine(pts);
  const ends = ([[c.from, pts], [c.to, reversed(pts)]] as const).map(([e, path]) => {
    if (!('room' in e)) return pointEnd(path);
    const g = byId.get(e.room)!;
    // a port end starts on the wall: its door is there, set along the wall
    return e.port ? { x: path[0], y: path[1], angle: wallNormal(g, path[0]!, path[1]!), along: 0 } : exitPoint(g, path);
  }) as [EndGeom | null, EndGeom | null];
  return { index, pts, width, ends };
}

/**
 * Where a corridor whose first bend is `next` starts inside room `g`, so it leaves the room square to an axis: level with the
 * bend on the room's centre line (across, or down, whichever the bend lies further along), where the corridor's whole width
 * still lies on the floor there. The anchor where the room sets one, where the bend is already square to it, or where neither
 * line fits.
 */
function squareStart(g: RoomGeom, next: P, width: number): P {
  const dx = next[0] - g.cx, dy = next[1] - g.cy, at: P = [g.cx, g.cy];
  if (g.room.anchor || Math.abs(dx) < 1e-9 || Math.abs(dy) < 1e-9 || inPolygon(g.outline, next[0], next[1])) return at;
  const h = (width / 2) * 0.98, inside = (x: number, y: number) => inPolygon(g.outline, x, y);
  const across: P | null = inside(g.cx, next[1] - h) && inside(g.cx, next[1] + h) && inside(g.cx, next[1]) ? [g.cx, next[1]] : null;
  const down: P | null = inside(next[0] - h, g.cy) && inside(next[0] + h, g.cy) && inside(next[0], g.cy) ? [next[0], g.cy] : null;
  return (Math.abs(dx) >= Math.abs(dy) ? across ?? down : down ?? across) ?? at;
}

/**
 * Offsets for corridor ends that leave a room by a named side and give none: where several leave one wall, they are spread
 * along it in the order of where each one goes, rather than all at its middle, where their floors and doors would meet.
 * Keyed `index:0` (from) and `index:1` (to).
 */
function spreadEnds(spec: DungeonSpec, byId: Map<string, RoomGeom>): Map<string, number> {
  const groups = new Map<string, { key: string; toward: number; width: number }[]>();
  spec.corridors.forEach((c, index) => ([c.from, c.to] as const).forEach((e, end) => {
    if (!('room' in e) || !e.side || e.offset !== undefined || e.port || !byId.has(e.room)) return;
    const o = end ? c.from : c.to, across = e.side === 'n' || e.side === 's';
    const there: P = c.via?.length ? (end ? [c.via[c.via.length - 2]!, c.via[c.via.length - 1]!] : [c.via[0]!, c.via[1]!])
      : 'room' in o && byId.has(o.room) ? [byId.get(o.room)!.cx, byId.get(o.room)!.cy] : 'at' in o ? o.at : [byId.get(e.room)!.cx, byId.get(e.room)!.cy];
    const k = `${e.room}|${e.side}`, list = groups.get(k) ?? [];
    list.push({ key: `${index}:${end}`, toward: across ? there[0] : there[1], width: corridorWidth(c, spec) });
    groups.set(k, list);
  }));
  const out = new Map<string, number>();
  for (const [k, list] of groups) {
    if (list.length < 2) continue;
    const [id, side] = k.split('|'), r = byId.get(id!)!.room, L = side === 'n' || side === 's' ? r.w : r.h, w = Math.max(...list.map(e => e.width));
    if (list.length * w + (list.length - 1) > L) continue;
    list.sort((a, b) => a.toward - b.toward);
    list.forEach((e, i) => out.set(e.key, Math.min(L - w / 2, Math.max(w / 2, Math.round(((L * (i + 1)) / (list.length + 1)) * 2) / 2))));
  }
  return out;
}

/** An `around` route between two ends (rooms or points), clear of every other room; null when there is none. */
function around(A: P, B: P, a: RoomGeom | P, b: RoomGeom | P, width: number, rooms: RoomGeom[], spec: DungeonSpec): number[] | null {
  const avoid = rooms.filter(g => g !== a && g !== b && g.room.fill !== 'cellar' && g.room.fill !== 'yard' && !inPolygon(g.outline, A[0], A[1]) && !inPolygon(g.outline, B[0], B[1]));
  return routeAround(A, B, width, avoid, spec.cols, spec.rows);
}

export function layoutDungeon(spec: DungeonSpec): DungeonLayout {
  let auto = 0;
  const rooms: RoomGeom[] = spec.rooms.map((room, index) => {
    const outline = roomOutline(room), [cx, cy] = roomAnchor(room, outline);
    // a key such as `15a` is shown as written and takes no place in the numbering of the rooms after it
    const number = room.number === false ? undefined : room.number ?? ++auto;
    if (typeof room.number === 'number') auto = Math.max(auto, room.number);
    return { room, index, outline, cx, cy, number };
  });
  const byId = new Map(rooms.map(g => [g.room.id, g]));
  const geoms: CorridorGeom[] = new Array(spec.corridors.length), lineOf = new Map<string, number[]>();
  const maze = (c: Corridor) => c.route === 'maze' && 'room' in c.from && 'room' in c.to;
  // corridors that join others are laid out after them (a file with a ring of joins does not validate); maze corridors last, round the rest
  const spread = spreadEnds(spec, byId);
  const spreadOf = (c: Corridor, index: number): Corridor => {
    const at = (e: Corridor['from'], end: number) => (spread.has(`${index}:${end}`) && 'room' in e ? { ...e, offset: spread.get(`${index}:${end}`)! } : e);
    return spread.has(`${index}:0`) || spread.has(`${index}:1`) ? { ...c, from: at(c.from, 0), to: at(c.to, 1) } : c;
  };
  for (const index of corridorOrder(spec.corridors) ?? spec.corridors.map((_, i) => i)) {
    const c = spreadOf(spec.corridors[index]!, index);
    if (maze(c)) continue;
    geoms[index] = corridorGeom(c, index, rooms, byId, lineOf, spec);
    if (c.id) lineOf.set(c.id, geoms[index].pts);
  }
  if (spec.corridors.some(maze)) {
    const done = new Map(geoms.flatMap((g, i) => (g ? [[i, g] as const] : []))), routed = routeMazes(spec, rooms, done);
    for (const [index, pts] of routed) {
      const c = spec.corridors[index];
      geoms[index] = pts ? corridorGeom({ ...c, route: 'straight', via: pts.slice(2, -2), from: { room: (c!.from as { room: string }).room }, to: { room: (c!.to as { room: string }).room } }, index, rooms, byId, lineOf, spec, [pts[0]!, pts[1]!], [pts[pts.length - 2]!, pts[pts.length - 1]!])
        : { ...corridorGeom({ ...c!, route: 'auto' }, index, rooms, byId, lineOf, spec), unrouted: true };
      if (c!.id) lineOf.set(c!.id, geoms[index].pts);
    }
  }
  // natural passages take their rough outlines once every line is laid out: a wall wanders only as far as leaves a wall between it and the floor beside it
  const natural = (i: number) => spec.corridors[i]!.style === 'natural', wallBetween = 0.14 * (spec.style.partition ?? spec.style.wall);
  geoms.forEach((g, i) => {
    if (!natural(i)) return;
    const c = spec.corridors[i], outline = naturalOutline(g.pts, g.width, c!.seed ?? idSeed(c!.id ?? `corridor-${i}`), corridorWallsOn(spec) ? wanderRoom(rooms, geoms, natural, i, wallBetween) : undefined);
    if (outline.length) g.outline = outline;
  });
  const corridors = geoms, doors: DoorGeom[] = [];
  corridors.forEach((g, index) => g.ends.forEach((p, i) => {
    const kind = spec.corridors[index]!.doors?.[i], end = i ? spec.corridors[index]!.to : spec.corridors[index]!.from;
    if (!p || !kind) return;
    const room = 'room' in end ? byId.get(end.room) : undefined, flush = room ? flushEnds(room.outline, p, g.width) : undefined;
    const span = room && !g.outline ? openingSpan(room.outline, g.pts, i, p, g.width) : undefined;
    doors.push({ kind, x: p.x, y: p.y, angle: p.angle, width: g.width, corridor: index, ...(flush?.some(Boolean) ? { flush } : {}), ...(span ? { span } : {}) });
  }));
  // doors that stand in a run: a distance along the centre line, or the point on it nearest a given one
  corridors.forEach((g, index) => (spec.corridors[index]!.midDoors ?? []).forEach(d => {
    const along = typeof d.at === 'number' ? d.at : nearestOnLine(g.pts, d.at[0], d.at[1]).along, p = pointAlong(g.pts, along);
    doors.push({ kind: d.kind, x: p.x, y: p.y, angle: p.angle, width: g.width, corridor: index, inner: true, mid: true });
  }));
  const { connections, partitions, partitionStyle } = layoutConnections(spec, rooms, byId);
  for (const c of connections) if (c.kind !== 'open' && c.wall) doors.push({ kind: c.kind, x: c.x, y: c.y, angle: c.angle, width: c.width, corridor: -1, connection: c.index, inner: true });
  const l = { rooms, corridors, doors, connections, partitions, partitionStyle };
  if (corridorWallsOn(spec)) for (const b of corridorBoundaries(l)) { partitions.push([b.seg[0][0], b.seg[0][1], b.seg[1][0], b.seg[1][1]]); partitionStyle.push(null); }
  return l;
}

/**
 * Which ends of a door `width` wide at `p` sit on a wall of `outline` that runs along the way through (the door's angle): a
 * corridor leaving a room at its corner, flush with a wall, carries that wall straight on, and nothing would part the floors.
 */
export function flushEnds(outline: number[], p: EndGeom, width: number): [boolean, boolean] {
  const a = (p.angle * Math.PI) / 180, nx = exact.cos(a), ny = exact.sin(a), ex = -ny * width / 2, ey = nx * width / 2, n = outline.length / 2, e = 1e-6;
  const on = (x: number, y: number) => {
    for (let i = 0; i < n; i++) {
      const x0 = outline[2 * i], y0 = outline[2 * i + 1], x1 = outline[(2 * i + 2) % outline.length], y1 = outline[(2 * i + 3) % outline.length];
      const L = exact.hypot(x1! - x0!, y1! - y0!);
      if (L < e || Math.abs(((x1! - x0!) * ny - (y1! - y0!) * nx) / L) > 1e-3) continue; // not along the way through
      if (segmentDistance(x, y, [x0!, y0!], [x1!, y1!]) < 1e-3) return true;
    }
    return false;
  };
  return [on(p.x - ex, p.y - ey), on(p.x + ex, p.y + ey)];
}

/**
 * The stretch of a room's outline that a built corridor's floor covers at its end `end` (0 its first point, 1 its last): the
 * opening the render leaves in the wall, from one wall end to the other. Only when the corridor meets the wall at a slant (more
 * than about 3° off the wall's normal at `p`), where that stretch is not the door's own width; undefined otherwise.
 */
export function openingSpan(outline: number[], pts: number[], end: number, p: EndGeom, width: number): [P, P] | undefined {
  // the corridor's way out of the room: from its end point to the next point that is not the same
  const n = pts.length / 2, at = (i: number): P => (end ? [pts[2 * (n - 1 - i)]!, pts[2 * (n - 1 - i) + 1]!] : [pts[2 * i]!, pts[2 * i + 1]!]);
  const [x0, y0] = at(0);
  let next: P | undefined;
  for (let i = 1; i < n && !next; i++) { const q = at(i); if (exact.hypot(q[0] - x0, q[1] - y0) > 1e-3) next = q; }
  if (!next) return undefined;
  const L = exact.hypot(next[0] - x0, next[1] - y0), a = (p.angle * Math.PI) / 180;
  if (((next[0] - x0) * exact.cos(a) + (next[1] - y0) * exact.sin(a)) / L > exact.cos((3 * Math.PI) / 180)) return undefined;
  // the outline by arc length, walked both ways from the point nearest the port until it leaves the corridor's floor
  const m = outline.length / 2, seg: { ax: number; ay: number; dx: number; dy: number; s: number; len: number }[] = [];
  let total = 0, start = 0, bestD = Infinity;
  for (let i = 0; i < m; i++) {
    const ax = outline[2 * i], ay = outline[2 * i + 1], dx = outline[(2 * i + 2) % outline.length]! - ax!, dy = outline[(2 * i + 3) % outline.length]! - ay!, len = exact.hypot(dx, dy);
    if (len < 1e-12) continue;
    const t = Math.max(0, Math.min(1, ((p.x - ax!) * dx + (p.y - ay!) * dy) / (len * len))), d = exact.hypot(ax! + t * dx - p.x, ay! + t * dy - p.y);
    if (d < bestD) { bestD = d; start = total + t * len; }
    seg.push({ ax: ax!, ay: ay!, dx, dy, s: total, len }); total += len;
  }
  if (!seg.length || bestD > 1e-3) return undefined;
  const point = (s: number): P => {
    s = ((s % total) + total) % total;
    const g = seg.find(g => s <= g.s + g.len) ?? seg[seg.length - 1], t = (s - g!.s) / g!.len;
    return [g!.ax + t * g!.dx, g!.ay + t * g!.dy];
  };
  const run = [x0, y0, next[0], next[1]], covered = (s: number) => { const [x, y] = point(s); return inBand(run, width, x, y); };
  const reach = Math.min(total / 2, 3 * width), step = 0.02;
  const edge = (dir: number): P | undefined => {
    let s = 0;
    while (s < reach && covered(start + dir * (s + step))) s += step;
    if (s >= reach) return undefined;
    let lo = s, hi = s + step;
    for (let i = 0; i < 20; i++) { const mid = (lo + hi) / 2; if (covered(start + dir * mid)) lo = mid; else hi = mid; }
    return point(start + dir * lo);
  };
  const A = edge(-1), B = edge(1);
  return A && B ? [A, B] : undefined;
}

/** Whether two rooms' boxes touch or overlap (a cheap test before looking for a shared wall). */
const near = (a: Room, b: Room, e = 1e-6) => a.x <= b.x + b.w + e && b.x <= a.x + a.w + e && a.y <= b.y + b.h + e && b.y <= a.y + a.h + e;

/** The connections' doors and openings, and the shared walls between touching floor rooms with those openings cut out. */
function layoutConnections(spec: DungeonSpec, rooms: RoomGeom[], byId: Map<string, RoomGeom>): { connections: ConnectionGeom[]; partitions: number[][]; partitionStyle: (PartitionStyle | null)[] } {
  const connections: ConnectionGeom[] = (spec.connections ?? []).map((c, index) => {
    const A = byId.get(c.a)!, B = byId.get(c.b)!, width = c.width ?? 1, kind = c.kind ?? 'door';
    const segs = sharedEdges(A.outline, B.outline);
    if (!segs.length) {
      const [x, y] = c.at ?? [(A.cx + B.cx) / 2, (A.cy + B.cy) / 2];
      return { index, a: c.a, b: c.b, kind, x, y, angle: (exact.atan2(B.cy - A.cy, B.cx - A.cx) * 180) / Math.PI, width, wall: null };
    }
    // the stretch of shared wall nearest `at`, else the longest; the opening centred there and kept inside the stretch
    const len = (g: [P, P]) => exact.hypot(g[1][0] - g[0][0], g[1][1] - g[0][1]);
    const proj = (g: [P, P], p: P) => { const L = len(g) || 1, t = ((p[0] - g[0][0]) * (g[1][0] - g[0][0]) + (p[1] - g[0][1]) * (g[1][1] - g[0][1])) / (L * L); return t * L; };
    const dist = (g: [P, P], p: P) => { const t = Math.max(0, Math.min(len(g), proj(g, p))) / (len(g) || 1); return exact.hypot(g[0][0] + (g[1][0] - g[0][0]) * t - p[0], g[0][1] + (g[1][1] - g[0][1]) * t - p[1]); };
    const seg = c.at ? segs.reduce((m, g) => (dist(g, c.at!) < dist(m, c.at!) ? g : m)) : segs.reduce((m, g) => (len(g) > len(m) ? g : m));
    const L = len(seg), ux = (seg[1][0] - seg[0][0]) / L, uy = (seg[1][1] - seg[0][1]) / L;
    let along = c.at ? proj(seg, c.at) : L / 2;
    if (!c.at) {
      // on the grid: the middle of a cell for an odd width, a grid line for an even one
      const v = seg[0][0] * Math.abs(ux) + seg[0][1] * Math.abs(uy), sign = Math.abs(ux) > Math.abs(uy) ? Math.sign(ux) : Math.sign(uy);
      if (Math.abs(ux) < 1e-9 || Math.abs(uy) < 1e-9) along = (snap(v + sign * along, width) - v) * sign;
    }
    along = L >= width ? Math.max(width / 2, Math.min(L - width / 2, along)) : L / 2;
    const x = seg[0][0] + ux * along, y = seg[0][1] + uy * along;
    let nx = -uy, ny = ux;
    if ((B.cx - x) * nx + (B.cy - y) * ny < 0) { nx = -nx; ny = -ny; }
    return { index, a: c.a, b: c.b, kind, x, y, angle: (exact.atan2(ny, nx) * 180) / Math.PI, width, wall: seg };
  });
  // shared walls between floor rooms, less the openings in them
  const partitions: number[][] = [], partitionStyle: (PartitionStyle | null)[] = [], floors = sharedWallsOn(spec) ? rooms.filter(g => isFloor(g.room)) : [];
  for (let i = 0; i < floors.length; i++) for (let j = i + 1; j < floors.length; j++) {
    const A = floors[i], B = floors[j];
    if (!near(A!.room, B!.room)) continue;
    const pair = (c: { a: string; b: string }) => (c.a === A!.room.id && c.b === B!.room.id) || (c.a === B!.room.id && c.b === A!.room.id);
    const gaps = connections.filter(c => c.wall && pair(c));
    // how this pair's wall is drawn: a connection's own say, else the thinner of the two rooms' `partition`; `none` draws no wall
    const own = (spec.connections ?? []).find(c => pair(c) && (c.weight !== undefined || c.line !== undefined));
    const kept = [A!.room.partition, B!.room.partition].filter((v): v is number => v !== undefined);
    const weight = own?.weight ?? (kept.length ? Math.min(...kept) : undefined), line = own?.line ?? 'solid';
    if (line === 'none') continue;
    const style: PartitionStyle | null = weight !== undefined || line === 'dashed' ? { ...(weight !== undefined && { weight }), ...(line === 'dashed' && { dashed: true }) } : null;
    for (const seg of sharedEdges(A!.outline, B!.outline)) {
      const L = exact.hypot(seg[1][0] - seg[0][0], seg[1][1] - seg[0][1]), ux = (seg[1][0] - seg[0][0]) / L, uy = (seg[1][1] - seg[0][1]) / L;
      // the openings on this stretch, as [from, to] along it
      const cuts = gaps.map(c => { const t = (c.x - seg[0][0]) * ux + (c.y - seg[0][1]) * uy, off = Math.abs((c.x - seg[0][0]) * uy - (c.y - seg[0][1]) * ux); return off < 1e-6 ? [t - c.width / 2, t + c.width / 2] : null; })
        .filter((v): v is number[] => !!v).sort((p, q) => p[0]! - q[0]!);
      let from = 0;
      for (const [c0, c1] of [...cuts, [L, L]]) {
        if (c0! > from + 1e-6) { partitions.push([seg[0][0] + ux * from, seg[0][1] + uy * from, seg[0][0] + ux * Math.min(c0!, L), seg[0][1] + uy * Math.min(c0!, L)]); partitionStyle.push(style); }
        from = Math.max(from, c1!);
      }
    }
  }
  return { connections, partitions, partitionStyle };
}

/** The bounding box of everything drawn (rooms, corridor points, overlay), in cells. */
export function contentBox(spec: DungeonSpec, l = layoutDungeon(spec)): [number, number, number, number] | null {
  const xs: number[] = [], ys: number[] = [];
  const add = (p: number[], pad = 0) => { for (let i = 0; i < p.length; i += 2) { xs.push(p[i]! - pad, p[i]! + pad); ys.push(p[i + 1]! - pad, p[i + 1]! + pad); } };
  for (const g of l.rooms) add(g.outline);
  for (const c of l.corridors) add(c.outline ?? c.pts, c.outline ? 0 : c.width / 2);
  for (const o of [...spec.overlay.labels, ...spec.overlay.symbols]) add([o.x, o.y], 0.5);
  for (const w of layoutWalls(spec, l)) { add(w.ring, w.thickness / 2); for (const t of w.towers) add([t.x, t.y], t.size / 2); }
  for (const h of layoutHulls(spec, l)) add(h.ring, h.thickness / 2);
  for (const g of spec.rings ?? []) { if (g.shape === 'circle') add([g.at![0] - g.r!, g.at![1] - g.r!, g.at![0] + g.r!, g.at![1] + g.r!], 0); else add(g.points!, 0); }
  if (!xs.length) return null;
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

/** Move everything so the content sits `margin` cells from the edges, and size the map to fit (whole cells). */
export function fitDungeon(spec: DungeonSpec, margin = 2): DungeonSpec {
  const box = contentBox(spec);
  if (!box) return spec;
  const dx = Math.round(margin - box[0]), dy = Math.round(margin - box[1]);
  const mv = (p: number[]) => p.map((v, i) => v + (i % 2 ? dy : dx));
  const out = structuredClone(spec);
  const mvAt = ([x, y]: [number, number]): [number, number] => [x + dx, y + dy];
  for (const r of out.rooms) {
    r.x += dx; r.y += dy;
    if (r.points) r.points = mv(r.points);
    if (r.anchor) r.anchor = mvAt(r.anchor);
    for (const x of r.exits ?? []) if (x.at) x.at = mvAt(x.at);
  }
  for (const c of out.corridors) {
    for (const e of [c.from, c.to]) { if ('at' in e) e.at = [e.at[0] + dx, e.at[1] + dy]; if ('corridor' in e && e.near) e.near = mvAt(e.near); if ('room' in e && e.port) e.port = mvAt(e.port); }
    for (const d of c.midDoors ?? []) if (Array.isArray(d.at)) d.at = mvAt(d.at);
    if (c.via) c.via = mv(c.via);
  }
  for (const o of [...out.overlay.labels, ...out.overlay.symbols]) { o.x += dx; o.y += dy; }
  for (const c of out.connections ?? []) if (c.at) c.at = [c.at[0] + dx, c.at[1] + dy];
  for (const b of out.blocks ?? []) {
    b.x += dx; b.y += dy;
    if (b.points) b.points = mv(b.points);
    if (b.split.cuts) b.split.cuts = { ...(b.split.cuts.x && { x: b.split.cuts.x.map(v => v + dx) }), ...(b.split.cuts.y && { y: b.split.cuts.y.map(v => v + dy) }) };
  }
  // the walls and the underlay move with the rooms: a wall's own line and its gates, and the map unit at the corner
  for (const g of out.rings ?? []) { if (g.at) g.at = [g.at[0] + dx, g.at[1] + dy]; if (g.points) g.points = mv(g.points); }
  for (const g of out.grids ?? []) if (g.at) g.at = mvAt(g.at);
  for (const h of out.hulls ?? []) if (h.poly) h.poly = mv(h.poly);
  if (out.bounds) out.bounds = mv(out.bounds);
  for (const a of out.areas ?? []) a.points = mv(a.points);
  for (const w of out.walls ?? []) { if (w.poly) w.poly = mv(w.poly); for (const g of w.gates ?? []) g.at = [g.at[0] + dx, g.at[1] + dy]; }
  if (out.underlay) out.underlay.origin = [out.underlay.origin[0] - dx * out.underlay.scale, out.underlay.origin[1] - dy * out.underlay.scale];
  out.cols = Math.max(4, Math.ceil(box[2] + dx + margin));
  out.rows = Math.max(4, Math.ceil(box[3] + dy + margin));
  return out;
}

/** The points of a path from `from` to `to` along its length (the cut ends interpolated). */
function stretch(path: number[], from: number, to: number): number[] {
  const out: number[] = [];
  let at = 0;
  const point = (i: number, t: number) => [path[i]! + (path[i + 2]! - path[i]!) * t, path[i + 1]! + (path[i + 3]! - path[i + 1]!) * t];
  for (let i = 0; i + 3 < path.length; i += 2) {
    const len = exact.hypot(path[i + 2]! - path[i]!, path[i + 3]! - path[i + 1]!);
    if (len > 0 && at + len > from && at < to) {
      out.push(...point(i, Math.max(0, (from - at) / len)), ...point(i, Math.min(1, (to - at) / len)));
    }
    at += len;
  }
  return out;
}

/** A room by its id, else by its label (`F.3 Hall` → `F.3`, or the whole label). */
function findRoom(l: DungeonLayout, ref: string): RoomGeom {
  const hits = [(g: RoomGeom) => g.room.id === ref, (g: RoomGeom) => g.room.label === ref, (g: RoomGeom) => g.room.label?.split(/\s+/)[0] === ref]
    .map(test => l.rooms.filter(test)).find(h => h.length);
  if (!hits) throw new Error(`--room: no room ${ref} (ids: ${l.rooms.map(g => g.room.id).join(', ')}; labels: ${l.rooms.flatMap(g => g.room.label ? [g.room.label.split(/\s+/)[0]] : []).join(', ')})`);
  if (hits.length > 1) throw new Error(`--room: ${ref} names ${hits.length} rooms (${hits.map(g => g.room.id).join(', ')}); use an id`);
  return hits[0]!;
}

/**
 * The window (x, y, w, h in cells) round the rooms `ids` (ids or label codes): each room, its doors and the first `margin` cells of every
 * corridor that leaves it, and half a cell of wall round the lot.
 */
export function roomCrop(spec: DungeonSpec, ids: string[], margin = 2, l = layoutDungeon(spec)): [number, number, number, number] {
  if (!ids.length) throw new Error('--room: at least one room id');
  const xs: number[] = [], ys: number[] = [];
  const add = (p: number[], pad: number) => { for (let i = 0; i < p.length; i += 2) { xs.push(p[i]! - pad, p[i]! + pad); ys.push(p[i + 1]! - pad, p[i + 1]! + pad); } };
  for (const ref of ids) {
    const g = findRoom(l, ref), id = g.room.id;
    add(g.outline, 0.5);
    spec.corridors.forEach((sc, i) => {
      const c = l.corridors[i];
      ([sc.from, sc.to] as const).forEach((e, end) => {
        const x = c!.ends[end];
        if (!('room' in e) || e.room !== id || !x) return;
        add(stretch(end === 0 ? c!.pts : reversed(c!.pts), x.along, x.along + margin), c!.width / 2 + 0.5);
      });
    });
  }
  const x0 = Math.min(...xs), y0 = Math.min(...ys);
  return [x0, y0, Math.max(...xs) - x0, Math.max(...ys) - y0];
}
