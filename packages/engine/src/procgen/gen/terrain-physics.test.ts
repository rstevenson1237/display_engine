import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { createSim, Transform, type Plugin } from '../../core/index.ts';
import { findByName, loadLevel } from '../../content/index.ts';
import { compileOrThrow } from '../../content/fixtures.ts';
import { scenePlugin } from '../../scene/index.ts';
import { CharacterBody, physicsContent, physicsOf, physicsPlugin } from '../../physics/index.ts';
import { heightAt, procgenContent, Terrain } from './index.ts';

const physics = await physicsPlugin();
const content = compileOrThrow({
  'game.kdl': 'game title="Ground"',
  'prefabs.kdl': `
prefab "walker" {
    character-body radius=0.3 height=1.8
}
`,
  'levels.kdl': `
level "bare" {
    generate "terrain" seed=11 size=24 cells=24 height=3 feature=8 {
        at 2 1 -3
    }
}
level "hills" {
    generate "terrain" seed=11 size=24 cells=24 height=3 feature=8 {
        at 2 1 -3
    }
    spawn "walker" name="walker" {
        at 4 6 -2
    }
}
`,
}, [scenePlugin, physicsContent, procgenContent] as Plugin[]);

const make = () => createSim({ content, plugins: [scenePlugin, physics, procgenContent], seed: 1 });

describe('generated terrain in physics', () => {
  it('has a heightfield that a ray down meets at the terrain height', () => {
    const sim = make();
    loadLevel(sim.world, 'bare');
    sim.tick(1);
    const p = physicsOf(sim.world);
    const terrain = sim.world.query(Terrain).first();
    let worst = 0;
    for (let i = 0; i < 200; i++) {
      // Off the lattice: a ray straight down through a vertex can slip between triangles.
      const x = 2 - 11.5 + ((i * 7.31) % 23) + 0.013, z = -3 - 11.5 + ((i * 3.77) % 23) + 0.007;
      const hit = p.ray(new Vector3(x, 20, z), new Vector3(0, -1, 0), 40);
      expect(hit?.entity).toBe(terrain);
      worst = Math.max(worst, Math.abs(hit!.point.y - heightAt(sim.world, x, z)!));
    }
    expect(worst).toBeLessThan(0.02);
  });

  it('carries a character body that lands on it, and frees its body with the level', () => {
    const sim = make();
    loadLevel(sim.world, 'hills');
    sim.tick(120);
    const walker = findByName(sim.world, 'walker');
    const at = sim.world.get(walker, Transform)!.position;
    expect(sim.world.get(walker, CharacterBody)!.grounded).toBe(true);
    expect(at.y).toBeCloseTo(heightAt(sim.world, at.x, at.z)!, 1);
    expect(physicsOf(sim.world).bodies).toBe(2);
    sim.world.query(Terrain).entities().slice().forEach((e) => sim.world.despawn(e));
    sim.world.flush();
    expect(physicsOf(sim.world).bodies).toBe(1);
  });
});
