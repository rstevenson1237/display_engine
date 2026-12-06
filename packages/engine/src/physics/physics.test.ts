// The tests that define E5 done in Node (docs/design/E5-physics-and-character.md section 8).

import { describe, expect, it } from 'vitest';
import { Quaternion, Vector3 } from 'three';
import { createSim, Transform, type Entity, type Sim, type SpawnPart } from '../core/index.ts';
import { compileContent, loadContent, loadLevel, type Content } from '../content/index.ts';
import { formatError } from '../content/errors.ts';
import { scenePlugin, Shape } from '../scene/index.ts';
import {
  CharacterBody, Collider, Collision, Landed, layerTable, physicsContent, physicsOf, physicsPlugin, RigidBody, Trigger,
} from './index.ts';

const physics = await physicsPlugin();
const v = (x: number, y: number, z: number): Vector3 => new Vector3(x, y, z);
const deg = (d: number): number => (d * Math.PI) / 180;

function makeSim(content?: Content): Sim {
  return createSim({ plugins: [scenePlugin, physics], tickRate: 60, seed: 3, ...(content ? { content } : {}) });
}

function solid(sim: Sim, at: Vector3, size: Vector3, ...parts: SpawnPart[]): Entity {
  return sim.world.spawn(Transform.with({ position: at }), Collider.with({ shape: 'box', size }), ...parts);
}

function tilted(sim: Sim, at: Vector3, size: Vector3, degreesAboutZ: number): Entity {
  const rotation = new Quaternion().setFromAxisAngle(v(0, 0, 1), deg(degreesAboutZ));
  return sim.world.spawn(Transform.with({ position: at, rotation }), Collider.with({ shape: 'box', size }));
}

function floor(sim: Sim): Entity {
  return solid(sim, v(0, -1, 0), v(100, 1, 100));
}

function character(sim: Sim, at: Vector3, data: Partial<ReturnType<typeof CharacterBody.create>> = {}): Entity {
  return sim.world.spawn(Transform.with({ position: at }), CharacterBody.with({ stepHeight: 0.3, maxSlope: deg(45), ...data }));
}

/** Walks a character at `velocity` for `ticks` ticks and returns its feet and whether it is grounded. */
function walk(sim: Sim, e: Entity, velocity: Vector3, ticks: number): { at: Vector3; grounded: boolean } {
  sim.world.need(e, CharacterBody).move.copy(velocity);
  sim.tick(ticks);
  return { at: sim.world.need(e, Transform).position.clone(), grounded: sim.world.need(e, CharacterBody).grounded };
}

/** A ramp rising along +x from x = 1, its top surface through (1, 0, 0). */
function ramp(sim: Sim, degrees: number): void {
  const a = deg(degrees);
  // A 0.2 m thick slab 8 m long; its origin is the middle of its bottom face, raised so the top meets the floor at x = 1.
  const at = v(1 + 4 * Math.cos(a) + 0.2 * Math.sin(a), 4 * Math.sin(a) - 0.2 * Math.cos(a), 0);
  tilted(sim, at, v(8, 0.2, 4), degrees);
}

describe('physics content', () => {
  const GAME = `
physics-settings "default" skin=0.03 solver-iterations=6 {
    gravity 0 -12 0
}
physics-layer "player"
physics-layer "debris" {
    ignores "player" "debris"
}
prefab "crate" {
    shape "box" { size 0.5 0.5 0.5 }
    rigid-body "dynamic" mass=4 ccd=#true
    collider layer="debris" friction=0.8
}
prefab "hero" {
    character-body radius=0.35 height=1.7 step-height=0.25 max-slope=40 layer="player"
}
`;
  const compile = (text: string) => compileContent([{ name: 'game', files: [{ path: 'content/game.kdl', text }] }],
    [scenePlugin, physicsContent]);

  it('decodes the kinds and components, and an unknown layer fails the check (test 1)', () => {
    const result = compile(GAME);
    expect(result.errors.map(formatError)).toEqual([]);
    const prefabs = result.content!.kinds['prefab'] as Record<string, { components: Record<string, any> }>;
    expect(prefabs['crate']!.components['RigidBody']).toEqual({ type: 'dynamic', mass: 4, ccd: true });
    expect(prefabs['crate']!.components['Collider']).toEqual({ layer: 'debris', friction: 0.8 });
    expect(prefabs['hero']!.components['CharacterBody'].maxSlope).toBeCloseTo(deg(40));

    const sim = makeSim(loadContent(result.content!));
    const p = physicsOf(sim.world);
    expect(p.settings.gravity.y).toBe(-12);
    expect(p.settings.skin).toBe(0.03);
    expect(p.layers.bit('debris')).toBe(1);
    expect(p.layers.bit('player')).toBe(2);

    const bad = compile('physics-layer "debris" {\n    ignores "playr"\n}\nphysics-layer "player"\n');
    expect(bad.errors.map(formatError).join('\n')).toContain('playr');
  });

  it('layer groups are symmetric and the default layer collides with all', () => {
    const t = layerTable(new Map([['a', ['b']], ['b', []], ['c', []]]));
    const touches = (x: string, y: string): boolean => {
      const gx = t.groups(x), gy = t.groups(y);
      return ((gx >>> 16) & gy & 0xffff) !== 0 && ((gy >>> 16) & gx & 0xffff) !== 0;
    };
    expect(touches('a', 'b')).toBe(false);
    expect(touches('b', 'a')).toBe(false);
    expect(touches('a', 'c')).toBe(true);
    expect(touches('', 'a')).toBe(true);
    expect(() => t.groups('nope')).toThrow(/no physics-layer "nope"/);
  });
});

describe('rigid bodies', () => {
  it('a stack of five boxes settles (test 2)', () => {
    const sim = makeSim();
    floor(sim);
    const boxes: Entity[] = [];
    for (let i = 0; i < 5; i++) {
      boxes.push(solid(sim, v(0, i * 0.5 + 0.01 * i, 0), v(0.5, 0.5, 0.5), RigidBody.with({ type: 'dynamic' })));
    }
    sim.tick(180);
    boxes.forEach((e, i) => {
      const at = sim.world.need(e, Transform).position;
      const rb = sim.world.need(e, RigidBody);
      expect(rb.velocity.length()).toBeLessThan(0.01);
      expect(Math.hypot(at.x, at.z)).toBeLessThan(0.02);
      expect(at.y).toBeCloseTo(i * 0.5, 1);
    });
  });

  it('a kinematic body follows its transform and a system can set a dynamic velocity', () => {
    const sim = makeSim();
    const k = solid(sim, v(0, 0, 0), v(1, 1, 1), RigidBody.with({ type: 'kinematic' }));
    const d = solid(sim, v(5, 5, 0), v(1, 1, 1), RigidBody.with({ type: 'dynamic', gravityScale: 0 }));
    sim.tick(1);
    sim.world.need(k, Transform).position.set(2, 0, 0);
    sim.world.need(d, RigidBody).velocity.set(1, 0, 0);
    sim.tick(1);
    sim.tick(1);
    expect(physicsOf(sim.world).ray(v(2, 5, 0), v(0, -1, 0), 10)?.entity).toBe(k);
    sim.tick(58);
    expect(sim.world.need(d, Transform).position.x).toBeCloseTo(6, 1);
  });

  it('two runs repeat their hash, and save, restore and continue matches an unbroken run (test 3)', () => {
    const build = (sim: Sim): Entity => {
      floor(sim);
      for (let i = 0; i < 6; i++) {
        solid(sim, v((i % 3) * 0.6 - 0.6, 0.3 + Math.floor(i / 3) * 0.6, -2), v(0.5, 0.5, 0.5),
          RigidBody.with({ type: 'dynamic' }), Collider.with({ shape: 'box', size: v(0.5, 0.5, 0.5), events: true }));
      }
      const hero = character(sim, v(0, 0, 2), { push: 30 });
      sim.world.need(hero, CharacterBody).move.set(0, 0, -2);
      return hero;
    };
    const a = makeSim(); build(a);
    const b = makeSim(); build(b);
    a.tick(120);
    b.tick(120);
    expect(a.hash()).toBe(b.hash());

    const unbroken = makeSim(); build(unbroken);
    const saved = makeSim(); build(saved);
    unbroken.tick(60);
    saved.tick(60);
    const snap = JSON.parse(JSON.stringify(saved.snapshot()));
    const restored = makeSim();
    restored.restore(snap);
    unbroken.tick(90);
    restored.tick(90);
    expect(restored.hash()).toBe(unbroken.hash());
  });
});

describe('the character body (test 4)', () => {
  const run = (build: (sim: Sim) => void, velocity: Vector3, ticks: number, data = {}) => {
    const sim = makeSim();
    floor(sim);
    build(sim);
    const hero = character(sim, v(0, 0, 0), data);
    sim.tick(1);
    return { sim, hero, ...walk(sim, hero, velocity, ticks) };
  };
  const step = (height: number) => (sim: Sim) => solid(sim, v(3, 0, 0), v(4, height, 4));

  it('stands on the floor', () => {
    const r = run(() => {}, v(0, 0, 0), 30);
    expect(r.at.y).toBeCloseTo(0, 2);
    expect(r.grounded).toBe(true);
  });

  it('walks up a step no higher than its step height, and not a higher one', () => {
    const low = run(step(0.25), v(3, 0, 0), 60);
    expect(low.at.x).toBeGreaterThan(2);
    expect(low.at.y).toBeCloseTo(0.25, 2);
    const near = run(step(0.29), v(3, 0, 0), 60);
    expect(near.at.y).toBeCloseTo(0.29, 2);
    const high = run(step(0.4), v(3, 0, 0), 60);
    expect(high.at.x).toBeLessThan(0.71);
    expect(high.at.y).toBeCloseTo(0, 2);
  });

  it('walks up slopes within its limit, and not a steeper one', () => {
    for (const degrees of [30, 40]) {
      const r = run((sim) => ramp(sim, degrees), v(3, 0, 0), 90);
      expect(r.at.x).toBeGreaterThan(4);
      expect(r.at.y).toBeCloseTo((r.at.x - 1) * Math.tan(deg(degrees)), 0);
      expect(r.grounded).toBe(true);
    }
    const steep = run((sim) => ramp(sim, 55), v(3, 0, 0), 90);
    expect(steep.at.x).toBeLessThan(1.2);
    expect(steep.at.y).toBeLessThan(0.3);
  });

  it('walks up and down a flight of stairs, grounded all the way down', () => {
    const sim = makeSim();
    floor(sim);
    for (let i = 0; i < 6; i++) solid(sim, v(2 + 0.35 * i + (6 - i) * 0.175, 0, 0), v(0.35 * (6 - i), 0.2 * (i + 1), 3));
    const hero = character(sim, v(0, 0, 0));
    sim.tick(1);
    const up = walk(sim, hero, v(2, 0, 0), 120);
    expect(up.at.x).toBeCloseTo(4, 1);
    expect(up.at.y).toBeCloseTo(1.2, 2);
    sim.world.need(hero, CharacterBody).move.set(-2, 0, 0);
    let airborne = 0;
    for (let i = 0; i < 120; i++) {
      sim.tick(1);
      if (!sim.world.need(hero, CharacterBody).grounded) airborne++;
    }
    expect(sim.world.need(hero, Transform).position.x).toBeLessThan(1);
    expect(sim.world.need(hero, Transform).position.y).toBeCloseTo(0, 2);
    expect(airborne).toBe(0);
  });

  it('never passes through a wall, however fast', () => {
    for (const speed of [50, 500]) {
      const r = run((sim) => solid(sim, v(3, 0, 0), v(0.1, 3, 4)), v(speed, 0, 0), 30);
      expect(r.at.x).toBeLessThan(2.95 - 0.3 + 0.005);
      expect(r.at.x).toBeGreaterThan(2.6);
    }
  });

  it('a jump rises, stops at a low ceiling and comes down; walking off a ledge falls and lands', () => {
    const open = run(() => {}, v(0, 0, 0), 1, { jumpSpeed: 5 });
    open.sim.world.need(open.hero, CharacterBody).jump = true;
    let top = 0;
    for (let i = 0; i < 90; i++) {
      open.sim.tick(1);
      top = Math.max(top, open.sim.world.need(open.hero, Transform).position.y);
    }
    expect(top).toBeCloseTo((5 * 5) / (2 * 9.81), 1);
    expect(open.sim.world.need(open.hero, CharacterBody).grounded).toBe(true);

    const low = run((sim) => solid(sim, v(0, 2.2, 0), v(4, 0.2, 4)), v(0, 0, 0), 1, { jumpSpeed: 5 });
    low.sim.world.need(low.hero, CharacterBody).jump = true;
    let peak = 0;
    for (let i = 0; i < 60; i++) {
      low.sim.tick(1);
      peak = Math.max(peak, low.sim.world.need(low.hero, Transform).position.y);
    }
    expect(peak).toBeLessThan(2.2 - 1.8 + 0.01);
    expect(peak).toBeGreaterThan(0.3);

    const sim = makeSim();
    floor(sim);
    solid(sim, v(0, 0, 0), v(2, 1, 2));
    const hero = character(sim, v(0, 1, 0));
    const landings: number[] = [];
    sim.tick(2);
    sim.on(Landed, (e) => { if (e.entity === hero) landings.push(e.speed); });
    walk(sim, hero, v(2, 0, 0), 100);
    expect(sim.world.need(hero, Transform).position.y).toBeCloseTo(0, 2);
    expect(landings.length).toBe(1);
    expect(landings[0]).toBeGreaterThan(3);
  });
});

describe('events, layers and casts', () => {
  it('a character entering and leaving a sensor raises two triggers (test 5)', () => {
    const sim = makeSim();
    floor(sim);
    const pad = sim.world.spawn(Transform.with({ position: v(3, 0, 0) }),
      Collider.with({ shape: 'box', size: v(1, 0.2, 1), sensor: true }));
    const hero = character(sim, v(0, 0, 0));
    const seen: [Entity, Entity, boolean][] = [];
    sim.on(Trigger, (e) => seen.push([e.sensor, e.other, e.entered]));
    walk(sim, hero, v(2, 0, 0), 180);
    expect(seen).toEqual([[pad, hero, true], [pad, hero, false]]);
    expect(sim.world.need(hero, Transform).position.y).toBeCloseTo(0, 2);
  });

  it('layers that ignore each other pass through; collision events name both entities', () => {
    const result = compileContent([{ name: 'game', files: [{ path: 'g.kdl', text: 'physics-layer "a" {\n    ignores "b"\n}\nphysics-layer "b"\n' }] }],
      [scenePlugin, physicsContent]);
    const sim = makeSim(loadContent(result.content!));
    const ground = sim.world.spawn(Transform.with({ position: v(0, -1, 0) }),
      Collider.with({ shape: 'box', size: v(20, 1, 20), layer: 'b' }));
    const ghost = solid(sim, v(-2, 2, 0), v(0.5, 0.5, 0.5), RigidBody.with({ type: 'dynamic' }));
    sim.world.add(ghost, Collider, { shape: 'box', size: v(0.5, 0.5, 0.5), layer: 'a' });
    const ball = sim.world.spawn(Transform.with({ position: v(2, 2, 0) }), RigidBody.with({ type: 'dynamic' }),
      Collider.with({ shape: 'sphere', size: v(0.5, 0.5, 0.5), events: true }));
    const hits: [Entity, Entity, boolean][] = [];
    sim.on(Collision, (e) => hits.push([e.a, e.b, e.started]));
    sim.tick(120);
    expect(sim.world.need(ghost, Transform).position.y).toBeLessThan(-5);
    expect(sim.world.need(ball, Transform).position.y).toBeCloseTo(0, 1);
    expect(hits[0]).toEqual([ground, ball, true]);
  });

  it('rays and sphere casts name what they hit, and the filter applies (test 6)', () => {
    const sim = makeSim();
    const ground = floor(sim);
    const crate = solid(sim, v(0, 0, 0), v(1, 1, 1));
    sim.tick(1);
    const p = physicsOf(sim.world);
    const hit = p.ray(v(0, 5, 0), v(0, -2, 0), 20)!;
    expect(hit.entity).toBe(crate);
    expect(hit.point.y).toBeCloseTo(1);
    expect(hit.normal.y).toBeCloseTo(1);
    expect(hit.distance).toBeCloseTo(4);
    expect(p.ray(v(0, 5, 0), v(0, -1, 0), 20, { exclude: crate })!.entity).toBe(ground);
    expect(p.ray(v(0, 5, 0), v(0, -1, 0), 3)).toBeNull();
    const ball = p.sphereCast(v(0, 5, 0), v(0, -1, 0), 0.5, 20)!;
    expect(ball.entity).toBe(crate);
    expect(ball.distance).toBeCloseTo(3.5, 2);
    expect(p.overlapSphere(v(0, 0.5, 0), 0.2)).toEqual([crate]);
    expect(p.overlapSphere(v(0, 0, 0), 0.2)).toEqual([ground, crate]);
    // The camera probe stops at fixed bodies.
    expect(p.cameraProbe()(v(0, 0.5, 3), v(0, 0.5, -3), 0.2)).toBeCloseTo(2.5 - 0.2, 2);
  });

  it('a collider takes the entity\'s shape when it names none', () => {
    const sim = makeSim();
    const post = sim.world.spawn(Transform.with({ position: v(0, 0, 0) }),
      Shape.with({ kind: 'cylinder', size: v(0.5, 2, 0.5) }), Collider);
    sim.tick(1);
    const p = physicsOf(sim.world);
    expect(p.ray(v(0, 5, 0), v(0, -1, 0), 10)!.point.y).toBeCloseTo(2);
    expect(p.ray(v(3, 1, 0), v(-1, 0, 0), 10)!.distance).toBeCloseTo(2.75);
    expect(p.ray(v(3, 1, 0), v(-1, 0, 0), 10)!.entity).toBe(post);
  });
});

describe('leaks (test 7)', () => {
  it('despawning every physics entity frees every body, and casts stop hitting them at once', () => {
    const sim = makeSim();
    const list = [floor(sim)];
    for (let i = 0; i < 10; i++) list.push(solid(sim, v(i, 1, 0), v(0.5, 0.5, 0.5), RigidBody.with({ type: 'dynamic' })));
    list.push(character(sim, v(0, 0, 3)));
    sim.tick(10);
    const p = physicsOf(sim.world);
    expect(p.bodies).toBe(12);
    for (const e of list) sim.world.despawn(e);
    expect(p.bodies).toBe(0);
    expect(p.ray(v(0, 5, 0), v(0, -1, 0), 20)).toBeNull();
    sim.tick(1);
    expect(p.bodies).toBe(0);
  });

  it('loading another level frees the last level\'s bodies', () => {
    const text = `
prefab "block" {
    shape "box"
    collider
}
prefab "crate" {
    shape "box" { size 0.5 0.5 0.5 }
    rigid-body "dynamic"
    collider
}
level "one" {
    spawn "block" { at 0 -1 0; }
    spawn "crate" { at 0 1 0; }
    spawn "crate" { at 0 2 0; }
}
level "two" {
    spawn "block" { at 0 -1 0; }
}
level "empty" {
}
`;
    const result = compileContent([{ name: 'game', files: [{ path: 'g.kdl', text }] }], [scenePlugin, physicsContent]);
    expect(result.errors.map(formatError)).toEqual([]);
    const sim = makeSim(loadContent(result.content!));
    const p = physicsOf(sim.world);
    loadLevel(sim.world, 'one');
    sim.tick(30);
    expect(p.bodies).toBe(3);
    loadLevel(sim.world, 'two');
    sim.tick(1);
    expect(p.bodies).toBe(1);
    loadLevel(sim.world, 'empty');
    sim.tick(1);
    expect(p.bodies).toBe(0);
  });
});

describe('budget (test 8)', () => {
  it('200 dynamic boxes and 10 characters take under 4 ms a tick', () => {
    const sim = makeSim();
    floor(sim);
    for (let i = 0; i < 200; i++) {
      solid(sim, v((i % 10) * 0.7 - 3, 0.3 + Math.floor(i / 100) * 0.7 + (Math.floor(i / 10) % 10) * 0.01, Math.floor(i / 10) % 10 * 0.7 - 3),
        v(0.5, 0.5, 0.5), RigidBody.with({ type: 'dynamic' }));
    }
    const heroes: Entity[] = [];
    for (let i = 0; i < 10; i++) heroes.push(character(sim, v(Math.cos(i) * 8, 0, Math.sin(i) * 8)));
    sim.tick(10);
    const start = performance.now();
    for (let t = 0; t < 300; t++) {
      heroes.forEach((h, i) => sim.world.need(h, CharacterBody).move.set(Math.cos(t / 30 + i) * 3, 0, Math.sin(t / 30 + i) * 3));
      sim.tick(1);
    }
    const perTick = (performance.now() - start) / 300;
    expect(perTick).toBeLessThan(4);
  });
});
