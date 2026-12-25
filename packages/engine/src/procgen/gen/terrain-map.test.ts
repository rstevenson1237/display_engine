// The terrain-map builder (docs/design/E12-levels-from-maps.md section 4): heights and tiles from an artgen terrain
// map, solid ground in the nav grid, and units that path across it.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { parseMap, generateMap } from '../../maps/terrain/index.ts';
import { createSim, Transform, type Plugin } from '../../core/index.ts';
import { findByName, Generated, LevelAnchors, loadLevel, memoryFiles } from '../../content/index.ts';
import { compileOrThrow } from '../../content/fixtures.ts';
import { scenePlugin } from '../../scene/index.ts';
import { physicsContent, physicsOf, physicsPlugin } from '../../physics/index.ts';
import { navContent, navOf, navPlugin, NavAgent, setGoal } from '../../nav/index.ts';
import { Ground, groundSolidAt, heightAt, procgenContent, TerrainMapGen, type TerrainMapResult } from './index.ts';

const fileData = readFileSync(new URL('./fixtures/keep.map.json', import.meta.url), 'utf8');
const physics = await physicsPlugin();
const nav = await navPlugin();
const plugins = [scenePlugin, physicsContent, navContent, procgenContent] as Plugin[];
const content = compileOrThrow({
  'things.kdl': `
prefab "unit" {
    nav-agent "path" speed=6 radius=0.4
}
prefab "area" {
    nav-grid cell=1 radius=0.4 max-slope=35 {
        size 132 132
    }
}
`,
  'levels.kdl': `
level "keep" {
    generate "terrain-map" map="maps/keep.map.json" cell=2 height=12 {
        tile "grass" color="#7aa052"
    }
    spawn "area"
    spawn "unit" name="u1" { at -54 0 -2; }
    spawn "unit" name="u2" { at -54 0 2; }
    spawn "unit" name="u3" { at -54 0 6; }
    spawn "unit" name="u4" { at -54 0 -6; }
}
`,
}, plugins, { files: memoryFiles({ 'maps/keep.map.json': fileData }) });

const make = () => createSim({ content, plugins: [scenePlugin, physics, nav, procgenContent], seed: 3 });

describe('the terrain-map builder', () => {
  it('makes terrain whose heights follow the map\'s elevation, and a tile grid of its classes', () => {
    const sim = make();
    loadLevel(sim.world, 'keep');
    sim.tick(1);
    const ground = sim.world.query(Ground).first();
    const r = sim.world.resource(Generated).get(sim.world.get(ground, Ground)!.key) as TerrainMapResult;
    expect(r.cells).toBe(66);
    expect(r.size).toBe(132);
    const spec = parseMap(JSON.parse(fileData));
    const f = generateMap(spec);
    // The rise under the keep (an elevate disc at 32, 28 map units) is the highest ground near the centre.
    let maxE = 0;
    for (const v of f.elevation) maxE = Math.max(maxE, v);
    let maxH = 0;
    for (const v of r.heights) maxH = Math.max(maxH, v);
    expect(maxH).toBeCloseTo(maxE * 12, 1);
    expect(r.tiles.side).toBe(66);
    expect(r.tiles.classes.map((c) => c.id)).toContain('forest');
    // The forest painted along the north edge.
    const north = r.tiles.cells[Math.floor((66 - 54) / 2 + 3) * 66 + 30]!;
    expect(r.tiles.classes[north - 1]!.id).toBe('forest');
    // Physics carries it: a ray down meets heightAt.
    const hit = physicsOf(sim.world).ray(new Vector3(3.3, 50, 7.1), new Vector3(0, -1, 0), 100);
    expect(Math.abs(hit!.point.y - heightAt(sim.world, 3.3, 7.1)!)).toBeLessThan(0.03);
    expect(sim.world.resource(LevelAnchors).has('centre')).toBe(true);
    expect(TerrainMapGen.version).toBeGreaterThan(100000);
  });

  it('blocks the nav grid where the ground is solid', () => {
    const sim = make();
    loadLevel(sim.world, 'keep');
    sim.tick(2);
    const grid = navOf(sim.world).gridAt(0, 0)!;
    let solid = 0, blocked = 0;
    for (let i = 0; i < grid.size; i++) {
      if (!groundSolidAt(sim.world, grid.centerX(i), grid.centerZ(i))) continue;
      solid++;
      if (grid.cost[i] === 0) blocked++;
    }
    expect(solid).toBeGreaterThan(50);
    expect(blocked).toBe(solid);
  });

  it('lets four units path across the map to the far side', { timeout: 60000 }, () => {
    const sim = make();
    loadLevel(sim.world, 'keep');
    sim.tick(2);
    const goal = new Vector3(50, 0, 0);
    const units = ['u1', 'u2', 'u3', 'u4'].map((n) => findByName(sim.world, n));
    units.forEach((u, i) => setGoal(sim.world, u, goal.clone().setZ(i * 3 - 4)));
    for (let t = 0; t < 60 * 40 && units.some((u) => !sim.world.get(u, NavAgent)!.arrived); t++) sim.tick(1);
    for (const u of units) {
      expect(sim.world.get(u, NavAgent)!.arrived).toBe(true);
      expect(sim.world.get(u, Transform)!.position.x).toBeGreaterThan(48);
    }
  });
});
