import { describe, expect, it } from 'vitest';
import { createSim } from './sim.ts';
import { defineComponent, defineResource, t } from './schema.ts';
import { defineSystem, type System } from './schedule.ts';
import { indexOf } from './entity.ts';
import { Name, Parent } from './components.ts';
import { Random } from './random.ts';

const Health = defineComponent('Health', { hp: t.num(100).state(), max: t.num(100) });
const Regen = defineComponent('Regen', { rate: t.num(1) });
const Dead = defineComponent('Dead', {});

function makeSim(systems: System[] = []) {
  return createSim({ plugins: [{ name: 'test', components: [Health, Regen, Dead], systems }] });
}

describe('entities and components', () => {
  it('spawn with defaults and overrides, get, need and has', () => {
    const { world } = makeSim();
    const e = world.spawn(Health.with({ hp: 60 }), Regen);
    expect(world.get(e, Health)).toEqual({ hp: 60, max: 100 });
    expect(world.has(e, Regen)).toBe(true);
    expect(world.has(e, Dead)).toBe(false);
    expect(world.get(e, Dead)).toBeUndefined();
    expect(() => world.need(e, Dead)).toThrow(`entity ${e} has no Dead`);
    world.despawn(e);
    expect(world.get(e, Health)).toBeUndefined();
    expect(() => world.need(e, Health)).toThrow(/is not alive/);
  });

  it('replace a component that is added twice, and ignore removing a missing one', () => {
    const { world } = makeSim();
    const e = world.spawn(Health);
    world.add(e, Health, { hp: 5 });
    expect(world.need(e, Health).hp).toBe(5);
    world.remove(e, Regen);
    world.remove(e, Health);
    expect(world.has(e, Health)).toBe(false);
  });

  it('refuse a component no plugin registered', () => {
    const { world } = makeSim();
    const Stray = defineComponent('Stray', {});
    expect(() => world.spawn(Stray)).toThrow(/Stray is not registered/);
  });
});

describe('queries', () => {
  it('are cached', () => {
    const { world } = makeSim();
    expect(world.query(Health, Regen)).toBe(world.query(Regen, Health));
    expect(world.query(Health).without(Dead)).toBe(world.query(Health).without(Dead));
  });

  it('visit entities in ascending index order after 1,000 mixed spawns and despawns (7.1 test 3)', () => {
    const { world } = makeSim();
    const q = world.query(Health);
    const qw = world.query(Health).without(Dead);
    const r = new Random(3);
    const alive: number[] = [];
    for (let i = 0; i < 1000; i++) {
      if (alive.length > 0 && r.chance(0.4)) {
        const k = Math.floor(r.next() * alive.length);
        world.despawn(alive[k]!);
        alive.splice(k, 1);
      } else {
        alive.push(r.chance(0.2) ? world.spawn(Health, Dead) : world.spawn(Health));
      }
    }
    const order = [...q].map(indexOf);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(new Set([...q])).toEqual(new Set(alive));
    expect([...qw].every((e) => !world.has(e, Dead))).toBe(true);
    expect(qw.size + [...q].filter((e) => world.has(e, Dead)).length).toBe(q.size);
  });

  it('pick up entities that existed before the query was made', () => {
    const { world } = makeSim();
    const a = world.spawn(Health);
    world.spawn(Regen);
    const b = world.spawn(Health, Regen);
    expect([...world.query(Health)]).toEqual([a, b]);
    expect(world.query(Health, Regen).first()).toBe(b);
  });
});

describe('when a change takes effect', () => {
  it('queues changes inside a system and applies them when it returns (7.1 test 4)', () => {
    const seen: unknown[] = [];
    const sim = makeSim([defineSystem({
      name: 'probe',
      stage: 'step',
      run(world) {
        const target = world.query(Health).first();
        world.add(target, Regen, { rate: 3 });
        seen.push(world.has(target, Regen));
        const fresh = world.spawn(Health);
        seen.push(world.isAlive(fresh), world.get(fresh, Health), world.query(Health).size);
        world.need(target, Health).hp = 1; // a field write is immediate
        seen.push(world.need(target, Health).hp);
      },
    })]);
    const e = sim.world.spawn(Health);
    sim.world.add(e, Dead);
    expect(sim.world.has(e, Dead)).toBe(true); // outside a system: at once
    sim.tick();
    expect(seen).toEqual([false, true, undefined, 1, 1]);
    expect(sim.world.need(e, Regen).rate).toBe(3);
    expect(sim.world.query(Health).size).toBe(2);
  });

  it('applies queued changes in the order they were called', () => {
    const sim = makeSim([defineSystem({
      name: 'order',
      stage: 'step',
      run(world) {
        const e = world.query(Health).first();
        world.add(e, Regen, { rate: 1 });
        world.remove(e, Regen);
        world.add(e, Regen, { rate: 2 });
        world.despawn(e);
        world.add(e, Dead); // the entity is gone by the time this applies
      },
    })]);
    const e = sim.world.spawn(Health);
    const log: string[] = [];
    sim.world.onAdd(Regen, (_, d) => log.push(`add ${d.rate}`));
    sim.world.onRemove(Regen, (_, d) => log.push(`remove ${d.rate}`));
    sim.tick();
    expect(log).toEqual(['add 1', 'remove 1', 'add 2', 'remove 2']);
    expect(sim.world.isAlive(e)).toBe(false);
  });
});

describe('hooks and despawning', () => {
  it('call add hooks after attaching and remove hooks before dropping, children before parents (7.1 test 5)', () => {
    const { world } = makeSim();
    const log: string[] = [];
    world.onAdd(Health, (e, d) => log.push(`add Health ${e} ${world.get(e, Health) === d}`));
    world.onRemove(Health, (e) => log.push(`remove Health ${e} ${world.has(e, Health)}`));
    world.onRemove(Regen, (e) => log.push(`remove Regen ${e}`));
    world.onRemove(Parent, (e) => log.push(`remove Parent ${e}`));
    const root = world.spawn(Health, Regen);
    const c2 = world.spawn(Health);
    const c1 = world.spawn(Health);
    world.add(c2, Parent, { entity: root });
    world.add(c1, Parent, { entity: root });
    const grandchild = world.spawn(Health, Parent.with({ entity: c2 }));
    log.length = 0;
    world.despawn(root);
    // Children in ascending index order: c2 (index 2) with its own child first, then c1 (index 3), then root.
    // Components drop in registration order: core's Parent before the test plugin's Health and Regen.
    expect(log).toEqual([
      `remove Parent ${grandchild}`, `remove Health ${grandchild} true`,
      `remove Parent ${c2}`, `remove Health ${c2} true`,
      `remove Parent ${c1}`, `remove Health ${c1} true`,
      `remove Health ${root} true`, `remove Regen ${root}`,
    ]);
    expect(world.count).toBe(0);
  });

  it('stop calling a hook once unsubscribed', () => {
    const { world } = makeSim();
    let n = 0;
    const stop = world.onAdd(Health, () => n++);
    world.spawn(Health);
    stop();
    world.spawn(Health);
    expect(n).toBe(1);
  });

  it('throw on a Parent cycle', () => {
    const { world } = makeSim();
    const a = world.spawn(Name.with({ value: 'a' }));
    const b = world.spawn(Parent.with({ entity: a }));
    expect(() => world.add(a, Parent, { entity: b })).toThrow(/cycle/);
  });

  it('leave nothing behind after many spawns and despawns', () => {
    const { world } = makeSim();
    const q = world.query(Health, Regen);
    for (let round = 0; round < 5; round++) {
      const made = Array.from({ length: 200 }, () => world.spawn(Health, Regen));
      for (const e of made) world.despawn(e);
    }
    expect(world.count).toBe(0);
    expect(q.size).toBe(0);
    for (const store of world.stores) {
      expect(store.count).toBe(0);
      expect(store.data.every((d) => d === undefined)).toBe(true);
    }
  });
});

describe('resources and locks', () => {
  it('give each world its own resource value', () => {
    const Score = defineResource('Score', { kills: t.int().state() });
    const a = createSim({ plugins: [{ name: 's', resources: [Score] }] });
    const b = createSim({ plugins: [{ name: 's', resources: [Score] }] });
    a.world.resource(Score).kills = 4;
    expect(b.world.resource(Score).kills).toBe(0);
    expect(() => makeSim().world.resource(Score)).toThrow(/not registered/);
  });

  it('refuse world changes from inside a locked caller', () => {
    const { world } = makeSim();
    world.locked('a test listener', () => {
      expect(() => world.spawn(Health)).toThrow('cannot spawn from a test listener: it must not change the world');
    });
  });
});
