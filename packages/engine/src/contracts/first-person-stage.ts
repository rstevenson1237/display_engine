// What the small worlds of the first-person contracts' checks share (docs/design/E33-first-person-modules.md section 3): the
// ground, a wall and a door, and short ways to look at a world. Each contract adds its own levels.

import { type Vector3 } from 'three';
import { createSim, Transform, type Entity, type EventType, type Plugin, type Schema, type Sim } from '../core/index.ts';
import { compileContent, findByName, loadContent, loadLevel } from '../content/index.ts';
import { formatError } from '../content/errors.ts';
import { scenePlugin } from '../scene/index.ts';
import { physicsPlugin } from '../physics/index.ts';
import { navPlugin } from '../nav/index.ts';
import { aiPlugin } from '../ai/index.ts';
import { Armed, Health, kitCommon } from '../kit-common/sim/index.ts';
import { RATE } from './checking.ts';

const WORLD = `
first-person-camera "eyes" eye-height=1.4
weapon "pistol" mode="hitscan" damage=10 range=30 cooldown=0.3 ready=0 loudness=20
prefab "ground" {
    collider "box" {
        size 80 0.1 80
        offset 0 -0.05 0
    }
    nav-grid cell=0.5 radius=0.3 {
        size 80 80
    }
}
prefab "wall" {
    shape "box" {
        size 10 3 0.4
    }
    collider
}
prefab "gate" {
    collider "box" {
        size 0.2 2.5 1.6
    }
    rigid-body "kinematic"
    door lift=2.4 time=0.5
}
`;

/** One world with a module in it, and short ways to look at it. */
export class Stage<M = unknown> {
  readonly sim: Sim;
  readonly module: M;

  constructor(sim: Sim, module: M) {
    this.sim = sim;
    this.module = module;
  }

  get world() { return this.sim.world; }
  get hero(): Entity { return this.named('hero'); }

  named(name: string): Entity {
    const e = findByName(this.world, name);
    if (e === 0) throw new Error(`the checks' world has no "${name}"`);
    return e;
  }

  at(name: string): Vector3 { return this.world.get(this.named(name), Transform)!.position; }
  hp(name: string): number { return this.world.get(this.named(name), Health)!.hp; }
  weapon(name: string): string { return this.world.get(this.named(name), Armed)!.weapon; }
  /** Metres between two entities. */
  apart(a: string, b: string): number { return this.at(a).distanceTo(this.at(b)); }

  /** Puts an entity somewhere else, as a level rule could. */
  put(name: string, x: number, y: number, z: number): void { this.at(name).set(x, y, z); }

  /** Gives an entity so much health that nothing in a check kills it. */
  harden(name: string): void {
    const h = this.world.get(this.named(name), Health)!;
    h.hp = h.max = 1_000_000;
  }

  /** Every event of a type from now on, with the tick it came in. */
  heard<S extends Schema>(type: EventType<S>): { tick: number; data: any }[] {
    const out: { tick: number; data: any }[] = [];
    this.sim.on(type, (data) => out.push({ tick: this.world.tick, data: { ...(data as object) } }));
    return out;
  }
}

/** A world with the given KDL beside the shared one, `level` loaded, and settled for some ticks. */
export async function makeStage<M>(module: M, modules: readonly Plugin[], kdl: string, level: string, settle = 2): Promise<Stage<M>> {
  const plugins = [scenePlugin, await physicsPlugin(), await navPlugin(), aiPlugin(), kitCommon, ...modules];
  const result = compileContent([{ name: 'game', files: [{ path: 'content/checks.kdl', text: WORLD + kdl }] }], plugins);
  if (result.content === undefined) throw new Error(`the contract's KDL does not compile with this module:\n${result.errors.map(formatError).join('\n')}`);
  const sim = createSim({ content: loadContent(result.content), plugins, seed: 1, tickRate: RATE });
  loadLevel(sim.world, level);
  sim.tick(settle);
  return new Stage(sim, module);
}
