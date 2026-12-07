import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { createSim, Name, Origin, Parent, Transform, type Entity, type World } from '../core/index.ts';
import { compileOrThrow, Follow, Health, Regen, Tags, Team, standIns, Animator } from './fixtures.ts';
import { loadLevel } from './level.ts';

const PREFABS = {
  'prefabs.kdl': `
prefab "base" {
    health hp=10 max=10
    regen rate=1
    tags "a" "b"
    team "base"
}
prefab "mid" {
    use "base"
    health max=20
    tags "c"
}
prefab "other" {
    team "other"
    animator state="walk"
}
prefab "top" {
    use "mid" "other"
    without "regen"
    health hp=15
}
prefab "lamp-holder" {
    team "holders"
    follow target="lamp"
    child "lamp" {
        follow target="parent" distance=2
        tags "light"
    }
    child "shade" {
        follow target="self"
    }
}
prefab "stray" {
    follow target="nobody"
}
`,
  'levels.kdl': `
level "named" {
    spawn "stray" name="first" {
        follow target="boss"
    }
    spawn "base" name="boss" {
        at 4 0 -2
        facing 90
        health max=200
    }
}
level "grid" {
    spawn "base" count=5 columns=2 spacing=2 {
        at 10 0 0
    }
    spawn "base" count=2 {
        at -5 0 0
    }
}
`,
};

function sim() {
  const content = compileOrThrow(PREFABS);
  return createSim({ content, plugins: [standIns], seed: 7 });
}

describe('prefabs', () => {
  it('applies defaults, then each prefab in use in order, then its own nodes (test 5)', () => {
    const s = sim();
    const e = s.world.instantiate('top');
    expect(s.world.get(e, Health)).toEqual({ hp: 15, max: 20 });
    expect(s.world.get(e, Team)).toEqual({ id: 'other' });
    expect(s.world.get(e, Animator)).toEqual({ state: 'walk' });
  });

  it('applies spawn overrides, then code overrides, on top (test 5)', () => {
    const s = sim();
    loadLevel(s.world, 'named');
    const boss = [...s.world.query(Name)].find((e) => s.world.get(e, Name)!.value === 'boss')!;
    expect(s.world.get(boss, Health)).toEqual({ hp: 10, max: 200 });
    const tr = s.world.get(boss, Transform)!;
    expect(tr.position).toEqual(new Vector3(4, 0, -2));
    expect(tr.rotation.y).toBeCloseTo(Math.SQRT1_2);
    const coded = s.world.instantiate('mid', Health.with({ hp: 1 }));
    expect(s.world.get(coded, Health)).toEqual({ hp: 1, max: 20 });
  });

  it('drops a component with without, and replaces a list whole (test 6)', () => {
    const s = sim();
    const e = s.world.instantiate('top');
    expect(s.world.has(e, Regen)).toBe(false);
    expect(s.world.get(e, Tags)).toEqual({ list: ['c'] });
    expect(s.world.has(s.world.instantiate('mid'), Regen)).toBe(true);
  });

  it('lays a spawn with count and spacing out in a grid centred on its at (E6)', () => {
    const s = sim();
    loadLevel(s.world, 'grid');
    const at = (spawn: number) => [...s.world.query(Origin, Transform)]
      .filter((e) => s.world.get(e, Origin)!.spawn === spawn)
      .map((e) => s.world.get(e, Transform)!.position.toArray());
    expect(at(0)).toEqual([[9, 0, -2], [11, 0, -2], [9, 0, 0], [11, 0, 0], [9, 0, 2]]);
    expect(at(1)).toEqual([[-5, 0, 0], [-5, 0, 0]]);
  });

  it('a prefab from KDL equals the same entity built in code (test 7)', () => {
    const s = sim();
    const fromKdl = s.world.instantiate('mid');
    const inCode = s.world.spawn(
      Health.with({ hp: 10, max: 20 }), Regen.with({ rate: 1 }), Tags.with({ list: ['c'] }), Team.with({ id: 'base' }),
    );
    const components = s.registry.components.filter((c) => c !== Origin);
    const dataOf = (e: Entity) => Object.fromEntries(components.filter((c) => s.world.has(e, c)).map((c) => [c.name, s.world.get(e, c)]));
    expect(dataOf(fromKdl)).toEqual(dataOf(inCode));
    expect(s.world.get(fromKdl, Origin)).toMatchObject({ prefab: 'mid', spawn: -1 });
  });

  it('resolves self, parent, a child and a level name; an unknown name becomes 0 (test 8)', () => {
    const s = sim();
    const holder = s.world.instantiate('lamp-holder');
    const children = [...s.world.query(Parent)].filter((e) => s.world.get(e, Parent)!.entity === holder);
    expect(children).toHaveLength(2);
    const [lamp, shade] = children as [Entity, Entity];
    expect(s.world.get(holder, Follow)!.target).toBe(lamp);
    expect(s.world.get(lamp, Follow)).toEqual({ target: holder, distance: 2 });
    expect(s.world.get(lamp, Tags)).toEqual({ list: ['light'] });
    expect(s.world.get(shade, Follow)!.target).toBe(shade);
    expect(s.world.get(s.world.instantiate('stray'), Follow)!.target).toBe(0);

    loadLevel(s.world, 'named');
    const byName = (n: string) => [...s.world.query(Name)].find((e) => s.world.get(e, Name)!.value === n)!;
    // "first" names "boss", which the file spawns later: the id was reserved first.
    expect(s.world.get(byName('first'), Follow)!.target).toBe(byName('boss'));
  });

  it('queues instantiate inside a system, like spawn', () => {
    const content = compileOrThrow(PREFABS);
    let made: Entity = 0;
    let seen: unknown = 'unset';
    const s = createSim({
      content,
      plugins: [standIns, {
        name: 'spawner',
        systems: [{ name: 'make', stage: 'step', run(world: World) {
          if (world.tick !== 0) return;
          made = world.instantiate('lamp-holder');
          seen = world.get(made, Team);
        } }],
      }],
    });
    s.tick();
    expect(seen).toBeUndefined();
    expect(s.world.get(made, Team)).toEqual({ id: 'holders' });
    expect(s.world.get(made, Follow)!.target).not.toBe(0);
  });

  it('gives each entity a fixed seed from the spawn stream, so the same seed spawns the same seeds', () => {
    const a = sim(); const b = sim();
    expect(a.world.get(a.world.instantiate('base'), Origin)!.seed).toBe(b.world.get(b.world.instantiate('base'), Origin)!.seed);
  });

  it('throws for an unknown prefab, naming the known ones', () => {
    expect(() => sim().world.instantiate('nope')).toThrow(/no prefab "nope".*Known: base/);
  });
});

