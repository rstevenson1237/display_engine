import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { createSim, Transform } from 'display-engine/core';
import { findByName, loadLevel } from 'display-engine/content';
import { Animator, scenePlugin } from 'display-engine/scene';
import { physicsPlugin } from 'display-engine/physics';
import { audioContent } from 'display-engine/audio';
import { content } from './content.gen.ts';
import { game, Patrol, Stress, Walk } from './sim/game.ts';

const physics = await physicsPlugin();
const make = () => createSim({ content, plugins: [scenePlugin, physics, audioContent, game], seed: 1, tickRate: content.game.tickRate });

describe('the sandbox sim', () => {
  it('walks the player only by walk commands, and the same commands give the same state hash', () => {
    const run = () => {
      const sim = make();
      loadLevel(sim.world, 'cameras');
      const player = findByName(sim.world, 'player');
      const start = sim.world.get(player, Transform)!.position.clone();
      sim.send(Walk, { x: 0, z: -1 });
      sim.tick(30);
      sim.send(Walk, { x: 3, z: 4 });
      sim.tick(15);
      sim.send(Walk, { x: 0, z: 0 });
      sim.tick(10);
      return { sim, moved: sim.world.get(player, Transform)!.position.clone().sub(start) };
    };
    const a = run();
    // 1 s north at 2 m/s, then half a second along (0.6, 0.8), then still.
    expect(a.moved.x).toBeCloseTo(0.6);
    expect(a.moved.z).toBeCloseTo(-2 + 0.8);
    expect(run().sim.hash()).toBe(a.sim.hash());
  });

  it('walks the warden along its patrol, facing the way it goes, and waits at each point', () => {
    const sim = make();
    loadLevel(sim.world, 'sandbox');
    const warden = findByName(sim.world, 'warden');
    sim.tick(30);
    const tr = sim.world.get(warden, Transform)!;
    expect(sim.world.get(warden, Animator)!.state).toBe('walk');
    expect(tr.position.z).toBeGreaterThan(-0.6);
    expect(new Vector3(0, 0, 1).applyQuaternion(tr.rotation).z).toBeCloseTo(1);
    // It starts on its first point, waits there, walks 1.5 m at 0.9 m/s to the second, and waits again.
    let ticks = 30;
    while (sim.world.get(warden, Patrol)!.next !== 2 && ticks < 300) { sim.tick(); ticks++; }
    expect(ticks).toBe(1 + 18 + 51);
    sim.tick();
    expect(sim.world.get(warden, Animator)!.state).toBe('idle');
  });

  it('holds the tick budget with 1,000 patrolling movers (test 8)', () => {
    const sim = make();
    loadLevel(sim.world, 'sandbox');
    const s = content.get(Stress, 'default');
    for (let i = 0; i < 1000; i++) {
      const at = new Vector3((i % s.perRow) * s.spacing, 0, Math.floor(i / s.perRow) * s.spacing);
      const e = sim.world.instantiate(s.prefab, Transform.with({ position: at.clone() }));
      const p = sim.world.get(e, Patrol)!;
      p.points = p.points.map((q) => q.clone().add(at));
    }
    sim.tick(20);
    const times: number[] = [];
    for (let i = 0; i < 200; i++) {
      const start = performance.now();
      sim.tick();
      times.push(performance.now() - start);
    }
    times.sort((a, b) => a - b);
    expect(times[100]!).toBeLessThan(4);
  });
});
