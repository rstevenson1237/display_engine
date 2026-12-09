import { describe, expect, it } from 'vitest';
import { createSim, Transform } from 'display-engine/core';
import { findByName, loadLevel } from 'display-engine/content';
import { scenePlugin } from 'display-engine/scene';
import { CharacterBody, physicsOf, physicsPlugin } from 'display-engine/physics';
import { audioContent } from 'display-engine/audio';
import { content } from './content.gen.ts';
import { game } from './sim/game.ts';

const physics = await physicsPlugin();
const make = () => createSim({ content, plugins: [scenePlugin, physics, audioContent, game], seed: 1, tickRate: content.game.tickRate });

describe('the physics room', () => {
  it('stands the player on the floor and settles the crates', () => {
    const sim = make();
    loadLevel(sim.world, 'room');
    sim.tick(60);
    const player = findByName(sim.world, 'player');
    expect(sim.world.get(player, CharacterBody)!.grounded).toBe(true);
    expect(physicsOf(sim.world).bodies).toBe(17);
    expect(sim.world.get(player, Transform)!.position.y).toBeCloseTo(0, 2);
    for (let i = 1; i <= 4; i++) {
      const at = sim.world.get(findByName(sim.world, `crate-${i}`), Transform)!.position;
      expect(at.y).toBeCloseTo((i - 1) * 0.5, 1);
    }
  });
});
