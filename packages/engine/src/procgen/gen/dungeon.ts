// The dungeon generator (E7 design note 2.1): rooms, corridors and doors from `maps/dungeon`, as a grid of cells, made
// from a seed or read from an artgen dungeon file. Its entity carries the key; anchors stand at the rooms, doors and
// exits. With a kit (E12 design note 3) the level is built from kit pieces: the plan in plan.ts gives physics and
// navigation their boxes and the view its pieces, and each door becomes an entity named `door-<n>`.

import { Quaternion, Vector3 } from 'three';
import {
  fitDungeon, floorGrid, generateDungeon, layoutDungeon, newDungeon, parseDungeon, type DungeonSpec,
} from '../../maps/dungeon/index.ts';
import {
  defineComponent, defineGenerator, Name, Origin, sameAtan2, sameCos, sameSin, setYaw, t, Transform, type World,
} from '../../core/index.ts';
import { contentOf, instantiatePrefab, LevelAnchors, type ComponentsRecord } from '../../content/index.ts';
import { KitKind, piecesOf } from './kit.ts';
import { planDungeon, snapDoor } from './plan.ts';

/**
 * The version of the map generators in `maps`. It is part of the generators' keys, so raise it when, and only when, a change there
 * can change a generated map. It is the last artgen-mapgen release, whose maps `maps` still makes.
 */
export const MAPGEN_VERSION = '0.16.0';

/** A generator version from a version of the map generators: `10000 + minor * 100 + patch` (0.16.0 is 11600). */
function mapgenVersion(release: string): number {
  const [, minor, patch] = release.split('.').map(Number);
  return 10000 + minor! * 100 + patch!;
}

/** The shape of the result. E12's symbols, exits and `far` made it 2; it is part of the version, above the release. */
const RESULT_FORMAT = 2;

export interface DungeonResult {
  cols: number;
  rows: number;
  /** One per cell, row by row: -1 for rock, else an index into `owners`. */
  cells: Int16Array;
  /** `room:<id>` or `corridor:<n>`. */
  owners: string[];
  /** Each room's id and the floor cell nearest its middle, in file order. */
  rooms: { id: string; x: number; y: number }[];
  /** Each door's place in cells and its kind. */
  doors: { x: number; y: number; kind: string }[];
  /** Map symbols and room exits (`stairs-down`…), in cells, with the page angle in degrees (0 east, clockwise). */
  symbols: { kind: string; x: number; y: number; angle: number }[];
  /** Corridor ends that lead off the map, in cells. */
  ends: { x: number; y: number }[];
  /** The room farthest from the first by walking (secret doors shut), or -1. */
  far: number;
}

/** A generated dungeon: `cols × rows` cells of `cell` metres, centred on the entity, its cells in the results store. */
export const DungeonMap = defineComponent('DungeonMap', {
  key: t.str(),
  cols: t.int(40),
  rows: t.int(30),
  cell: t.num(2),
  wallHeight: t.num(3),
  floor: t.color('#6d6a64'),
  wall: t.color('#3b3936'),
  /** The kit it is built from (E12); empty: E7's greybox blocks, with no colliders. */
  kit: t.ref('kit'),
  /** The request's seed, which picks variant pieces. */
  seed: t.int(0),
  ceiling: t.bool(false),
  /** The nav grid's cell, metres, baked over the dungeon when it has a kit. 0: none. */
  navCell: t.num(0.4),
});

/** Rooms, corridors and doors from a seed or an artgen dungeon file. The same request gives the same level in every browser. */
export const DungeonGen = defineGenerator('dungeon', {
  seed: t.maybe(t.int()),
  cols: t.int(40),
  rows: t.int(30),
  rooms: t.int(8),
  minSize: t.int(3),
  maxSize: t.int(8),
  caves: t.num(0.15),
  round: t.num(0.1),
  loops: t.num(0.25),
  doors: t.num(0.6),
  corridorWidth: t.int(1),
  spacing: t.int(2),
  cell: t.num(2),
  wallHeight: t.num(3),
  at: t.vec3(),
  colors: t.struct({ floor: t.color('#6d6a64'), wall: t.color('#3b3936') }),
  /** An artgen dungeon file to build instead of generating one (E12). */
  map: t.file(),
  kit: t.ref('kit'),
  doorPrefab: t.ref('prefab', 'kit-door'),
  lockedPrefab: t.ref('prefab', 'kit-door-locked'),
  ceiling: t.bool(false),
  navCell: t.num(0.4),
  /** Map symbols of a kind that become entities of a prefab. */
  symbols: t.list(t.struct({ kind: t.str(), prefab: t.ref('prefab') }, { args: ['kind'] }), { each: 'symbol' }),
}, {
  // The map generators' version is in this one, patch included, so raising it regenerates every dungeon.
  // 0.14.0 was 1014 under the old minor-only rule; this rule starts above it.
  version: RESULT_FORMAT * 100000 + mapgenVersion(MAPGEN_VERSION),
  generate(s, seed): DungeonResult {
    let made: DungeonSpec;
    if (s.map !== null) {
      made = fitDungeon(parseDungeon(s.map.data), 1);
    } else {
      const spec = newDungeon('generated', { cols: s.cols, rows: s.rows, seed });
      spec.gen = {
        ...spec.gen, rooms: s.rooms, minSize: s.minSize, maxSize: s.maxSize, caves: s.caves, round: s.round,
        loops: s.loops, doors: s.doors, corridorWidth: s.corridorWidth, spacing: s.spacing,
      };
      made = generateDungeon(spec);
    }
    const layout = layoutDungeon(made);
    const grid = floorGrid(made, layout);
    const owners = grid.owners.map((o) => ('room' in o ? `room:${made.rooms[o.room]!.id}` : `corridor:${o.corridor}`));
    const cells = Int16Array.from(grid.cells);
    const rooms = made.rooms.map((room, index) => {
      const owner = grid.owners.findIndex((o) => 'room' in o && o.room === index);
      let sx = 0, sy = 0, n = 0;
      for (let i = 0; i < cells.length; i++) if (cells[i] === owner) { sx += i % grid.cols; sy += Math.floor(i / grid.cols); n++; }
      const cx = n > 0 ? sx / n : room.x + room.w / 2, cy = n > 0 ? sy / n : room.y + room.h / 2;
      let best = -1, bestD = Infinity;
      for (let i = 0; i < cells.length; i++) {
        if (cells[i] !== owner) continue;
        const d = (i % grid.cols - cx) * (i % grid.cols - cx) + (Math.floor(i / grid.cols) - cy) * (Math.floor(i / grid.cols) - cy);
        if (d < bestD) { bestD = d; best = i; }
      }
      return best < 0
        ? { id: room.id, x: Math.floor(cx), y: Math.floor(cy) }
        : { id: room.id, x: best % grid.cols, y: Math.floor(best / grid.cols) };
    });
    const doors = layout.doors.map((d) => ({ x: d.x, y: d.y, kind: d.kind as string }));
    const symbols: DungeonResult['symbols'] = [];
    for (const sym of made.overlay?.symbols ?? []) {
      symbols.push({ kind: sym.kind, x: sym.x, y: sym.y, angle: sym.angle ?? 0 });
    }
    for (const room of made.rooms) {
      for (const exit of room.exits ?? []) {
        const at = exitPoint(room, exit.side, exit.at);
        symbols.push({ kind: exit.kind, x: at[0], y: at[1], angle: exit.angle ?? 0 });
      }
    }
    const ends: DungeonResult['ends'] = [];
    for (const c of made.corridors) {
      for (const end of [c.from, c.to]) if ('at' in end && end.exit !== undefined) ends.push({ x: end.at[0], y: end.at[1] });
    }
    const partial = { cols: grid.cols, rows: grid.rows, cells, owners, rooms, doors, symbols, ends, far: -1 };
    partial.far = farthestRoom(partial);
    return partial;
  },
  place(world, result, s, ctx) {
    const { content } = contentOf(world);
    const kit = s.kit !== '' && content.has(KitKind, s.kit) ? content.get(KitKind, s.kit) : undefined;
    world.spawn(
      Transform.with({ position: s.at.clone() }),
      Origin.with({ spawn: -1, seed: ctx.seed }),
      DungeonMap.with({
        key: ctx.key, cols: result.cols, rows: result.rows, cell: kit?.cell ?? s.cell, wallHeight: kit?.height ?? s.wallHeight,
        floor: s.colors.floor, wall: s.colors.wall, kit: s.kit, seed: ctx.seed, ceiling: s.ceiling, navCell: s.navCell,
      }),
    );
    placeBuilt(world, result, s, ctx.seed);
  },
  publish(world, result, s, ctx) {
    const anchors = world.resource(LevelAnchors);
    const cell = cellSize(world, s);
    const at = new Vector3();
    result.rooms.forEach((room, i) => {
      const p = cellCentre(result, cell, s.at, room.x, room.y);
      anchors.set(`room-${i + 1}`, p);
      anchors.set(`room:${room.id}`, p.clone());
      if (i === 0) anchors.set('entrance', p.clone());
      if (i === result.far) anchors.set('far', p.clone());
    });
    const counts = new Map<string, number>();
    for (const sym of result.symbols) {
      const n = (counts.get(sym.kind) ?? 0) + 1;
      counts.set(sym.kind, n);
      anchors.set(`${sym.kind}-${n}`, cellPoint(result, cell, s.at, sym.x, sym.y, at).clone());
    }
    result.ends.forEach((end, i) => {
      const x = Math.min(result.cols - 0.5, Math.max(0.5, end.x)), y = Math.min(result.rows - 0.5, Math.max(0.5, end.y));
      anchors.set(`exit-${i + 1}`, cellPoint(result, cell, s.at, x, y, at).clone());
    });
    if (s.kit !== '' && contentOf(world).content.has(KitKind, s.kit)) {
      const kit = contentOf(world).content.get(KitKind, s.kit);
      planDungeon(result, kit, ctx.seed, { ceiling: s.ceiling }).doors.forEach((d, i) => {
        anchors.set(`door-${i + 1}`, new Vector3(s.at.x + d.x, s.at.y, s.at.z + d.z));
      });
    }
  },
});

type DungeonSettings = Parameters<NonNullable<(typeof DungeonGen)['place']>>[2];

/** The metres per cell: the kit's when it has one, else the `cell` setting. */
function cellSize(world: World, s: DungeonSettings): number {
  const { content } = contentOf(world);
  return s.kit !== '' && content.has(KitKind, s.kit) ? content.get(KitKind, s.kit).cell : s.cell;
}

/** Door entities and symbol prefabs, once, when the level loads. They are saved like any entity. */
function placeBuilt(world: World, result: DungeonResult, s: DungeonSettings, seed: number): void {
  const { content } = contentOf(world);
  const cell = cellSize(world, s);
  const kitId = s.kit !== '' && content.has(KitKind, s.kit) ? s.kit : '';
  if (kitId !== '') {
    const kit = content.get(KitKind, kitId);
    const plan = planDungeon(result, kit, seed, { ceiling: s.ceiling });
    const piece = piecesOf(kit, 'door')[0] ?? 'door';
    const doublePiece = piecesOf(kit, 'door-double')[0];
    plan.doors.forEach((d, i) => {
      const prefab = d.kind === 'locked' ? s.lockedPrefab : s.doorPrefab;
      const record = content.prefab(prefab);
      if (record === undefined) {
        console.warn(`dungeon: no prefab "${prefab}" for its doors, so door-${i + 1} is left open`);
        return;
      }
      const q = setYaw(new Quaternion(), d.yaw);
      const overrides: ComponentsRecord = {
        Transform: { position: [s.at.x + d.x, s.at.y, s.at.z + d.z], rotation: [q.x, q.y, q.z, q.w] },
        [Name.name]: { value: `door-${i + 1}` },
        KitPiece: { kit: kitId, piece: d.double && doublePiece !== undefined ? doublePiece : piece },
      };
      const width = d.double ? kit.doubleWidth : kit.doorWidth;
      if (record.components['Collider'] !== undefined) {
        overrides['Collider'] = { shape: 'box', size: [width - 0.04, kit.doorHeight, kit.wall / 2], offset: [0, 0, 0] };
      }
      // A door that swings turns on the kit's hinge. A double door has two leaves on one body, so it rises instead.
      const door = record.components['Door'] as { swing?: number } | undefined;
      if (door !== undefined && (door.swing ?? 0) !== 0) {
        overrides['Door'] = d.double ? { swing: 0 } : { hinge: kit.doorHinge !== 0 ? kit.doorHinge : -kit.doorWidth / 2 };
      }
      instantiatePrefab(world, prefab, { spawnOverrides: overrides });
    });
    for (const d of plan.dropped) console.warn(`dungeon: a ${d.kind} door at ${d.x}, ${d.y} stands on no edge between two floors, so it is left out`);
  }
  const at = new Vector3();
  for (const sym of result.symbols) {
    const map = s.symbols.find((m) => m.kind === sym.kind);
    if (map === undefined || map.prefab === '') continue;
    cellPoint(result, cell, s.at, sym.x, sym.y, at);
    const a = (sym.angle * Math.PI) / 180;
    const q = setYaw(new Quaternion(), sameAtan2(-sameCos(a), -sameSin(a)));
    instantiatePrefab(world, map.prefab, {
      spawnOverrides: { Transform: { position: [at.x, at.y, at.z], rotation: [q.x, q.y, q.z, q.w] } },
    });
  }
}

const UP = new Vector3(0, 1, 0);

/** A room exit's place in cells: `at`, or by the middle of its `side` wall, a cell in. */
function exitPoint(room: { x: number; y: number; w: number; h: number }, side?: string, at?: [number, number]): [number, number] {
  if (at !== undefined) return at;
  const mx = room.x + room.w / 2, my = room.y + room.h / 2;
  switch (side) {
    case 'n': return [mx, room.y + 0.5];
    case 's': return [mx, room.y + room.h - 0.5];
    case 'w': return [room.x + 0.5, my];
    case 'e': return [room.x + room.w - 0.5, my];
    default: return [mx, my];
  }
}

/** The room farthest from the first by walking over floor cells, with secret doors shut; -1 when there are none. */
function farthestRoom(r: Omit<DungeonResult, 'far'>): number {
  if (r.rooms.length === 0) return -1;
  const { cols, rows, cells } = r;
  const shut = new Set<string>();
  for (const d of r.doors) {
    if (d.kind !== 'secret') continue;
    const e = snapDoor({ ...r, far: -1 }, d.x, d.y);
    if (e !== undefined) shut.add(`${e.x},${e.y},${e.side}`);
  }
  const dist = new Int32Array(cols * rows).fill(-1);
  const start = r.rooms[0]!.y * cols + r.rooms[0]!.x;
  if (cells[start]! < 0) return -1;
  dist[start] = 0;
  const queue = [start];
  for (let q = 0; q < queue.length; q++) {
    const i = queue[q]!;
    const x = i % cols, y = (i - x) / cols;
    for (const [dx, dy, side, fromX, fromY] of [[1, 0, 1, x, y], [0, 1, 2, x, y], [-1, 0, 1, x - 1, y], [0, -1, 2, x, y - 1]] as const) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
      const j = ny * cols + nx;
      if (cells[j]! < 0 || dist[j]! >= 0 || shut.has(`${fromX},${fromY},${side}`)) continue;
      dist[j] = dist[i]! + 1;
      queue.push(j);
    }
  }
  let best = -1, bestD = -1;
  r.rooms.forEach((room, i) => {
    const d = dist[room.y * cols + room.x]!;
    if (d > bestD) { bestD = d; best = i; }
  });
  return best;
}

/** The world position of a point given in cells. */
export function cellPoint(
  r: Pick<DungeonResult, 'cols' | 'rows'>, cell: number, at: Vector3, x: number, y: number, out = new Vector3(),
): Vector3 {
  return out.set(at.x + (x - r.cols / 2) * cell, at.y, at.z + (y - r.rows / 2) * cell);
}

/** The world position of the middle of a cell's floor. */
export function cellCentre(
  r: Pick<DungeonResult, 'cols' | 'rows'>, cell: number, at: Vector3, x: number, y: number, out = new Vector3(),
): Vector3 {
  return out.set(at.x + (x + 0.5 - r.cols / 2) * cell, at.y, at.z + (y + 0.5 - r.rows / 2) * cell);
}
