// The dungeon builder's plan (docs/design/E12-levels-from-maps.md section 3.3): a dungeon's cells and a kit turned into
// placed pieces, doors and solid boxes. Pure, so physics, navigation and the view each read the same plan. Planned
// once per result and kit, and kept in an unsaved resource.

import { defineResource, sameAtan2, sameHypot, type Entity, type World } from '../../core/index.ts';
import { contentOf, Generated } from '../../content/index.ts';
import { hash2 } from './noise.ts';
import { KitKind, piecesOf, type KitData } from './kit.ts';
import { DungeonMap, type DungeonResult } from './dungeon.ts';

/** A piece placed in the dungeon's own frame: metres from its centre, its floor at y = 0, turned by `yaw` about y. */
export interface PlacedPiece { name: string; x: number; z: number; yaw: number }

/** An axis-aligned box in the dungeon's frame: centre and half sizes. */
export interface SolidBox { cx: number; cy: number; cz: number; hx: number; hy: number; hz: number }

/** A door in the dungeon's frame, on a cell edge, turned so its +z faces the room. */
export interface PlannedDoor {
  x: number; z: number; yaw: number; kind: string; cellX: number; cellY: number;
  /** True for a door in the kit's double doorway, drawn as its `door-double` piece. */
  double: boolean;
}

export interface DungeonPlan {
  pieces: PlacedPiece[];
  solids: SolidBox[];
  doors: PlannedDoor[];
  /** Doors that found no edge between two floors, with their place in cells. */
  dropped: { x: number; y: number; kind: string }[];
}

/** Door kinds that get a door entity; `arch` is an opening, `secret` a wall. */
const DOORED = new Set(['door', 'double', 'portcullis', 'locked']);

const SIDES = [[0, -1], [1, 0], [0, 1], [-1, 0]] as const;

/** Plans a dungeon's pieces from its cells and a kit. `seed` picks variant pieces. */
export function planDungeon(r: DungeonResult, kit: KitData, seed: number, options: { ceiling?: boolean } = {}): DungeonPlan {
  const { cols, rows, cells } = r;
  const c = kit.cell;
  const floorAt = (x: number, y: number): number => (x < 0 || y < 0 || x >= cols || y >= rows ? -1 : cells[y * cols + x]!);
  const cx = (x: number): number => (x + 0.5 - cols / 2) * c;
  const cz = (y: number): number => (y + 0.5 - rows / 2) * c;
  const pick = (kind: string, x: number, y: number, salt: number): string | undefined => {
    const names = piecesOf(kit, kind);
    if (names.length === 0) return undefined;
    return names[Math.floor(hash2(seed + salt, x, y) * names.length)];
  };
  const pieces: PlacedPiece[] = [];
  const solids: SolidBox[] = [];
  const doors: PlannedDoor[] = [];
  const dropped: DungeonPlan['dropped'] = [];

  // Doors first: each takes a cell edge between two floors. Edges are keyed `x,y,side` of their first cell.
  const doorEdges = new Map<string, { kind: string }>();
  const wallEdges = new Set<string>();
  for (const d of r.doors) {
    const found = snapDoor(r, d.x, d.y);
    if (found === undefined) {
      if (d.kind !== 'secret') dropped.push({ x: d.x, y: d.y, kind: d.kind });
      continue;
    }
    const key = `${found.x},${found.y},${found.side}`;
    if (d.kind === 'secret') wallEdges.add(key);
    else doorEdges.set(key, { kind: d.kind });
  }

  // Floors, ceilings and walls, cell by cell.
  const corners = new Set<string>();
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      if (floorAt(x, y) < 0) continue;
      const floor = pick('floor', x, y, 1);
      if (floor !== undefined) pieces.push({ name: floor, x: cx(x), z: cz(y), yaw: 0 });
      const ceiling = piecesOf(kit, 'ceiling')[0];
      if (ceiling !== undefined && options.ceiling === true) pieces.push({ name: ceiling, x: cx(x), z: cz(y), yaw: 0 });
      SIDES.forEach(([dx, dy], side) => {
        const nx = x + dx, ny = y + dy;
        const other = floorAt(nx, ny);
        const key = edgeKey(x, y, side);
        const secret = wallEdges.has(key);
        const door = doorEdges.get(key);
        if (other >= 0 && !secret && door === undefined) return;
        // An edge between two floors is visited from both cells: place it once, from the room's side.
        if (other >= 0 && !ownsEdge(r, x, y, nx, ny)) return;
        const ex = cx(x) + (dx * c) / 2, ez = cz(y) + (dy * c) / 2;
        const yaw = sameAtan2(-dx, -dy);
        const along: 'x' | 'z' = dx === 0 ? 'x' : 'z';
        const lineX = along === 'x' ? x : Math.max(x, nx);
        const lineY = along === 'x' ? Math.max(y, ny) : y;
        if (along === 'x') { corners.add(`${x},${lineY}`); corners.add(`${x + 1},${lineY}`); }
        else { corners.add(`${lineX},${y}`); corners.add(`${lineX},${y + 1}`); }
        if (door !== undefined) {
          // A double door takes the kit's double doorway when it has one, and its wider opening.
          const double = door.kind === 'double' && kit.doubleWidth > 0 && pick('doorway-double', x, y, 3) !== undefined;
          const opening = door.kind === 'arch' ? 'arch' : double ? 'doorway-double' : 'doorway';
          const name = pick(opening, x, y, 3) ?? pick('doorway', x, y, 3);
          if (name !== undefined) pieces.push({ name, x: ex, z: ez, yaw });
          if (DOORED.has(door.kind)) doors.push({ x: ex, z: ez, yaw, kind: door.kind, cellX: x, cellY: y, double });
          jambs(kit, ex, ez, along, solids, double ? kit.doubleWidth : kit.doorWidth);
          return;
        }
        const name = pick('wall', x, y, 2 + side);
        if (name !== undefined) pieces.push({ name, x: ex, z: ez, yaw });
      });
    }
  }

  // Posts at every corner that ends a wall or doorway edge.
  const post = piecesOf(kit, 'post')[0];
  const sortedCorners = [...corners].map((k) => k.split(',').map(Number) as [number, number])
    .sort((p, q) => p[1] - q[1] || p[0] - q[0]);
  for (const [gx, gy] of sortedCorners) {
    const px = (gx - cols / 2) * c, pz = (gy - rows / 2) * c;
    if (post !== undefined) pieces.push({ name: post, x: px, z: pz, yaw: 0 });
    solids.push({ cx: px, cy: kit.height / 2, cz: pz, hx: kit.wall / 2, hy: kit.height / 2, hz: kit.wall / 2 });
  }

  wallRuns(r, doorEdges, wallEdges, kit, cx, cz, solids);
  floorRuns(r, kit, cx, cz, solids);
  return { pieces, solids, doors, dropped };
}

function edgeKey(x: number, y: number, side: number): string {
  // The same edge seen from the other cell is the same key.
  const [dx, dy] = SIDES[side]!;
  const nx = x + dx, ny = y + dy;
  if (side === 0) return `${nx},${ny},2`;
  if (side === 3) return `${nx},${ny},1`;
  return `${x},${y},${side}`;
}

/** Of two floor cells either side of an edge, the room's (or the first by position when both or neither are rooms). */
function ownsEdge(r: DungeonResult, x: number, y: number, nx: number, ny: number): boolean {
  const room = (i: number): boolean => r.owners[i]?.startsWith('room:') === true;
  const a = room(r.cells[y * r.cols + x]!), b = room(r.cells[ny * r.cols + nx]!);
  if (a !== b) return a;
  return y < ny || (y === ny && x < nx);
}

/** The cell edge a door at (x, y) cells stands on: the nearest edge with floor of two owners either side. */
export function snapDoor(r: DungeonResult, x: number, y: number): { x: number; y: number; side: number } | undefined {
  let best: { x: number; y: number; side: number } | undefined;
  let bestD = 1.5;
  const at = (cx: number, cy: number): number =>
    (cx < 0 || cy < 0 || cx >= r.cols || cy >= r.rows ? -1 : r.cells[cy * r.cols + cx]!);
  const x0 = Math.floor(x) - 2, y0 = Math.floor(y) - 2;
  for (let cy = y0; cy <= y0 + 4; cy++) {
    for (let cx = x0; cx <= x0 + 4; cx++) {
      const a = at(cx, cy);
      if (a < 0) continue;
      for (const side of [1, 2]) {
        const [dx, dy] = SIDES[side]!;
        const b = at(cx + dx, cy + dy);
        if (b < 0 || b === a) continue;
        const mx = cx + 0.5 + dx / 2, my = cy + 0.5 + dy / 2;
        const d = sameHypot(mx - x, my - y);
        if (d < bestD - 1e-9) { bestD = d; best = { x: cx, y: cy, side }; }
      }
    }
  }
  return best;
}

/** The two jambs and the lintel round an opening `width` metres across. */
function jambs(kit: KitData, ex: number, ez: number, along: 'x' | 'z', out: SolidBox[], width: number): void {
  const jamb = Math.max(0.01, (kit.cell - width) / 2);
  const off = (kit.cell - jamb) / 2;
  const lintel = Math.max(0, kit.height - kit.doorHeight);
  for (const s of [-1, 1]) {
    out.push(along === 'x'
      ? { cx: ex + s * off, cy: kit.height / 2, cz: ez, hx: jamb / 2, hy: kit.height / 2, hz: kit.wall / 2 }
      : { cx: ex, cy: kit.height / 2, cz: ez + s * off, hx: kit.wall / 2, hy: kit.height / 2, hz: jamb / 2 });
  }
  if (lintel > 0) {
    const cy = kit.doorHeight + lintel / 2;
    out.push(along === 'x'
      ? { cx: ex, cy, cz: ez, hx: width / 2, hy: lintel / 2, hz: kit.wall / 2 }
      : { cx: ex, cy, cz: ez, hx: kit.wall / 2, hy: lintel / 2, hz: width / 2 });
  }
}

/** Wall edges merged into straight runs along each grid line, one box per run. */
function wallRuns(
  r: DungeonResult, doorEdges: ReadonlyMap<string, unknown>, wallEdges: ReadonlySet<string>, kit: KitData,
  cx: (x: number) => number, cz: (y: number) => number, out: SolidBox[],
): void {
  const { cols, rows, cells } = r;
  const floor = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < cols && y < rows && cells[y * cols + x]! >= 0;
  const solid = (x: number, y: number, nx: number, ny: number, key: string): boolean => {
    if (doorEdges.has(key)) return false;
    const a = floor(x, y), b = floor(nx, ny);
    return (a !== b) || (a && b && wallEdges.has(key));
  };
  const c = kit.cell, t = kit.wall, h = kit.height;
  // Horizontal lines: between rows y-1 and y, cells x.
  for (let y = 0; y <= rows; y++) {
    let start = -1;
    for (let x = 0; x <= cols; x++) {
      const on = x < cols && solid(x, y - 1, x, y, `${x},${y - 1},2`);
      if (on && start < 0) start = x;
      if (!on && start >= 0) {
        const x0 = cx(start) - c / 2, x1 = cx(x - 1) + c / 2, z = cz(y) - c / 2;
        out.push({ cx: (x0 + x1) / 2, cy: h / 2, cz: z, hx: (x1 - x0) / 2, hy: h / 2, hz: t / 2 });
        start = -1;
      }
    }
  }
  // Vertical lines: between columns x-1 and x, cells y.
  for (let x = 0; x <= cols; x++) {
    let start = -1;
    for (let y = 0; y <= rows; y++) {
      const on = y < rows && solid(x - 1, y, x, y, `${x - 1},${y},1`);
      if (on && start < 0) start = y;
      if (!on && start >= 0) {
        const z0 = cz(start) - c / 2, z1 = cz(y - 1) + c / 2, xx = cx(x) - c / 2;
        out.push({ cx: xx, cy: h / 2, cz: (z0 + z1) / 2, hx: t / 2, hy: h / 2, hz: (z1 - z0) / 2 });
        start = -1;
      }
    }
  }
}

/** Floor cells merged into runs along each row, one slab per run, its top at y = 0. */
function floorRuns(r: DungeonResult, kit: KitData, cx: (x: number) => number, cz: (y: number) => number, out: SolidBox[]): void {
  const c = kit.cell, f = Math.max(0.05, kit.floor);
  for (let y = 0; y < r.rows; y++) {
    let start = -1;
    for (let x = 0; x <= r.cols; x++) {
      const on = x < r.cols && r.cells[y * r.cols + x]! >= 0;
      if (on && start < 0) start = x;
      if (!on && start >= 0) {
        const x0 = cx(start) - c / 2, x1 = cx(x - 1) + c / 2;
        out.push({ cx: (x0 + x1) / 2, cy: -f / 2, cz: cz(y), hx: (x1 - x0) / 2, hy: f / 2, hz: c / 2 });
        start = -1;
      }
    }
  }
}

/** Plans by result key and kit, for the level now loaded. Not saved: planned again from the store after a restore. */
export const DungeonPlans = defineResource('DungeonPlans', () => new Map<string, DungeonPlan>());

/** The plan of a dungeon entity with a kit, or undefined when it has no kit or its result is not in the store. */
export function dungeonPlan(world: World, e: Entity): DungeonPlan | undefined {
  const map = world.get(e, DungeonMap);
  if (map === undefined || map.kit === '') return undefined;
  const { content } = contentOf(world);
  if (!content.has(KitKind, map.kit)) return undefined;
  const result = world.resource(Generated).get(map.key) as DungeonResult | undefined;
  if (result === undefined) return undefined;
  const plans = world.resource(DungeonPlans);
  const key = `${map.key}#${map.kit}#${map.seed}#${map.ceiling}`;
  let plan = plans.get(key);
  if (plan === undefined) {
    plan = planDungeon(result, content.get(KitKind, map.kit), map.seed, { ceiling: map.ceiling });
    plans.set(key, plan);
  }
  return plan;
}
