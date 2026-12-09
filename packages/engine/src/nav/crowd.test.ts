// The E10 acceptance in Node (docs/design/E10-navigation-and-ai.md section 6): 200 flow agents pass a 2 m gap and
// all arrive within the tick budget, the run repeats exactly, and a run saved halfway and restored ends the same.

import { describe, expect, it } from 'vitest';
import { Vector2, Vector3 } from 'three';
import { createSim, Transform, type Sim } from '../core/index.ts';
import { scenePlugin, Shape } from '../scene/index.ts';
import { Collider, physicsContent } from '../physics/index.ts';
import { aiPlugin, Steering } from '../ai/index.ts';
import { NavAgent, NavArrived, NavGridArea, NavObstacle, navOf, navPlugin, setGoal } from './index.ts';

const nav = await navPlugin();
const GOAL = new Vector3(0, 0, 16);
const COUNT = 200;

function crowd(): Sim {
  const sim = createSim({ plugins: [scenePlugin, physicsContent, nav, aiPlugin()], seed: 1 });
  const w = sim.world;
  w.spawn(Transform, NavGridArea.with({ size: new Vector2(40, 64), cell: 0.5, radius: 0.3 }));
  // A wall across z = 0 with a 2 m gap in the middle: two boxes, each 19 m long.
  for (const x of [-10.5, 10.5]) {
    w.spawn(Transform.with({ position: new Vector3(x, 0, 0) }), Shape.with({ kind: 'box', size: new Vector3(19, 2, 0.4) }),
      Collider);
  }
  // 200 runners in a 20 × 10 block on the far side.
  for (let i = 0; i < COUNT; i++) {
    const e = w.spawn(Transform.with({ position: new Vector3(((i % 20) - 9.5) * 0.9, 0, -4 - Math.floor(i / 20) * 0.9) }),
      NavAgent.with({ mode: 'flow', speed: 3, radius: 0.3, arrive: 0.4, accel: 20 }), Steering);
    setGoal(w, e, GOAL);
  }
  return sim;
}

function runToEnd(sim: Sim, limit: number): number {
  let arrived = 0;
  sim.on(NavArrived, () => { arrived++; });
  for (let t = 0; t < limit && arrived < COUNT; t++) sim.tick();
  return arrived;
}

describe('a crowd through a gap', () => {
  it('gets all 200 through and stopped within the tick budget', () => {
    const sim = crowd();
    const start = performance.now();
    const arrived = runToEnd(sim, 1800);
    const ms = (performance.now() - start) / sim.world.tick;
    expect(arrived).toBe(COUNT);
    expect(sim.world.tick).toBeLessThan(1800);
    for (const e of sim.world.query(NavAgent)) {
      const p = sim.world.get(e, Transform)!.position;
      expect(p.z).toBeGreaterThan(0.5);
      expect(sim.world.get(e, NavAgent)!.arrived).toBe(true);
    }
    // No two runners overlap by more than a third of their size at the end.
    const ps = sim.world.query(NavAgent).entities().map((e) => sim.world.get(e, Transform)!.position);
    for (let i = 0; i < ps.length; i++) {
      for (let j = i + 1; j < ps.length; j++) expect(Math.hypot(ps[i]!.x - ps[j]!.x, ps[i]!.z - ps[j]!.z)).toBeGreaterThan(0.4);
    }
    expect(navOf(sim.world).flows.built).toBe(1);
    process.stdout.write(`crowd: ${sim.world.tick} ticks, ${ms.toFixed(3)} ms a tick\n`);
    expect(ms).toBeLessThan(4);
  }, 60_000);

  it('repeats exactly, and through a save and restore', () => {
    const a = crowd();
    runToEnd(a, 1800);
    const b = crowd();
    runToEnd(b, 1800);
    expect(b.world.tick).toBe(a.world.tick);
    expect(b.hash()).toBe(a.hash());

    const c = crowd();
    c.tick(150);
    const saved = c.snapshot();
    const d = crowd();
    d.restore(saved);
    c.tick(a.world.tick - 150);
    d.tick(a.world.tick - 150);
    expect(d.hash()).toBe(c.hash());
    expect(c.hash()).toBe(a.hash());
  }, 60_000);
});

describe('moving obstacles', () => {
  it('make a path agent plan again round them', () => {
    const sim = createSim({ plugins: [scenePlugin, physicsContent, nav], seed: 1 });
    const w = sim.world;
    w.spawn(Transform, NavGridArea.with({ size: new Vector2(20, 20), cell: 0.5, radius: 0.3 }));
    const agent = w.spawn(Transform.with({ position: new Vector3(-8, 0, 0) }), NavAgent.with({ mode: 'path', speed: 2 }));
    setGoal(w, agent, new Vector3(8, 0, 0));
    sim.tick(2);
    expect(w.get(agent, NavAgent)!.path).toHaveLength(1); // a straight line
    const plans = navOf(w).plans;
    w.spawn(Transform.with({ position: new Vector3(0, 0, 0) }), NavObstacle.with({ radius: 2 }));
    sim.tick(2);
    expect(navOf(w).plans).toBe(plans + 1);
    expect(w.get(agent, NavAgent)!.path.length).toBeGreaterThan(1);
    let closest = Infinity;
    for (let t = 0; t < 600 && w.get(agent, NavAgent)!.moving; t++) {
      sim.tick();
      const p = w.get(agent, Transform)!.position;
      closest = Math.min(closest, Math.hypot(p.x, p.z));
    }
    expect(w.get(agent, NavAgent)!.arrived).toBe(true);
    expect(closest).toBeGreaterThan(2);
  });
});

describe('the grid bake', () => {
  it('blocks a rotated box where it stands, grown by the radius, and not a low step', () => {
    const sim = createSim({ plugins: [scenePlugin, physicsContent, nav], seed: 1 });
    const w = sim.world;
    w.spawn(Transform, NavGridArea.with({ size: new Vector2(10, 10), cell: 0.25, radius: 0.25 }));
    const box = w.spawn(Transform.with({ position: new Vector3(0, 0, 0) }),
      Shape.with({ kind: 'box', size: new Vector3(4, 1, 0.5) }), Collider);
    w.get(box, Transform)!.rotation.setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 4);
    w.spawn(Transform.with({ position: new Vector3(3, 0, -3) }), Shape.with({ kind: 'box', size: new Vector3(1, 0.2, 1) }),
      Collider);
    sim.tick();
    const grid = [...navOf(w).grids.values()][0]!;
    const blocked = (x: number, z: number) => !grid.open(grid.cellAt(x, z));
    expect(blocked(0, 0)).toBe(true);
    expect(blocked(1.2, -1.2)).toBe(true); // along the box's length, turned 45°
    expect(blocked(1.2, 1.2)).toBe(false); // across it
    expect(blocked(0.35, 0.1)).toBe(true); // within the radius of its side
    expect(blocked(3, -3)).toBe(false); // 0.2 m: low enough to step on
    expect(blocked(-4, 4)).toBe(false);
  });
});
