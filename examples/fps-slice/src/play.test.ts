// The first-person slice played in Node with the commands the page sends (docs/design/E6-greybox-slices.md section 3).

import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { createSim, Transform, type Sim } from 'display-engine/core';
import { findByName, loadLevel } from 'display-engine/content';
import { scenePlugin } from 'display-engine/scene';
import { physicsPlugin } from 'display-engine/physics';
import { content } from './content.gen.ts';
import { Cleared, Fire, game, Shooter, Target, Walk } from './sim/game.ts';

const physics = await physicsPlugin();
const make = (): Sim => {
  const sim = createSim({ content, plugins: [scenePlugin, physics, game], seed: 1, tickRate: content.game.tickRate });
  loadLevel(sim.world, 'range');
  return sim;
};

const TARGETS = ['target-1', 'target-2', 'target-3', 'target-4', 'target-5', 'tough'];

/** The aim from the player's eye to the middle of a target, as a `fire` command. */
function aimAt(sim: Sim, name: string): { yaw: number; pitch: number } {
  const w = sim.world;
  const player = findByName(w, 'player');
  const eye = w.get(player, Transform)!.position.clone();
  eye.y += w.get(player, Shooter)!.eyeHeight;
  const e = findByName(w, name);
  const at = w.get(e, Transform)!.position.clone();
  at.y += 0.45; // half a target's height; both kinds are about a metre or less
  const d = new Vector3().subVectors(at, eye);
  return { yaw: Math.atan2(-d.x, -d.z), pitch: Math.atan2(d.y, Math.hypot(d.x, d.z)) };
}

/** Walks in, then shoots every target until each is down. Returns the shots fired when `cleared` came. */
function play(sim: Sim): number | null {
  let cleared: number | null = null;
  sim.on(Cleared, (e) => { cleared = e.shots; });
  sim.tick(10);
  sim.send(Walk, { x: 0, z: -1 });
  sim.tick(120);
  sim.send(Walk, { x: 0, z: 0 });
  sim.tick(10);
  for (const name of TARGETS) {
    for (let i = 0; i < 5 && sim.world.isAlive(findByName(sim.world, name)); i++) {
      sim.send(Fire, aimAt(sim, name));
      sim.tick(8);
    }
  }
  sim.tick(2);
  return cleared;
}

describe('the first-person slice', () => {
  it('is out of reach of the targets at the start', () => {
    const sim = make();
    sim.tick(5);
    sim.send(Fire, aimAt(sim, 'target-2'));
    sim.tick(2);
    expect(sim.world.get(findByName(sim.world, 'target-2'), Target)!.taken).toBe(0);
  });

  it('walks in and shoots every target, clearing the range and raising the beacon', () => {
    const sim = make();
    const shots = play(sim);
    expect(shots).toBe(8);
    expect(sim.world.query(Target).entities()).toHaveLength(0);
    expect(findByName(sim.world, 'beacon')).not.toBe(0);
  });

  it('repeats exactly: the same commands give the same state hash', () => {
    const a = make();
    const b = make();
    play(a);
    play(b);
    expect(a.hash()).toBe(b.hash());
  });
});
