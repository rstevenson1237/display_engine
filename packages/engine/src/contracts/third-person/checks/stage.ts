// The small world the contract's checks run in: its content, and a sim with a module's plugin in it.

import { type Vector3 } from 'three';
import { createSim, Transform, wrapAngle, type Entity, type EventType, type Schema, type Sim } from '../../../core/index.ts';
import { compileContent, findByName, loadContent, loadLevel } from '../../../content/index.ts';
import { formatError } from '../../../content/errors.ts';
import { scenePlugin } from '../../../scene/index.ts';
import { physicsPlugin } from '../../../physics/index.ts';
import { navPlugin } from '../../../nav/index.ts';
import { aiPlugin } from '../../../ai/index.ts';
import { Health, kitCommon } from '../../../kit-common/sim/index.ts';
import { MeleeAttackKind, type FighterState, type ThirdPersonSim } from '../sim/names.ts';

const CONTENT = `
third-person-camera "follow"
model "fighter" file="" rigged=#true {
    clip "attack" duration=0.8 loop=#false
    clip "hurt" duration=0.5 loop=#false
}
melee-attack "blade" damage=20 reach=1.8 arc=120 hit-from=0.5 hit-to=0.75 cooldown=0.5 duration=0.4
melee-attack "club" damage=10 reach=1.6 arc=100 hit-from=0.5 hit-to=0.7 cooldown=0.1 duration=0.6
prefab "ground" {
    collider "box" {
        size 80 0.1 80
        offset 0 -0.05 0
    }
    nav-grid cell=0.5 radius=0.3 {
        size 80 80
    }
}
prefab "hero" {
    art-model "fighter"
    animator
    character-body radius=0.3 height=1.7
    tps-player camera="follow" speed=5 lock-range=12
    melee attack="blade"
    health hp=100 max=100
    team "hero"
}
prefab "loyal" {
    character-body radius=0.3 height=1.7
    tps-player camera="follow" lock-range=12 relock=#false player=1
    melee attack="blade"
    health hp=100 max=100
    team "hero"
}
prefab "dummy" {
    character-body radius=0.35 height=1.7
    melee attack="club"
    health hp=100 max=100
    team "pit"
}
prefab "rock" {
    character-body radius=0.35 height=1.7
    melee attack="club" stagger=#false
    health hp=100 max=100
    team "pit"
}
prefab "wide" {
    character-body radius=0.9 height=1.7
    health hp=100 max=100
    team "pit"
}
prefab "friend" {
    character-body radius=0.35 height=1.7
    health hp=100 max=100
    team "hero"
}
prefab "grunt" {
    character-body radius=0.35 height=1.7
    nav-agent "path" speed=3 radius=0.35
    brain "tps-enemy"
    tps-enemy notice=10 rest=2 rest-jitter=0 crowd=1 space=3
    melee attack="club"
    health hp=40 max=40 linger=-1
    team "pit"
}
prefab "restless" {
    character-body radius=0.35 height=1.7
    nav-agent "path" speed=3 radius=0.35
    brain "tps-enemy"
    tps-enemy notice=20 rest=0.5 rest-jitter=0.5 crowd=2 space=3
    melee attack="club"
    health hp=40 max=40 linger=-1
    team "pit"
}
level "alone" {
    spawn "ground"
    spawn "hero" name="hero" {
        at 0 0 0
    }
}
level "duel" {
    spawn "ground"
    spawn "hero" name="hero" {
        at 0 0 0
    }
    spawn "dummy" name="front" {
        at 0 0 1.5
    }
    spawn "dummy" name="behind" {
        at 0 0 -1.5
    }
    spawn "friend" name="friend" {
        at 0.9 0 1.1
    }
    spawn "rock" name="rock" {
        at 12 0 12
    }
    spawn "wide" name="wide" {
        at -12 0 12
    }
}
level "lock" {
    spawn "ground"
    spawn "hero" name="hero" {
        at 0 0 0
    }
    spawn "dummy" name="north" {
        at 0 0 -6
    }
    spawn "dummy" name="east" {
        at 4 0 0
    }
    spawn "dummy" name="far" {
        at 0 0 30
    }
    spawn "friend" name="friend" {
        at 0 0 -2
    }
}
level "loyal" {
    spawn "ground"
    spawn "loyal" name="hero" {
        at 0 0 0
    }
    spawn "dummy" name="north" {
        at 0 0 -6
    }
    spawn "dummy" name="east" {
        at 4 0 0
    }
}
level "pack" {
    spawn "ground"
    spawn "hero" name="hero" {
        at 0 0 0
    }
    spawn "grunt" name="a" {
        at -4 0 -8
    }
    spawn "grunt" name="b" {
        at 0 0 -8
    }
    spawn "grunt" name="c" {
        at 4 0 -8
    }
}
level "one" {
    spawn "ground"
    spawn "hero" name="hero" {
        at 0 0 0
    }
    spawn "grunt" name="a" {
        at 0 0 -16
    }
}
level "fight" {
    spawn "ground"
    spawn "hero" name="hero" {
        at 0 0 0
    }
    spawn "restless" name="a" {
        at -5 0 -8
    }
    spawn "restless" name="b" {
        at 1 0 -9
    }
    spawn "restless" name="c" {
        at 6 0 7
    }
}
`;

/** Ticks a second in the checks. */
export const RATE = 60;

/** One world with a module in it, and short ways to look at it. */
export class Stage {
  readonly sim: Sim;
  readonly module: ThirdPersonSim;

  constructor(sim: Sim, module: ThirdPersonSim) {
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

  /** Puts an entity somewhere else, as a level rule could. */
  put(name: string, x: number, y: number, z: number): void { this.at(name).set(x, y, z); }

  /** Kills outright, with no blow struck. */
  kill(name: string): void {
    const h = this.world.get(this.named(name), Health)!;
    h.hp = 0;
    h.dead = true;
  }

  fighter(name: string): FighterState {
    const f = this.module.fighter(this.world, this.named(name));
    if (f === undefined) throw new Error(`fighter() says "${name}" does not fight, but it has a melee component`);
    return f;
  }

  target(): Entity { return this.module.target(this.world, this.hero); }
  facing(): number { return this.module.facing(this.world, this.hero); }

  /** Every event of a type from now on, with the tick it came in. */
  heard<S extends Schema>(type: EventType<S>): { tick: number; data: any }[] {
    const out: { tick: number; data: any }[] = [];
    this.sim.on(type, (data) => out.push({ tick: this.world.tick, data: { ...(data as object) } }));
    return out;
  }
}

/** A world of the checks with `level` loaded and settled for two ticks. */
export async function stage(module: ThirdPersonSim, level: string, settle = 2): Promise<Stage> {
  const plugins = [scenePlugin, await physicsPlugin(), await navPlugin(), aiPlugin(), kitCommon, module.plugin];
  const result = compileContent([{ name: 'game', files: [{ path: 'content/checks.kdl', text: CONTENT }] }], plugins);
  if (result.content === undefined) throw new Error(`the contract's KDL does not compile with this module:\n${result.errors.map(formatError).join('\n')}`);
  const content = loadContent(result.content);
  content.get(MeleeAttackKind, 'blade'); // throws when the module left the record type out
  const sim = createSim({ content, plugins, seed: 1, tickRate: RATE });
  loadLevel(sim.world, level);
  sim.tick(settle);
  return new Stage(sim, module);
}

/** Fails the check with the rule in words. */
export function must(holds: boolean, rule: string): asserts holds {
  if (!holds) throw new Error(rule);
}

/** Fails the check unless `value` is within `slack` of `wanted`. */
export function near(value: number, wanted: number, slack: number, what: string): void {
  must(Math.abs(value - wanted) <= slack, `${what}: expected ${round(wanted)} (within ${slack}), got ${round(value)}`);
}

/** The same for angles, which wrap round. */
export function nearAngle(value: number, wanted: number, slack: number, what: string): void {
  must(Math.abs(wrapAngle(value - wanted)) <= slack, `${what}: expected a heading of ${round(wanted)} (within ${slack}), got ${round(value)}`);
}

const round = (n: number): number => Math.round(n * 1000) / 1000;
