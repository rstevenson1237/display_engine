// The game played in Node with the commands the page sends: no browser, the same rules. Run with `npm test`.

import { describe, expect, it } from 'vitest';
import { Transform, type Sim } from 'display-engine/core';
import { findByName } from 'display-engine/content';
import { CharacterBody } from 'display-engine/physics';
import { headlessGame } from './headless.ts';
import { Jump, Walk, Walker } from './sim/game.ts';

/** Walks north for a second, then jumps. */
function play(sim: Sim): void {
  sim.tick(5);
  sim.send(Walk, { x: 0, z: -1 });
  sim.tick(60);
  sim.send(Jump, {});
  sim.tick(30);
  sim.send(Walk, { x: 0, z: 0 });
  sim.tick(30);
}

describe('the game', () => {
  it('walks the player where the commands say, and jumps', async () => {
    const sim = await headlessGame();
    const player = findByName(sim.world, 'player');
    const from = sim.world.get(player, Transform)!.position.clone();
    sim.tick(5);
    sim.send(Walk, { x: 0, z: -1 });
    sim.tick(60);
    const at = sim.world.get(player, Transform)!.position;
    expect(from.z - at.z).toBeGreaterThan(3.5);
    expect(sim.world.get(player, Walker)!.walked).toBeGreaterThan(3.5);
    sim.send(Jump, {});
    sim.tick(10);
    expect(sim.world.get(player, CharacterBody)!.grounded).toBe(false);
  });

  it('repeats exactly: the same commands give the same state hash', async () => {
    const a = await headlessGame();
    const b = await headlessGame();
    play(a);
    play(b);
    expect(a.hash()).toBe(b.hash());
  });
});
