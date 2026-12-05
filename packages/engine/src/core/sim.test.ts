import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { createSim, type Sim } from './sim.ts';
import { defineCommand, defineComponent, defineEvent, defineResource, t } from './schema.ts';
import { defineSystem, type System } from './schedule.ts';
import { Transform } from './components.ts';
import { type Plugin } from './plugin.ts';
import { type Snapshot } from './snapshot.ts';

// A small game that spawns and despawns entities, uses random numbers, raises events and takes commands.
const Mover = defineComponent('Mover', { velocity: t.vec3().state() });
const Life = defineComponent('Life', { ticks: t.int(10).state(), born: t.int().state() });
const Died = defineEvent('died', { entity: t.entity(), age: t.int(), at: t.vec3() });
const SpawnMany = defineCommand('spawn-many', { count: t.int(1), at: t.vec3() });
const Kick = defineCommand('kick', { target: t.entity() });
const Tally = defineResource('Tally', { spawned: t.int().state(), died: t.int().state(), heardEarly: t.int().state(), x: t.num().state() });

function spawnOne(w: Sim['world'], at: Vector3): void {
  const r = w.stream('spawn');
  w.spawn(
    Transform.with({ position: new Vector3(at.x + r.range(-1, 1), at.y, at.z + r.range(-1, 1)) }),
    Mover.with({ velocity: new Vector3(r.range(-2, 2), 0, r.range(-2, 2)) }),
    Life.with({ ticks: r.int(5, 60), born: w.tick }),
  );
  w.resource(Tally).spawned++;
}

const systems: System[] = [
  defineSystem({
    name: 'commanded-spawns', stage: 'before',
    run(w) { for (const c of w.commands(SpawnMany)) for (let i = 0; i < c.data.count; i++) spawnOne(w, c.data.at); },
  }),
  defineSystem({
    name: 'wild-spawns', stage: 'before',
    run(w) { if (w.random() < 0.3) spawnOne(w, new Vector3(w.random() * 10, 0, 0)); },
  }),
  defineSystem({ name: 'hear-early', stage: 'step', run(w) { w.resource(Tally).heardEarly += w.events(Died).length; } }),
  defineSystem({
    name: 'move', stage: 'step',
    run(w, dt) {
      for (const e of w.query(Transform, Mover)) w.need(e, Transform).position.addScaledVector(w.need(e, Mover).velocity, dt);
    },
  }),
  defineSystem({
    name: 'age', stage: 'step', after: ['move'],
    run(w) {
      for (const e of w.query(Life)) {
        const life = w.need(e, Life);
        if (--life.ticks <= 0) {
          w.emit(Died, { entity: e, age: w.tick - life.born, at: w.need(e, Transform).position });
          w.despawn(e);
        }
      }
    },
  }),
  defineSystem({
    name: 'kick', stage: 'step',
    run(w) { for (const c of w.commands(Kick)) if (w.isAlive(c.data.target)) w.despawn(c.data.target); },
  }),
  defineSystem({
    name: 'tally', stage: 'after',
    run(w) { for (const ev of w.events(Died)) { w.resource(Tally).died++; w.resource(Tally).x += ev.at.x; } },
  }),
];

const game: Plugin = { name: 'game', components: [Mover, Life], events: [Died], commands: [SpawnMany, Kick], resources: [Tally], systems };

/** Commands that depend only on the tick and the world, so a restored sim sends the same ones. */
function drive(sim: Sim): void {
  const tick = sim.world.tick;
  if (tick % 37 === 0) sim.send(SpawnMany, { count: 1 + (tick % 5), at: new Vector3(tick % 7, 0, 0) }, { player: tick % 2 });
  if (tick % 53 === 0) sim.send(Kick, { target: sim.world.query(Life).first() }, { player: 1 });
}

function run(sim: Sim, from: number, to: number): void {
  for (let tick = from; tick < to; tick++) {
    drive(sim);
    sim.tick();
  }
}

describe('repeatability', () => {
  it('two sims with the same seed and recording have equal hashes after 1,000 ticks (7.1 test 10)', () => {
    const a = createSim({ plugins: [game], seed: 1234 });
    run(a, 0, 1000);
    const b = createSim({ plugins: [game], seed: 1234 });
    b.replay(a.recording());
    b.tick(1000);
    expect(b.hash()).toBe(a.hash());
    expect(a.world.resource(Tally).died).toBeGreaterThan(50);
    const diedBy1000 = a.world.resource(Tally).died;
    a.tick(); // the early reader runs before the source, so it hears tick 999's deaths in tick 1000
    expect(a.world.resource(Tally).heardEarly).toBe(diedBy1000);
    const c = createSim({ plugins: [game], seed: 1235 });
    run(c, 0, 1000);
    expect(c.hash()).not.toBe(a.hash());
  });

  it('save at tick 400, restore into a new sim, run to 1,000: the hash equals the unbroken run (7.1 test 11)', () => {
    const unbroken = createSim({ plugins: [game], seed: 99 });
    run(unbroken, 0, 1000);

    const first = createSim({ plugins: [game], seed: 99 });
    run(first, 0, 400);
    const saved = JSON.parse(JSON.stringify(first.snapshot())) as Snapshot;
    expect(saved.tick).toBe(400);
    expect(saved.events.kept.length + saved.components.Life!.length).toBeGreaterThan(0);

    const second = createSim({ plugins: [game], seed: 99 });
    second.restore(saved);
    expect(second.hash()).toBe(first.hash());
    run(second, 400, 1000);
    expect(second.hash()).toBe(unbroken.hash());
  });

  it('keeps the promise with a command still waiting at the save', () => {
    const make = () => createSim({ plugins: [game], seed: 5 });
    const unbroken = make();
    const first = make();
    for (const sim of [unbroken, first]) { sim.tick(10); sim.send(SpawnMany, { count: 3 }); }
    const second = make();
    second.restore(first.snapshot());
    unbroken.tick(50);
    second.tick(50);
    expect(second.hash()).toBe(unbroken.hash());
  });

  it('restores over a running world, calling remove hooks then add hooks in entity order', () => {
    const sim = createSim({ plugins: [game], seed: 3 });
    run(sim, 0, 100);
    const snap = sim.snapshot();
    const hashAt100 = sim.hash();
    run(sim, 100, 150);
    const log: string[] = [];
    sim.world.onRemove(Life, () => log.push('remove'));
    let last = 0;
    let ordered = true;
    sim.world.onAdd(Life, (e) => { log.push('add'); if ((e & 0xfffff) < last) ordered = false; last = e & 0xfffff; });
    sim.restore(snap);
    expect(log.indexOf('add')).toBeGreaterThan(log.lastIndexOf('remove'));
    expect(ordered).toBe(true);
    expect(sim.hash()).toBe(hashAt100);
  });

  it('refuses a snapshot from other content or format, and a save holding NaN', () => {
    const a = createSim({ plugins: [game], content: { hash: 'aaa' } });
    const b = createSim({ plugins: [game], content: { hash: 'bbb' } });
    expect(() => b.restore(a.snapshot())).toThrow(/made with content aaa/);
    expect(() => a.restore({ ...a.snapshot(), format: 0 })).toThrow(/format 0/);
    const e = a.world.spawn(Mover);
    a.world.need(e, Mover).velocity.x = Number.NaN;
    expect(() => a.snapshot()).toThrow(`entity ${e} Mover.velocity.x`);
  });

  it('saves and loads plugin state', () => {
    const box = { value: 0 };
    const plugin: Plugin = { name: 'extra', save: () => ({ value: box.value }), load: (_, d) => { box.value = (d as { value: number }).value; } };
    const sim = createSim({ plugins: [plugin] });
    box.value = 7;
    const snap = sim.snapshot();
    box.value = 1;
    sim.restore(snap);
    expect(box.value).toBe(7);
  });
});

describe('random streams', () => {
  it('adding a world.random() call to system A does not change the numbers system B draws (7.1 test 9)', () => {
    const drawn = (extra: boolean): number[] => {
      const out: number[] = [];
      const sim = createSim({
        seed: 77,
        plugins: [{
          name: 'p',
          systems: [
            defineSystem({ name: 'a', stage: 'step', run: (w) => { w.random(); if (extra) { w.random(); w.random(); } } }),
            defineSystem({ name: 'b', stage: 'step', run: (w) => { out.push(w.random()); } }),
          ],
        }],
      });
      sim.tick(20);
      return out;
    };
    expect(drawn(true)).toEqual(drawn(false));
  });
});

describe('speed', () => {
  it('with 10,000 entities and 20 queries, one tick costs under 1 ms in Node (7.1 test 14)', () => {
    const components = Array.from({ length: 20 }, (_, i) => defineComponent(`C${i}`, { v: t.num().state() }));
    const counts = new Array<number>(20).fill(0);
    const systems = components.map((c, i) => defineSystem({
      name: `s${i}`,
      stage: 'step',
      run(w) {
        let n = 0;
        for (const _ of w.query(c, components[(i + 1) % 20]!)) n++;
        counts[i] = n;
      },
    }));
    const sim = createSim({ plugins: [{ name: 'bench', components, systems }] });
    for (let e = 0; e < 10_000; e++) {
      sim.world.spawn(...components.filter((_, i) => (e + i) % 3 !== 0));
    }
    sim.tick(50); // warm up
    const samples: number[] = [];
    for (let round = 0; round < 10; round++) {
      const start = performance.now();
      sim.tick(20);
      samples.push((performance.now() - start) / 20);
    }
    samples.sort((a, b) => a - b);
    const median = samples[5]!;
    expect(counts.every((n) => n > 3000)).toBe(true);
    expect(median, `ms per tick: ${samples.map((s) => s.toFixed(3)).join(' ')}`).toBeLessThan(1);
  });
});
