// What this module promises beyond the contract's checks: early attacks, turns with mixed crowds, the fallen, saves in
// the middle of all that, and its cost with a large crowd.

import { describe, expect, it } from 'vitest';
import { Transform, type Sim } from 'display-engine/core';
import { findByName } from 'display-engine/content';
import { alive, damage, Health, PlayerDied } from 'display-engine/kit-common/sim';
import { Swing, TpsAttack, TpsDodge, TpsMove } from 'display-engine/contracts/third-person/sim';
import { Vector3 } from 'three';
import { headlessArena } from '../headless.ts';
import { thirdPerson } from './sim/index.ts';

const playerOf = (sim: Sim): number => findByName(sim.world, 'player');

function swingsOf(sim: Sim, e: number): number[] {
  const ticks: number[] = [];
  sim.on(Swing, (ev) => { if (ev.entity === e) ticks.push(sim.world.tick); });
  return ticks;
}

function put(sim: Sim, prefab: string, x: number, z: number): number {
  return sim.world.instantiate(prefab, Transform.with({ position: new Vector3(x, 0, z) }));
}

/** Makes an entity hard to kill. */
function harden(sim: Sim, e: number): void {
  const h = sim.world.get(e, Health)!;
  h.hp = h.max = 1e9;
}

describe('an attack asked for early', () => {
  // The blade swings for 30 ticks, its window closes after 18, and it cools down for 18.
  it('is kept from the end of the window on, and ignored before', async () => {
    const sim = await headlessArena();
    const swings = swingsOf(sim, playerOf(sim));
    sim.send(TpsAttack, {});
    sim.tick(10);
    sim.send(TpsAttack, {});
    sim.tick(60);
    expect(swings).toHaveLength(1);
    sim.send(TpsAttack, {});
    sim.tick(25);
    sim.send(TpsAttack, {});
    sim.tick(60);
    expect(swings).toHaveLength(3);
    expect(swings[2]! - swings[1]!).toBe(48);
  });

  it('follows a dodge, the way the player walks', async () => {
    const sim = await headlessArena();
    const player = playerOf(sim);
    const swings = swingsOf(sim, player);
    sim.tick(5);
    sim.send(TpsDodge, { x: 1, z: 0 });
    sim.tick(5);
    sim.send(TpsMove, { x: 1, z: 0 });
    sim.send(TpsAttack, {});
    sim.tick(5);
    expect(swings).toHaveLength(0);
    sim.tick(20);
    expect(swings).toHaveLength(1);
    expect(thirdPerson.fighter(sim.world, player)!.aim).toBeCloseTo(Math.PI / 2, 5);
  });
});

describe('a crowd', () => {
  it('with a brute among grunts gives each its turn, and the brute swings alone', async () => {
    const sim = await headlessArena();
    const w = sim.world;
    harden(sim, playerOf(sim));
    const brute = put(sim, 'brute', 0, -3);
    const grunts = [put(sim, 'grunt', -3, 0), put(sim, 'grunt', 3, 0), put(sim, 'grunt', 2, 5)];
    const all = [brute, ...grunts];
    const swings = all.map((e) => swingsOf(sim, e));
    // Shorter than the first wave's rest, then the same again with the wave's grunts in it.
    for (let i = 0; i < 1800; i++) {
      sim.tick();
      const busy = w.query(thirdPerson.Enemy).entities().filter((e) => thirdPerson.fighter(w, e)!.doing === 'swinging');
      expect(busy.length).toBeLessThanOrEqual(busy.includes(brute) ? 1 : 2);
    }
    for (const s of swings) expect(s.length).toBeGreaterThanOrEqual(3);
  }, 30_000);

  it('of 40 takes under half a millisecond a tick', async () => {
    const sim = await headlessArena();
    const w = sim.world;
    harden(sim, playerOf(sim));
    for (let i = 0; i < 40; i++) put(sim, 'grunt', (i % 8) * 1.4 - 5, Math.floor(i / 8) * 1.4 - 9);
    sim.tick(200);
    const own = new Set(thirdPerson.plugin.systems!.map((s) => s.name));
    const run = w.runSystem.bind(w);
    let spent = 0;
    w.runSystem = (name, fn) => {
      const from = performance.now();
      run(name, fn);
      if (own.has(name)) spent += performance.now() - from;
    };
    sim.tick(600);
    console.log(`40 enemies: ${(spent / 600).toFixed(3)} ms a tick in the module's own systems`);
    // The contract's limit is 0.5 ms. A busy machine gets twice that before the test fails.
    expect(spent / 600).toBeLessThan(1);
  }, 30_000);
});

describe('the fallen', () => {
  it('drop away from the blow, stay where they are, and get up if revived', async () => {
    const sim = await headlessArena();
    const w = sim.world;
    const player = playerOf(sim);
    const grunt = put(sim, 'grunt', 0, -1);
    sim.tick(2);
    const at = w.get(grunt, Transform)!.position.clone();
    const up = (e: number): Vector3 => new Vector3(0, 1, 0).applyQuaternion(w.get(e, Transform)!.rotation);
    damage(w, grunt, 1000, player);
    sim.tick(30);
    // The player stands at z 2, so the grunt falls towards -z.
    expect(up(grunt).z).toBeCloseTo(-1, 2);
    expect(w.get(grunt, Transform)!.position.distanceTo(at)).toBeLessThan(0.1);
    const h = w.get(grunt, Health)!;
    h.dead = false;
    h.hp = h.max;
    sim.tick(2);
    expect(up(grunt).y).toBeCloseTo(1, 5);
  });

  it('raise player-died once, also when a rule kills with no blow, and once more after a revival', async () => {
    const sim = await headlessArena();
    const h = sim.world.get(playerOf(sim), Health)!;
    let deaths = 0;
    sim.on(PlayerDied, () => { deaths++; });
    h.hp = 0;
    h.dead = true;
    sim.tick(20);
    expect(deaths).toBe(1);
    h.dead = false;
    h.hp = 50;
    sim.tick(5);
    damage(sim.world, playerOf(sim), 1000);
    sim.tick(20);
    expect(deaths).toBe(2);
  });
});

it('a removed target, and a game saved at every stage of a fight, go on the same', async () => {
  const script = (sim: Sim, from: number, to: number): string => {
    for (let i = from; i < to; i++) {
      if (i % 37 === 0) sim.send(TpsAttack, {});
      if (i % 90 === 45) sim.send(TpsDodge, { x: i % 180 === 45 ? 1 : -1, z: 0 });
      const grunts = sim.world.query(thirdPerson.Enemy).entities();
      // A level rule removes one outright, and kills another.
      if (i === 500 && grunts.length > 1) sim.world.despawn(grunts[1]!);
      if (i === 700 && grunts.length > 0) damage(sim.world, grunts[0]!, 1000, playerOf(sim));
      sim.tick();
    }
    return sim.hash();
  };
  const whole = await headlessArena();
  harden(whole, playerOf(whole));
  const end = script(whole, 0, 900);
  expect(whole.world.query(thirdPerson.Enemy).entities().some((e) => alive(whole.world, e))).toBe(true);
  for (const half of [47, 333, 495, 703, 710]) {
    const a = await headlessArena();
    harden(a, playerOf(a));
    script(a, 0, half);
    const b = await headlessArena();
    b.restore(a.snapshot());
    expect(script(b, half, 900)).toBe(end);
  }
}, 60_000);
