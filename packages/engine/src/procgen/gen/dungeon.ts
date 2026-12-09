// The dungeon generator (E7 design note 2.1): rooms, corridors and doors from artgen-mapgen, as a grid of cells. Its
// entity carries the key; anchors `room-1` to `room-N` and `entrance` stand at the rooms' centres. E12 turns the cells
// into walls, floors, colliders and doors.

import { Vector3 } from 'three';
import { floorGrid, generateDungeon, layoutDungeon, newDungeon } from 'artgen-mapgen/dungeon/index.js';
import { defineComponent, defineGenerator, Origin, t, Transform } from '../../core/index.ts';
import { LevelAnchors } from '../../content/index.ts';

/** The artgen-mapgen release the dungeon generator runs. It is part of the generator's key. */
export const MAPGEN_VERSION = '0.14.1';

/** A generator version from an artgen-mapgen release: `10000 + minor * 100 + patch` (0.14.1 is 11401). */
function mapgenVersion(release: string): number {
  const [, minor, patch] = release.split('.').map(Number);
  return 10000 + minor! * 100 + patch!;
}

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
});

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
}, {
  // The artgen-mapgen release is in the version, patch included, so any new release regenerates every dungeon.
  // 0.14.0 was 1014 under the old minor-only rule; this rule starts above it.
  version: mapgenVersion(MAPGEN_VERSION),
  generate(s, seed): DungeonResult {
    const spec = newDungeon('generated', { cols: s.cols, rows: s.rows, seed });
    spec.gen = {
      ...spec.gen, rooms: s.rooms, minSize: s.minSize, maxSize: s.maxSize, caves: s.caves, round: s.round,
      loops: s.loops, doors: s.doors, corridorWidth: s.corridorWidth, spacing: s.spacing,
    };
    const made = generateDungeon(spec);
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
        const d = (i % grid.cols - cx) ** 2 + (Math.floor(i / grid.cols) - cy) ** 2;
        if (d < bestD) { bestD = d; best = i; }
      }
      return best < 0
        ? { id: room.id, x: Math.floor(cx), y: Math.floor(cy) }
        : { id: room.id, x: best % grid.cols, y: Math.floor(best / grid.cols) };
    });
    const doors = layout.doors.map((d) => ({ x: Math.floor(d.x), y: Math.floor(d.y), kind: d.kind as string }));
    return { cols: grid.cols, rows: grid.rows, cells, owners, rooms, doors };
  },
  place(world, result, s, ctx) {
    world.spawn(
      Transform.with({ position: s.at.clone() }),
      Origin.with({ spawn: -1, seed: ctx.seed }),
      DungeonMap.with({
        key: ctx.key, cols: result.cols, rows: result.rows, cell: s.cell, wallHeight: s.wallHeight,
        floor: s.colors.floor, wall: s.colors.wall,
      }),
    );
  },
  publish(world, result, s) {
    const anchors = world.resource(LevelAnchors);
    result.rooms.forEach((room, i) => {
      const at = cellCentre(result, s.cell, s.at, room.x, room.y);
      anchors.set(`room-${i + 1}`, at);
      if (i === 0) anchors.set('entrance', at.clone());
    });
  },
});

/** The world position of the middle of a cell's floor. */
export function cellCentre(
  r: Pick<DungeonResult, 'cols' | 'rows'>, cell: number, at: Vector3, x: number, y: number, out = new Vector3(),
): Vector3 {
  return out.set(at.x + (x + 0.5 - r.cols / 2) * cell, at.y, at.z + (y + 0.5 - r.rows / 2) * cell);
}
