// The small worlds the strategy contracts' checks run in: their content, and a sim with a module's plugin in it.

import { type Vector3 } from 'three';
import { createSim, Transform, type Entity, type EventType, type Plugin, type Schema, type Sim } from '../../../core/index.ts';
import { compileContent, findByName, loadContent, loadLevel } from '../../../content/index.ts';
import { formatError } from '../../../content/errors.ts';
import { scenePlugin } from '../../../scene/index.ts';
import { physicsPlugin } from '../../../physics/index.ts';
import { navPlugin } from '../../../nav/index.ts';
import { aiPlugin } from '../../../ai/index.ts';
import { procgenContent } from '../../../procgen/gen/index.ts';
import { Health, kitCommon } from '../../../kit-common/sim/index.ts';
import { must } from '../../checking.ts';
import { RtsTypeKind, type BuildingState, type StrategySim, type UnitState } from '../sim/names.ts';

/** What every level of the checks is made of. */
const PREFABS = `
rts-resource "crystal"
rts-resource "stone"
rts-weapon "rifle" damage=10 range=5 cooldown=0.5 building=0.5
rts-type "worker" prefab="worker" time=2 {
    cost "crystal" 50
}
rts-type "soldier" prefab="soldier" time=3 {
    cost "crystal" 60
}
rts-type "archer" prefab="archer" time=3 {
    cost "crystal" 40
}
rts-type "hall" prefab="hall" time=4 {
    cost "crystal" 100
}
rts-type "barracks" prefab="barracks" time=4 {
    cost "crystal" 100
}
rts-type "tower" prefab="tower" time=4 {
    cost "crystal" 80
}
rts-type "palace" prefab="palace" time=4 {
    cost "crystal" 5000
}
rts-settings "default" fog-every=0.25 repath=0.3 acquire=0.2 spacing=0.4 placement=1 slope=14 site-health=0.1 next-node=20
prefab "ground" {
    nav-grid cell=1 radius=0.3 {
        size 80 80
    }
    rts-map fog-cell=2 {
        size 80 80
    }
}
prefab "worker" {
    rts-unit type="worker" speed=4 sight=8 radius=0.35
    nav-agent "path" speed=4 radius=0.35
    steering
    gatherer rate=10 carry=10 reach=0.8
    builder {
        builds "hall" "barracks" "tower" "palace"
    }
    health hp=40 max=40 linger=1
}
prefab "soldier" {
    rts-unit type="soldier" speed=3 sight=9 radius=0.4
    nav-agent "path" speed=3 radius=0.4
    steering
    rts-armed weapon="rifle"
    health hp=60 max=60 linger=1
}
prefab "archer" {
    rts-unit type="archer" speed=3 sight=9 radius=0.4
    nav-agent "path" speed=3 radius=0.4
    steering
    rts-armed weapon="rifle"
    health hp=40 max=40 linger=1
}
prefab "runner" {
    rts-unit type="soldier" speed=6 sight=9 radius=0.4
    nav-agent "path" speed=6 radius=0.4
    steering
    rts-armed weapon="rifle"
    health hp=60 max=60 linger=1
}
prefab "post" {
    rts-unit type="soldier" speed=0 sight=5 radius=0.4
    health hp=1000 max=1000 linger=1
}
prefab "hall" {
    rts-building type="hall" sight=10 {
        size 4 4
    }
    producer queue-limit=5 {
        trains "worker" "soldier"
    }
    drop-off
    health hp=400 max=400 linger=1
}
prefab "barracks" {
    rts-building type="barracks" sight=10 {
        size 4 4
    }
    producer {
        trains "soldier" "archer"
    }
    health hp=400 max=400 linger=1
}
prefab "palace" {
    rts-building type="palace" {
        size 4 4
    }
    health hp=400 max=400
}
prefab "quarry" {
    rts-building type="hall" sight=10 {
        size 4 4
    }
    drop-off {
        resources "stone"
    }
    health hp=400 max=400 linger=1
}
prefab "long" {
    rts-building type="hall" sight=10 {
        size 8 2
    }
    health hp=400 max=400 linger=1
}
prefab "tower" {
    rts-building type="tower" sight=10 {
        size 2 2
    }
    rts-armed weapon="rifle"
    health hp=300 max=300 linger=1
}
prefab "crystals" {
    resource-node "crystal" amount=25 radius=1
    nav-obstacle radius=1
}
prefab "field" {
    resource-node "crystal" amount=5000 radius=1
    nav-obstacle radius=1
}
prefab "rock" {
    collider "box" {
        size 4 4 4
    }
}
prefab "blue" {
    rts-side "blue" player=0 limit=7 lose="everything" {
        stock "crystal" 500
    }
}
prefab "red" {
    rts-side "red" player=1 limit=20 lose="everything" {
        stock "crystal" 500
    }
}
`;

/** KDL: `spawn "<prefab>"` with a name, a place, a team and a heading. */
export const put = (prefab: string, name: string, x: number, z: number, team = '', facing = 0): string => `
    spawn "${prefab}" name="${name}" {
        at ${x} 0 ${z}${team === '' ? '' : `\n        team "${team}"`}${facing === 0 ? '' : `\n        facing ${facing}`}
    }`;

export const level = (name: string, ...parts: string[]): string => `
level "${name}" {
    spawn "ground"${parts.join('')}
}
`;
const SIDES = `
    spawn "blue" name="blue"
    spawn "red" name="red"`;

const LEVELS = [
  // Three soldiers and a worker of blue's; a post of red's that never fires, out of their sight.
  level('field', SIDES, put('soldier', 'a', -4, 0, 'blue'), put('soldier', 'b', 0, 0, 'blue'), put('soldier', 'c', 4, 0, 'blue'),
    put('worker', 'w', 8, -4, 'blue'), put('post', 'foe', 0, 20, 'red')),
  // Four that walk along x, one of them twice as fast.
  level('group', SIDES, put('soldier', 'a', 20, -3, 'blue'), put('soldier', 'b', 20, 0, 'blue'), put('runner', 'c', 20, 3, 'blue'),
    put('soldier', 'd', 22, 0, 'blue'), put('post', 'foe', -36, -36, 'red')),
  // One soldier and things to shoot at, all out of its sight.
  level('range', SIDES, put('soldier', 'b', 0, 0, 'blue'), put('post', 'foe', 30, 30, 'red'), put('hall', 'house', -30, 30, 'red'),
    put('long', 'long', 30, -30, 'red', 90)),
  level('towers', SIDES, put('tower', 'tower', 0, 0, 'blue'), put('worker', 'w', -14, -10, 'blue'), put('post', 'foe', 0, 20, 'red')),
  // Blue's hall and workers, and two small nodes near each other. A third is too far to go on to.
  level('economy', SIDES, put('hall', 'hall', 0, 0, 'blue'), put('worker', 'w', 4, 4, 'blue'), put('worker', 'w2', 4, 6, 'blue'),
    put('soldier', 's', -4, 8, 'blue'), put('crystals', 'n1', 10, 0), put('crystals', 'n2', 14, 3), put('crystals', 'n3', -36, -36),
    put('rock', 'rock', 20, -20), put('post', 'foe', 30, 30, 'red')),
  // Drop-offs that will not do stand nearer to the node than the one that will.
  level('drops', SIDES, put('field', 'n1', 0, 0), put('worker', 'w', 0, 3, 'blue'), put('hall', 'enemy', 6, 0, 'red'),
    put('quarry', 'quarry', -6, 0, 'blue'), put('hall', 'near', 0, -14, 'blue'), put('hall', 'far', 0, 30, 'blue')),
  // Two bases for two scripted players.
  level('match', SIDES,
    ...(['blue', 'red'] as const).flatMap((team, k) => {
      const s = k === 0 ? -1 : 1;
      return [put('hall', `hall-${team}`, s * 24, s * 24, team), put('field', `field-${team}`, s * 30, s * 16),
        ...[0, 1, 2].map((i) => put('worker', `w${i}-${team}`, s * (19 - i * 1.5), s * 26, team)),
        ...[0, 1].map((i) => put('soldier', `s${i}-${team}`, s * (18 - i * 1.5), s * 20, team))];
    })),
  // Blue's base, and a red outpost of a barracks and two guards.
  level('outpost', SIDES, put('hall', 'hall', -24, -24, 'blue'), put('field', 'n1', -30, -16),
    ...[0, 1, 2].map((i) => put('worker', `w${i}`, -19 + i * 1.5, -26, 'blue')), put('barracks', 'outpost', 24, 24, 'red'),
    put('soldier', 'g1', 20, 20, 'red'), put('soldier', 'g2', 22, 18, 'red')),
];

const HILLS = `
level "hills" {
    generate "terrain" seed=14 size=80 cells=40 height=10 feature=24 octaves=3 roughness=0.45
    spawn "ground"${SIDES}${put('soldier', 'a', -11, 7, 'blue')}${put('hall', 'hall', 13, -9, 'blue')}${put('worker', 'w', -14, 9, 'blue')}${put('post', 'foe', 30, 30, 'red')}
}
`;

/** Ticks a second in the checks of the strategy contracts, as strategy games run. */
export const TICKS = 30;

/** One world with a module in it, and short ways to look at it. */
export class Stage {
  readonly sim: Sim;
  readonly module: StrategySim;

  constructor(sim: Sim, module: StrategySim) {
    this.sim = sim;
    this.module = module;
  }

  get world() { return this.sim.world; }

  named(name: string): Entity {
    const e = findByName(this.world, name);
    if (e === 0) throw new Error(`the checks' world has no "${name}"`);
    return e;
  }

  /** False once a thing was removed, or never was. */
  stands(name: string): boolean { return findByName(this.world, name) !== 0; }

  at(name: string): Vector3 { return this.world.get(this.named(name), Transform)!.position; }
  hp(name: string): number { return this.world.get(this.named(name), Health)!.hp; }

  /** Puts an entity somewhere else, as a level rule could. */
  put(name: string, x: number, z: number): void { this.at(name).set(x, 0, z); }

  /** Kills outright, with no shot fired. */
  kill(name: string): void {
    const h = this.world.get(this.named(name), Health)!;
    h.hp = 0;
    h.dead = true;
    h.left = h.linger;
  }

  unit(name: string): UnitState {
    const u = this.module.unit(this.world, this.named(name));
    if (u === undefined) throw new Error(`unit() must know "${name}", which has an rts-unit`);
    return u;
  }

  building(e: Entity): BuildingState {
    const b = this.module.building(this.world, e);
    if (b === undefined) throw new Error('building() must know an entity with an rts-building');
    return b;
  }

  stock(team = 'blue', resource = 'crystal'): number { return this.module.stock(this.world, team, resource); }

  /** Ticks until `done`, once at least, and says how many it took. Fails with `what` after `limit`. */
  until(done: () => boolean, limit: number, what: string): number {
    let n = 0;
    do { this.sim.tick(); n++; } while (!done() && n < limit);
    must(done(), `${what} within ${limit / TICKS} seconds`);
    return n;
  }

  /** Every event of a type from now on, with the tick it came in. */
  heard<S extends Schema>(type: EventType<S>): { tick: number; data: any }[] {
    const out: { tick: number; data: any }[] = [];
    this.sim.on(type, (data) => out.push({ tick: this.world.tick, data: { ...(data as object) } }));
    return out;
  }
}

/** A world of the checks with `level` loaded and settled. `more` adds plugins and `kdl` content after the module's. */
export async function stage(module: StrategySim, name: string, settle = 2, more: readonly Plugin[] = [], kdl = ''): Promise<Stage> {
  const plugins = [scenePlugin, await physicsPlugin(), await navPlugin(), aiPlugin(), procgenContent, kitCommon, module.plugin, ...more];
  const text = PREFABS + LEVELS.join('') + HILLS + kdl;
  const result = compileContent([{ name: 'game', files: [{ path: 'content/checks.kdl', text }] }], plugins);
  if (result.content === undefined) throw new Error(`the contract's KDL does not compile with this module:\n${result.errors.map(formatError).join('\n')}`);
  const content = loadContent(result.content);
  content.get(RtsTypeKind, 'soldier'); // throws when the module left the record type out
  const sim = createSim({ content, plugins, seed: 1, tickRate: TICKS });
  loadLevel(sim.world, name);
  sim.tick(settle);
  return new Stage(sim, module);
}

