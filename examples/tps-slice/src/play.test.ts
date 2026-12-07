// The third-person slice played in Node with the commands the page sends (docs/design/E6-greybox-slices.md section 3).
// The route goes round each obstacle; the runner jumps the hurdle.

import { describe, expect, it } from 'vitest';
import { createSim, Transform, type Sim } from 'display-engine/core';
import { findByName, loadLevel } from 'display-engine/content';
import { scenePlugin, Shape } from 'display-engine/scene';
import { CharacterBody, physicsPlugin } from 'display-engine/physics';
import { content } from './content.gen.ts';
import { Course, Finished, game, Jump, Walk } from './sim/game.ts';

const physics = await physicsPlugin();
const make = (): Sim => {
  const sim = createSim({ content, plugins: [scenePlugin, physics, game], seed: 1, tickRate: content.game.tickRate });
  loadLevel(sim.world, 'course');
  return sim;
};

/** Ground points to run through, in order: [x, z, jump on the way]. */
export const ROUTE: [number, number, boolean][] = [
  [-7, 10, false], [-7, 5, false], [0, 3, false],
  [-1.5, -3, false], [-4, -6.5, false], [-8, -8, false],
  [-1, -13.5, false], [1, -13.5, false], [8, -10, false],
  [8, 8, true],
];

/** Runs the route, a walk command every 3 ticks. Returns the tick `finished` came in, or null. */
function play(sim: Sim): number | null {
  let finished: number | null = null;
  sim.on(Finished, (e) => { finished = e.tick; });
  const player = findByName(sim.world, 'player');
  sim.tick(5);
  for (const [x, z, jump] of ROUTE) {
    let jumped = false;
    for (let i = 0; i < 200; i++) {
      const at = sim.world.get(player, Transform)!.position;
      const dx = x - at.x, dz = z - at.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.6) break;
      sim.send(Walk, { x: dx / d, z: dz / d });
      if (jump && !jumped && at.z > -1.4 && sim.world.get(player, CharacterBody)!.grounded) {
        sim.send(Jump, {});
        jumped = true;
      }
      sim.tick(3);
    }
  }
  sim.send(Walk, { x: 0, z: 0 });
  sim.tick(10);
  return finished;
}

describe('the third-person slice', () => {
  it('runs the route round the obstacles, crossing every pad in order', () => {
    const sim = make();
    const tick = play(sim);
    expect(tick).not.toBeNull();
    expect(sim.world.resource(Course)).toEqual({ next: 5, finished: true });
    expect(findByName(sim.world, 'beacon')).not.toBe(0);
    expect(sim.world.get(findByName(sim.world, 'pad-1'), Shape)!.color).toBe(0x40e080);
  });

  it('does not count a pad crossed out of order', () => {
    const sim = make();
    sim.tick(5);
    const player = findByName(sim.world, 'player');
    // Straight to pad 4's side of the course, past the wall's east end: pad 1 is not crossed first.
    for (let i = 0; i < 40; i++) {
      const at = sim.world.get(player, Transform)!.position;
      const dx = 8 - at.x, dz = 8 - at.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.5) break;
      sim.send(Walk, { x: dx / d, z: dz / d });
      sim.tick(3);
    }
    expect(sim.world.resource(Course).next).toBe(1);
  });

  it('repeats exactly: the same commands give the same state hash', () => {
    const a = make();
    const b = make();
    play(a);
    play(b);
    expect(a.hash()).toBe(b.hash());
  });
});
