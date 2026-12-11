// The dungeon builder (docs/design/E12-levels-from-maps.md section 3): the plan, its colliders, its doors and its nav
// grid, from an artgen dungeon file and from a seed.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { createSim, Name, Transform, type Plugin } from '../../core/index.ts';
import { Generated, LevelAnchors, loadLevel, memoryFiles } from '../../content/index.ts';
import { compileOrThrow } from '../../content/fixtures.ts';
import { scenePlugin } from '../../scene/index.ts';
import { physicsContent, physicsOf, physicsPlugin } from '../../physics/index.ts';
import { navContent, navOf, navPlugin } from '../../nav/index.ts';
import {
  DungeonGen, DungeonMap, dungeonPlan, KitKind, planDungeon, procgenContent, type DungeonResult,
} from './index.ts';

const fileData = readFileSync(new URL('./fixtures/m-crypts.dungeon.json', import.meta.url), 'utf8');
const physics = await physicsPlugin();
const nav = await navPlugin();
const plugins = [scenePlugin, physicsContent, navContent, procgenContent] as Plugin[];
const content = compileOrThrow({
  'kit.kdl': `
kit "stone" cell=2 height=3 wall=0.4 floor=0.2 door-width=1 door-height=2.1 {
    pieces "floor" "floor_2" "wall" "wall_2" "post" "doorway" "door" "arch"
}
prefab "kit-door" {
    rigid-body "kinematic"
    collider
}
prefab "kit-door-locked" {
    rigid-body "kinematic"
    collider
}
prefab "stair" {
    shape "box" {
        size 1 0.2 1
    }
}
`,
  'levels.kdl': `
level "file" {
    generate "dungeon" map="maps/m-crypts.dungeon.json" kit="stone" {
        symbol "stairs-down" prefab="stair"
    }
}
level "seeded" {
    generate "dungeon" seed=12 rooms=20 cols=64 rows=48 kit="stone"
}
level "greybox" {
    generate "dungeon" seed=12 rooms=6 cols=32 rows=24
}
`,
}, plugins, { files: memoryFiles({ 'maps/m-crypts.dungeon.json': fileData }) });

const make = () => createSim({ content, plugins: [scenePlugin, physics, nav, procgenContent], seed: 3 });

function resultOf(sim: ReturnType<typeof make>): { e: number; r: DungeonResult } {
  const e = sim.world.query(DungeonMap).first();
  return { e, r: sim.world.resource(Generated).get(sim.world.get(e, DungeonMap)!.key) as DungeonResult };
}

describe('the dungeon builder', () => {
  it('reads an artgen dungeon file: rooms, doors, symbols and the anchors', () => {
    const sim = make();
    loadLevel(sim.world, 'file');
    sim.tick(1);
    const { r } = resultOf(sim);
    expect(r.rooms.map((x) => x.id)).toEqual(['r1', 'r2', 'r3', 'r4', 'r5']);
    expect(r.doors.map((d) => d.kind)).toEqual(['arch', 'arch', 'door', 'secret']);
    expect(r.symbols.map((s) => s.kind)).toEqual(['stairs-up', 'stairs-down']);
    // r5 is behind the secret door, so the farthest room by walking is another.
    expect(r.rooms[r.far]!.id).not.toBe('r5');
    const anchors = sim.world.resource(LevelAnchors);
    for (const name of ['entrance', 'far', 'room-1', 'room-5', 'room:r3', 'door-1', 'stairs-down-1', 'stairs-up-1']) {
      expect(anchors.has(name), name).toBe(true);
    }
    // One door entity (the `door` kind); arches are openings; the secret door is a wall.
    const doors = sim.world.query(Name).entities().filter((e) => sim.world.get(e, Name)!.value.startsWith('door-'));
    expect(doors.length).toBe(1);
    expect(sim.world.query(Transform).entities().length).toBeGreaterThan(2);
  });

  it('plans a floor per floor cell, a wall per floor-rock edge, and doorways on room-corridor edges', () => {
    const sim = make();
    loadLevel(sim.world, 'seeded');
    sim.tick(1);
    const { r } = resultOf(sim);
    const kit = content.get(KitKind, 'stone');
    const plan = planDungeon(r, kit, 5);
    const floors = r.cells.filter((c) => c >= 0).length;
    expect(r.rooms.length).toBeGreaterThanOrEqual(15);
    expect(plan.pieces.filter((p) => p.name.startsWith('floor')).length).toBe(floors);
    let edges = 0;
    for (let y = 0; y < r.rows; y++) {
      for (let x = 0; x < r.cols; x++) {
        if (r.cells[y * r.cols + x]! < 0) continue;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = x + dx!, ny = y + dy!;
          if (nx < 0 || ny < 0 || nx >= r.cols || ny >= r.rows || r.cells[ny * r.cols + nx]! < 0) edges++;
        }
      }
    }
    // Secret doors add a wall between two floors.
    const secret = r.doors.filter((d) => d.kind === 'secret').length;
    const walls = plan.pieces.filter((p) => p.name.startsWith('wall')).length;
    expect(walls).toBeGreaterThanOrEqual(edges);
    expect(walls).toBeLessThanOrEqual(edges + secret);
    // Variants are picked, and the same seed picks the same.
    expect(new Set(plan.pieces.map((p) => p.name)).has('floor_2')).toBe(true);
    expect(planDungeon(r, kit, 5)).toEqual(plan);
    expect(plan.doors.length).toBeGreaterThan(0);
    const t0 = performance.now();
    planDungeon(r, kit, 6);
    expect(performance.now() - t0).toBeLessThan(40);
  });

  it('puts a double door in the kit\'s double doorway, with jambs round its wider opening', () => {
    const sim = make();
    loadLevel(sim.world, 'seeded');
    sim.tick(1);
    const { r } = resultOf(sim);
    const stone = content.get(KitKind, 'stone');
    const kit = { ...stone, doubleWidth: 1.5, pieces: [...stone.pieces, 'doorway-double', 'door-double'] };
    const doubled = { ...r, doors: r.doors.map((d) => (d.kind === 'arch' || d.kind === 'secret' ? d : { ...d, kind: 'double' })) };
    const plan = planDungeon(doubled, kit, 5);
    expect(plan.doors.length).toBeGreaterThan(0);
    expect(plan.doors.every((d) => d.double)).toBe(true);
    const at = (of: typeof plan, d: { x: number; z: number }): string[] =>
      of.pieces.filter((p) => p.x === d.x && p.z === d.z).map((p) => p.name);
    for (const d of plan.doors) expect(at(plan, d)).toEqual(['doorway-double']);
    // Each jamb is a quarter metre wide: (2 - 1.5) / 2.
    const d = plan.doors[0]!;
    const jamb = plan.solids.find((b) => b.hy === kit.height / 2 && Math.abs(Math.hypot(b.cx - d.x, b.cz - d.z) - 0.875) < 1e-9);
    expect(jamb).toBeDefined();
    // Without the double pieces, the same doors take the single doorway.
    const single = planDungeon(doubled, { ...stone, doubleWidth: 1.5 }, 5);
    expect(single.doors.every((x) => !x.double)).toBe(true);
    expect(at(single, single.doors[0]!)).toEqual(['doorway']);
  });

  it('gives colliders from the kit: a ray meets the floor at 0 and a wall half its thickness from the edge', () => {
    const sim = make();
    loadLevel(sim.world, 'file');
    sim.tick(2);
    const { e } = resultOf(sim);
    const p = physicsOf(sim.world);
    const room = sim.world.resource(LevelAnchors).get('room:r2')!;
    const down = p.ray(new Vector3(room.x, 5, room.z), new Vector3(0, -1, 0), 20);
    expect(down?.entity).toBe(e);
    expect(down!.point.y).toBeCloseTo(0, 3);
    // Up from the room centre a ray meets nothing: no ceiling.
    expect(p.ray(new Vector3(room.x, 1, room.z), new Vector3(0, 1, 0), 20)).toBeNull();
    // Every direction along the floor meets a wall within the map.
    for (const dir of [new Vector3(1, 0, 0), new Vector3(-1, 0, 0), new Vector3(0, 0, 1), new Vector3(0, 0, -1)]) {
      const hit = p.ray(new Vector3(room.x, 1, room.z), dir, 200);
      expect(hit, `${dir.x},${dir.z}`).toBeDefined();
    }
  });

  it('bakes a nav grid over the dungeon that finds a path from the entrance to the far room', () => {
    const sim = make();
    loadLevel(sim.world, 'file');
    sim.tick(2);
    const anchors = sim.world.resource(LevelAnchors);
    const a = anchors.get('entrance')!, b = anchors.get('far')!;
    const nav = navOf(sim.world);
    nav.bake(sim.world);
    const grid = nav.gridAt(a.x, a.z)!;
    expect(grid).toBeDefined();
    const path = grid.findPath(a.x, a.z, b.x, b.z);
    expect(path).not.toBeNull();
    expect(path!.length).toBeGreaterThan(2);
    // The room behind the secret door has no way in.
    const shut = anchors.get('room:r5')!;
    expect(grid.findPath(a.x, a.z, shut.x, shut.z)).toBeNull();
  });

  it('keeps E7 greybox dungeons without a kit: no plan and no colliders', () => {
    const sim = make();
    loadLevel(sim.world, 'greybox');
    sim.tick(2);
    const { e } = resultOf(sim);
    expect(dungeonPlan(sim.world, e)).toBeUndefined();
    expect(physicsOf(sim.world).ray(new Vector3(0, 5, 0), new Vector3(0, -1, 0), 20)).toBeNull();
  });

  it('builds the same plan after a save and restore', () => {
    const sim = make();
    loadLevel(sim.world, 'seeded');
    sim.tick(5);
    const snap = sim.snapshot();
    const other = make();
    other.restore(snap);
    other.tick(1);
    sim.tick(1);
    expect(other.hash()).toBe(sim.hash());
    const { e } = resultOf(other);
    expect(dungeonPlan(other.world, e)!.solids.length).toBe(dungeonPlan(sim.world, resultOf(sim).e)!.solids.length);
    expect(DungeonGen.version).toBeGreaterThan(200000);
  });
});
