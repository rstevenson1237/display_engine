import { describe, expect, it } from 'vitest';
import { Quaternion, Vector2, Vector3 } from 'three';
import { createSim, Transform, type Sim } from '../core/index.ts';
import { scenePlugin, Shape } from '../scene/index.ts';
import { Collider, physicsContent, physicsPlugin } from '../physics/index.ts';
import { NavAgent, NavGridArea, navPlugin, setGoal } from '../nav/index.ts';
import {
  action, aiPlugin, Behaviour, Brain, condition, defineBehaviour, defineMachine, Hearing, Heard, invert, Lost, makeNoise,
  Noticeable, selector, sequence, Sight, Spotted, Steering,
} from './index.ts';

const nav = await navPlugin();
const physics = await physicsPlugin();
const UP = new Vector3(0, 1, 0);

describe('steering', () => {
  it('keeps two agents walking at each other apart', () => {
    const sim = createSim({ plugins: [scenePlugin, physicsContent, nav, aiPlugin()], seed: 1 });
    const w = sim.world;
    w.spawn(Transform, NavGridArea.with({ size: new Vector2(20, 20) }));
    const a = w.spawn(Transform.with({ position: new Vector3(-4, 0, 0.01) }), NavAgent.with({ mode: 'flow' }), Steering);
    const b = w.spawn(Transform.with({ position: new Vector3(4, 0, -0.01) }), NavAgent.with({ mode: 'flow' }), Steering);
    setGoal(w, a, new Vector3(6, 0, 0));
    setGoal(w, b, new Vector3(-6, 0, 0));
    let closest = Infinity;
    for (let t = 0; t < 300; t++) {
      sim.tick();
      closest = Math.min(closest, w.get(a, Transform)!.position.distanceTo(w.get(b, Transform)!.position));
    }
    expect(closest).toBeGreaterThan(0.5);
    expect(w.get(a, NavAgent)!.arrived).toBe(true);
    expect(w.get(b, NavAgent)!.arrived).toBe(true);
  });
});

describe('state machines', () => {
  it('enter, tick and exit in order, and change state from a tick', () => {
    const log: string[] = [];
    const machine = defineMachine('door', {
      initial: 'shut',
      states: {
        shut: { enter: () => { log.push('enter shut'); }, tick: (c) => (c.ticks >= 2 ? 'open' : undefined), exit: () => { log.push('exit shut'); } },
        open: { enter: (c) => { log.push(`enter open at ${c.world.tick}`); } },
      },
    });
    const sim = createSim({ plugins: [{ name: 'test', components: [Brain], systems: [machine] }], seed: 1 });
    const e = sim.world.spawn(Brain.with({ machine: 'door' }));
    sim.tick(5);
    expect(log).toEqual(['enter shut', 'exit shut', 'enter open at 2']);
    expect(sim.world.get(e, Brain)).toMatchObject({ state: 'open', since: 2 });
  });

  it('throws on an unknown state, naming the machine', () => {
    const machine = defineMachine('bad', { initial: 'a', states: { a: { tick: () => 'nowhere' } } });
    const sim = createSim({ plugins: [{ name: 'test', components: [Brain], systems: [machine] }], seed: 1 });
    sim.world.spawn(Brain.with({ machine: 'bad' }));
    expect(() => sim.tick()).toThrow(/machine "bad" has no state "nowhere"/);
  });
});

describe('behaviour trees', () => {
  it('runs the first branch whose condition holds, from the root, every tick', () => {
    const alarm = { on: false };
    const tree = defineBehaviour('guard', selector(
      sequence(condition('alarm', () => alarm.on), action('chase', () => 'running')),
      sequence(invert(condition('alarm', () => alarm.on)), action('patrol', () => 'success')),
    ));
    const sim = createSim({ plugins: [{ name: 'test', components: [Behaviour], systems: [tree] }], seed: 1 });
    const e = sim.world.spawn(Behaviour.with({ tree: 'guard' }));
    sim.tick();
    expect(sim.world.get(e, Behaviour)).toMatchObject({ leaf: 'patrol', status: 'success' });
    alarm.on = true;
    sim.tick();
    expect(sim.world.get(e, Behaviour)).toMatchObject({ leaf: 'chase', status: 'running' });
  });
});

function watcher(physicsOn: boolean): { sim: Sim; eye: number; spotted: number[]; lost: number[] } {
  const plugins = physicsOn ? [scenePlugin, physics, nav, aiPlugin()] : [scenePlugin, physicsContent, nav, aiPlugin()];
  const sim = createSim({ plugins, seed: 1 });
  const w = sim.world;
  w.spawn(Transform, NavGridArea.with({ size: new Vector2(30, 30) }));
  // The watcher at the origin, facing +x.
  const eye = w.spawn(Transform.with({ position: new Vector3(0, 0, 0), rotation: new Quaternion().setFromAxisAngle(UP, Math.PI / 2) }),
    Sight.with({ range: 10, every: 1 }));
  // A wall at x = 5 from z = 2 to z = 8.
  w.spawn(Transform.with({ position: new Vector3(5, 0, 5) }), Shape.with({ kind: 'box', size: new Vector3(0.4, 3, 6) }), Collider);
  const spotted: number[] = [], lost: number[] = [];
  sim.on(Spotted, (s) => spotted.push(s.target));
  sim.on(Lost, (s) => lost.push(s.target));
  return { sim, eye, spotted, lost };
}

describe('sight', () => {
  for (const physicsOn of [true, false]) {
    it(`sees in front, not behind, not past its range, not through a wall (${physicsOn ? 'physics' : 'grid'})`, () => {
      const { sim, spotted, lost } = watcher(physicsOn);
      const w = sim.world;
      const front = w.spawn(Transform.with({ position: new Vector3(6, 0, 0) }), Noticeable);
      const behind = w.spawn(Transform.with({ position: new Vector3(-3, 0, 0) }), Noticeable);
      const far = w.spawn(Transform.with({ position: new Vector3(14, 0, 0) }), Noticeable);
      const hidden = w.spawn(Transform.with({ position: new Vector3(8, 0, 5) }), Noticeable);
      sim.tick(2);
      expect(spotted).toEqual([front]);
      expect(spotted).not.toContain(behind);
      expect(spotted).not.toContain(far);
      expect(spotted).not.toContain(hidden);
      w.get(front, Transform)!.position.set(-6, 0, 0);
      sim.tick(2);
      expect(lost).toEqual([front]);
    });
  }
});

describe('hearing', () => {
  it('hears a noise within both its range and the noise loudness', () => {
    // Three noises in tick 1, from sources 7, 8 and 9: in range and loud enough, too quiet, and too far.
    const noises = {
      name: 'noises',
      systems: [{
        name: 'noises', stage: 'before' as const,
        run(world: Sim['world']) {
          if (world.tick !== 1) return;
          makeNoise(world, new Vector3(8, 0, 0), 20, 7);
          makeNoise(world, new Vector3(4, 0, 0), 3, 8);
          makeNoise(world, new Vector3(12, 0, 0), 20, 9);
        },
      }],
    };
    const sim = createSim({ plugins: [scenePlugin, physicsContent, nav, aiPlugin(), noises], seed: 1 });
    const ear = sim.world.spawn(Transform, Hearing.with({ range: 10 }));
    const heard: number[] = [];
    sim.on(Heard, (h) => heard.push(h.source));
    sim.tick(2);
    expect(heard).toEqual([7]);
    expect(sim.world.get(ear, Hearing)!.heardAt.toArray()).toEqual([8, 0, 0]);
  });
});
