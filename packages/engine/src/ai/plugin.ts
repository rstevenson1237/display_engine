// The ai plugin (docs/design/E10-navigation-and-ai.md section 3): steering, sight and hearing, and their debug
// drawing. State machines and behaviour trees are systems the game lists itself (machine.ts, behaviour.ts).

import { Vector3 } from 'three';
import {
  defineResource, defineSystem, sameAtan2, sameCos, sameSin, Transform, type Plugin, type World,
} from '../core/index.ts';
import { NavRef } from '../nav/index.ts';
import { PhysicsRef } from '../physics/plugin.ts';
import { Behaviour } from './behaviour.ts';
import { Brain } from './machine.ts';
import {
  Hearing, Heard, Lost, MakeNoise, Noise, Noticeable, sense, Sight, Spotted, type LineCheck,
} from './senses.ts';
import { steer, Steering, SteerScratch } from './steering.ts';

/** The ai plugin's own state: not saved, rebuilt by `setup`. */
export class AiState {
  readonly scratch = new SteerScratch();
  /** How sight tests a line: physics, then the nav grid, then nothing in the way. */
  clear: LineCheck = () => true;
  /** Draw sight cones while on. */
  debug = false;
  lines: ((a: Vector3, b: Vector3, color: number) => void) | undefined;
}

export const AiRef = defineResource('Ai', () => ({ ai: undefined as AiState | undefined }));

export function aiOf(world: World): AiState {
  const ai = world.resource(AiRef).ai;
  if (ai === undefined) throw new Error('the ai plugin is not set up: list `aiPlugin` in the sim');
  return ai;
}

const dir = new Vector3();

/** Sight through physics: a ray from eye to eye that hits nothing, or hits the target first. */
const physicsLine: LineCheck = (world, from, to, self, target) => {
  const physics = world.resource(PhysicsRef).physics;
  if (physics === undefined) return true;
  dir.subVectors(to, from);
  const d = dir.length();
  if (d < 1e-6) return true;
  const hit = physics.ray(from, dir, d, { exclude: self });
  return hit === null || hit.entity === target || hit.distance >= d - 0.05;
};

/** Sight across the nav grid: every cell on the line is open. */
const gridLine: LineCheck = (world, from, to) => {
  const nav = world.resource(NavRef).nav;
  const grid = nav?.gridAt(from.x, from.z);
  if (grid === undefined || !grid.contains(to.x, to.z)) return true;
  const own = grid.cellAt(from.x, from.z), other = grid.cellAt(to.x, to.z);
  // The ends stand where agents stand, which a wall's margin may cover: test from their nearest open cells.
  const a = grid.nearestOpen(own, 2), b = grid.nearestOpen(other, 2);
  if (a < 0 || b < 0) return false;
  return grid.lineOpen(grid.centerX(a), grid.centerZ(a), grid.centerX(b), grid.centerZ(b));
};

/** Adds separation to each agent's wanted velocity, between nav's `nav-follow` and `nav-move`. */
export const steerSystem = defineSystem({
  name: 'steer',
  stage: 'step',
  after: ['nav-follow'],
  before: ['nav-move'],
  run(world) {
    steer(world, aiOf(world).scratch);
  },
});

export const sensesSystem = defineSystem({
  name: 'senses',
  stage: 'after',
  run(world) {
    sense(world, aiOf(world).clear);
  },
});

/** Draws each sight cone and a line to each thing seen while `aiOf(world).debug` is on. */
export const aiDebugSystem = defineSystem({
  name: 'ai-debug',
  stage: 'render',
  run(world) {
    const ai = aiOf(world);
    const line = ai.lines;
    if (!ai.debug || line === undefined) return;
    const a = new Vector3(), b = new Vector3(), f = new Vector3();
    for (const e of world.query(Sight, Transform)) {
      const s = world.get(e, Sight)!;
      const tr = world.get(e, Transform)!;
      a.copy(tr.position).setY(tr.position.y + s.eye);
      const yaw = sameAtan2(f.set(0, 0, 1).applyQuaternion(tr.rotation).x, f.z);
      const color = s.seen.length > 0 ? 0xff5050 : 0x60d0ff;
      let prev: Vector3 | undefined;
      for (let k = 0; k <= 12; k++) {
        const ang = yaw - s.fov / 2 + (s.fov * k) / 12;
        b.set(a.x + sameSin(ang) * s.range, a.y, a.z + sameCos(ang) * s.range);
        if (k === 0 || k === 12) line(a, b, color);
        if (prev !== undefined) line(prev, b, color);
        prev = b.clone();
      }
      for (const target of s.seen) {
        const p = world.get(target, Transform)?.position;
        if (p !== undefined) line(a, b.copy(p).setY(p.y + (world.get(target, Noticeable)?.eye ?? 1)), 0xff5050);
      }
    }
  },
});

/** The part of the render host the client half uses. */
export interface AiHost {
  readonly world: World;
  readonly debug: { line(a: Vector3, b: Vector3, color?: number): void };
}

export interface AiPlugin extends Plugin {
  client(engine: AiHost): { dispose(): void };
}

/** The ai kinds with nothing to run, for content configs. */
export const aiContent: Plugin = {
  name: 'ai',
  components: [Steering, Brain, Behaviour, Sight, Hearing, Noticeable],
  events: [Spotted, Lost, Noise, Heard],
  actions: [MakeNoise],
};

/** Steering, senses and the debug drawing. Requires the nav plugin. */
export function aiPlugin(): AiPlugin {
  return {
    ...aiContent,
    requires: ['nav'],
    resources: [AiRef],
    systems: [steerSystem, sensesSystem, aiDebugSystem],
    setup(sim) {
      const state = new AiState();
      if (sim.registry.resources.includes(PhysicsRef)) state.clear = physicsLine;
      else state.clear = gridLine;
      sim.world.resource(AiRef).ai = state;
    },
    client(engine) {
      const state = aiOf(engine.world);
      state.lines = (a, b, color) => engine.debug.line(a, b, color);
      return { dispose() { state.lines = undefined; } };
    },
  };
}
