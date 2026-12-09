// The E10 checks on the sandbox's levels (docs/design/E10-navigation-and-ai.md section 6): a mesh path climbs the
// room's stairs, the patrol level's guard walks its rounds up them, and the crowd level's runners all arrive.

import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { createSim, Transform } from 'display-engine/core';
import { findByName, loadLevel } from 'display-engine/content';
import { scenePlugin } from 'display-engine/scene';
import { physicsPlugin } from 'display-engine/physics';
import { audioContent } from 'display-engine/audio';
import { NavAgent, NavArrived, NavMeshArea, navOf, navPlugin } from 'display-engine/nav';
import { aiPlugin, Brain } from 'display-engine/ai';
import { content } from './content.gen.ts';
import { game } from './sim/game.ts';
import { guards } from './sim/guard.ts';

const physics = await physicsPlugin();
const nav = await navPlugin();
const make = () => createSim({
  content, plugins: [scenePlugin, physics, audioContent, nav, aiPlugin(), game, guards], seed: 1, tickRate: content.game.tickRate,
});

describe('navigation meshes', () => {
  it('find a path in the physics room up the stairs to the platform, and none onto the ledge', () => {
    const sim = make();
    loadLevel(sim.world, 'room');
    sim.world.spawn(Transform, NavMeshArea.with({ size: new Vector3(12, 4, 12) }));
    sim.tick();
    const mesh = navOf(sim.world).mesh!;
    expect(mesh).toBeDefined();
    const path = mesh.findPath(new Vector3(0, 0, 1.5), new Vector3(0, 0.6, -2.6), 0.3)!;
    expect(path.complete).toBe(true);
    const ys = path.points.map((p) => p.y);
    expect(Math.max(...ys)).toBeCloseTo(0.6, 1);
    // From the far corner, the path must come round to the front of the stairs: the platform's sides are too high.
    const round = mesh.findPath(new Vector3(-4, 0, -4.5), new Vector3(0, 0.6, -2.6), 0.3)!;
    expect(round.complete).toBe(true);
    expect(round.points.some((p) => p.z > -1.2 && p.y < 0.25)).toBe(true);
    const ledge = mesh.findPath(new Vector3(0, 0, 1.5), new Vector3(-3.5, 0.45, 1.5), 0.3);
    expect(ledge === null || !ledge.complete).toBe(true);
  });
});

describe('the patrol level', () => {
  it('walks the guard from the floor up the stairs to the platform and back', () => {
    const sim = make();
    loadLevel(sim.world, 'patrol');
    const guard = findByName(sim.world, 'guard');
    // The player stands behind the guard, out of its view, and never moves.
    let top = 0, backDown = false;
    for (let t = 0; t < 30 * 30; t++) {
      sim.tick();
      const y = sim.world.get(guard, Transform)!.position.y;
      top = Math.max(top, y);
      if (top > 0.55 && y < 0.05) { backDown = true; break; }
    }
    expect(navOf(sim.world).meshErrors.size).toBe(0);
    expect(top).toBeGreaterThan(0.55);
    expect(backDown).toBe(true);
  });

  it('chases the player on sight and gives up when out of sight', () => {
    const sim = make();
    loadLevel(sim.world, 'patrol');
    const guard = findByName(sim.world, 'guard');
    const player = findByName(sim.world, 'player');
    // Stand the player in front of the guard on the floor.
    sim.world.get(player, Transform)!.position.set(0, 0, 0.5);
    sim.tick(10);
    expect(sim.world.get(guard, Brain)!.state).toBe('chase');
    // Take the player out of the room, beyond the walls and the guard's range: back to the rounds.
    sim.world.get(player, Transform)!.position.set(30, 0, 30);
    let state = '';
    for (let t = 0; t < 30 * 5 && state !== 'patrol'; t++) { sim.tick(); state = sim.world.get(guard, Brain)!.state; }
    expect(state).toBe('patrol');
  });
});

describe('the crowd level', () => {
  it('brings all 200 runners through the gap past the cart, the same way each time', () => {
    const run = () => {
      const sim = make();
      loadLevel(sim.world, 'crowd');
      let arrived = 0;
      sim.on(NavArrived, () => { arrived++; });
      for (let t = 0; t < 30 * 60 && arrived < 200; t++) sim.tick();
      return { sim, arrived };
    };
    const a = run();
    expect(a.arrived).toBe(200);
    for (const e of a.sim.world.query(NavAgent)) expect(a.sim.world.get(e, Transform)!.position.z).toBeGreaterThan(0.5);
    const b = run();
    expect(b.sim.world.tick).toBe(a.sim.world.tick);
    expect(b.sim.hash()).toBe(a.sim.hash());
  }, 60_000);
});
