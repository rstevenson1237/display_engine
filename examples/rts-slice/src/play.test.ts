// The strategy slice played in Node with the commands the page sends (docs/design/E6-greybox-slices.md section 3).

import { describe, expect, it } from 'vitest';
import { createSim, Transform, type Sim } from 'display-engine/core';
import { findByName, loadLevel } from 'display-engine/content';
import { scenePlugin } from 'display-engine/scene';
import { content } from './content.gen.ts';
import { Arrived, game, MoveOrder, Select, Selected, Unit } from './sim/game.ts';

const make = (): Sim => {
  const sim = createSim({ content, plugins: [scenePlugin, game], seed: 1, tickRate: content.game.tickRate });
  loadLevel(sim.world, 'field');
  return sim;
};

const units = (sim: Sim) => sim.world.query(Unit).entities().slice();

/** Selects every unit, orders them to the marker, and runs until they arrive. Returns the `arrived` event's units. */
function play(sim: Sim): number | null {
  let arrived: number | null = null;
  sim.on(Arrived, (e) => { arrived = e.units; });
  sim.tick(2);
  sim.send(Select, { units: units(sim) });
  sim.tick(1);
  const marker = sim.world.get(findByName(sim.world, 'marker'), Transform)!.position;
  sim.send(MoveOrder, { x: marker.x, z: marker.z });
  for (let i = 0; i < 300 && arrived === null; i++) sim.tick(1);
  return arrived;
}

describe('the strategy slice', () => {
  it('spawns twenty units in a five-wide grid from one spawn line', () => {
    const sim = make();
    const at = units(sim).map((e) => sim.world.get(e, Transform)!.position);
    expect(at).toHaveLength(20);
    expect(new Set(at.map((p) => p.x)).size).toBe(5);
    expect(new Set(at.map((p) => p.z)).size).toBe(4);
  });

  it('moves every selected unit to its slot round the ordered point', () => {
    const sim = make();
    expect(play(sim)).toBe(20);
    const at = units(sim).map((e) => sim.world.get(e, Transform)!.position);
    // A square formation of 20 at 1.2 m: 5 columns and 4 rows round the marker (8, 3).
    for (const p of at) {
      expect(Math.abs(p.x - 8)).toBeLessThanOrEqual(2.4 + 1e-9);
      expect(Math.abs(p.z - 3)).toBeLessThanOrEqual(1.8 + 1e-9);
    }
    expect(new Set(at.map((p) => `${p.x.toFixed(2)},${p.z.toFixed(2)}`)).size).toBe(20);
  });

  it('a new selection replaces the old one, and only selected units move', () => {
    const sim = make();
    const all = units(sim);
    sim.send(Select, { units: all });
    sim.tick(1);
    sim.send(Select, { units: all.slice(0, 3) });
    sim.tick(1);
    expect(sim.world.query(Selected).entities()).toEqual(all.slice(0, 3));
    const before = sim.world.get(all[10]!, Transform)!.position.clone();
    sim.send(MoveOrder, { x: 0, z: 0 });
    sim.tick(30);
    expect(sim.world.get(all[10]!, Transform)!.position).toEqual(before);
    expect(sim.world.get(all[0]!, Transform)!.position.x).toBeLessThan(before.x - 1);
  });

  it('repeats exactly: the same commands give the same state hash', () => {
    const a = make();
    const b = make();
    play(a);
    play(b);
    expect(a.hash()).toBe(b.hash());
  });
});
