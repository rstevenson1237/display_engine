// The small world the contract's checks run in: its content, and a sim with a module's plugin in it.

import { type Vector3 } from 'three';
import { createSim, Transform, type Entity, type EventType, type Schema, type Sim } from '../../../core/index.ts';
import { compileContent, findByName, loadContent, loadLevel } from '../../../content/index.ts';
import { formatError } from '../../../content/errors.ts';
import { scenePlugin } from '../../../scene/index.ts';
import { physicsPlugin } from '../../../physics/index.ts';
import { navPlugin } from '../../../nav/index.ts';
import { aiPlugin } from '../../../ai/index.ts';
import { Armed, Health, kitCommon } from '../../../kit-common/sim/index.ts';
import { RATE } from '../../checking.ts';
import { WeaponViewKind, type FirstPersonSim } from '../sim/names.ts';

const CONTENT = `
first-person-camera "eyes" eye-height=1.4
weapon "pistol" mode="hitscan" damage=10 range=30 cooldown=0.3 ready=0 loudness=20
weapon "quiet" mode="hitscan" damage=10 range=30 cooldown=0.3 ready=0
weapon "spare" mode="hitscan" damage=10 range=30 cooldown=0.3 ready=0
weapon "wand" mode="hitscan" damage=34 range=30 cooldown=0.5
weapon "claws" mode="hitscan" damage=10 range=1.6 cooldown=0.5
weapon "gun" mode="hitscan" damage=1 range=20 cooldown=0.1
weapon "bow" mode="hitscan" damage=3 range=20 cooldown=0.8
weapon-view "pistol" {
    part "box"
}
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
prefab "vault" {
    collider "box" {
        size 0.2 2.5 1.6
    }
    rigid-body "kinematic"
    door locked-by="key" lift=2.4 time=0.5
}
prefab "hero" {
    character-body radius=0.3 height=1.7
    fps-player camera="eyes" speed=5 reach=2
    health hp=100 max=100
    team "heroes"
    armed weapon="pistol"
    arsenal "quiet" "spare"
    collector
    noticeable eye=1.4
}
prefab "rigless" {
    character-body radius=0.3 height=1.7
    fps-player player=1
    health hp=100 max=100
    team "heroes"
    armed weapon="pistol"
}
prefab "explorer" {
    character-body radius=0.3 height=1.7
    fps-player camera="eyes" speed=4 reach=2
    health hp=100 max=100
    team "heroes"
    armed weapon="wand"
    noticeable eye=1.4
}
prefab "dummy" {
    character-body radius=0.35 height=1.7
    health hp=100 max=100
    team "crypt"
}
prefab "ghoul" {
    character-body radius=0.3 height=1.7
    nav-agent "path" speed=3 radius=0.3
    sight range=12 fov=120 eye=1.5 every=2
    hearing range=25
    brain "fps-enemy"
    fps-enemy give-up=2 repath=0.5 alert=8 aim-error=0
    health hp=100 max=100
    team "crypt"
    armed weapon="claws"
}
prefab "stranger" {
    character-body radius=0.3 height=1.7
    nav-agent "path" speed=3 radius=0.3
    sight range=12 fov=120 eye=1.5 every=2
    brain "fps-enemy"
    fps-enemy
    health hp=100 max=100
    team "wild"
    armed weapon="claws"
}
prefab "gunner" {
    character-body radius=0.3 height=1.7
    nav-agent "path" speed=3 radius=0.3
    sight range=16 fov=120 eye=1.5 every=2
    brain "fps-enemy"
    fps-enemy attack-range=8 aim-error=0
    health hp=100 max=100
    team "crypt"
    armed weapon="gun" eye=1.3
}
prefab "shaky" {
    character-body radius=0.3 height=1.7
    nav-agent "path" speed=3 radius=0.3
    sight range=16 fov=120 eye=1.5 every=2
    brain "fps-enemy"
    fps-enemy attack-range=8 aim-error=10
    health hp=100 max=100
    team "crypt"
    armed weapon="gun" eye=1.3
}
prefab "turret" {
    character-body radius=0.3 height=1.7
    sight range=16 fov=120 eye=1.5 every=2
    brain "fps-enemy"
    fps-enemy aim-error=0
    health hp=100 max=100
    team "crypt"
    armed weapon="gun"
}
prefab "keeper" {
    character-body radius=0.3 height=1.7
    nav-agent "path" speed=3 radius=0.3
    sight range=12 fov=160 eye=1.5 every=2
    hearing range=25
    brain "fps-enemy"
    fps-enemy give-up=3 alert=4 aim-error=6
    health hp=60 max=60
    team "crypt"
    armed weapon="bow"
}
level "alone" {
    spawn "ground"
    spawn "hero" name="hero" {
        at 0 0 0
        facing 180
    }
}
level "range" {
    spawn "ground"
    spawn "hero" name="hero" {
        at 0 0 0
        facing 180
    }
    spawn "rigless" name="rigless" {
        at 12 0 0
        facing 180
    }
    spawn "wall" {
        at 0 0 -5
    }
    spawn "wall" {
        at 12 0 -5
    }
    spawn "dummy" name="east" {
        at 6 0 0
    }
}
level "doors" {
    spawn "ground"
    spawn "hero" name="hero" {
        at 0 0 0
        facing 180
    }
    spawn "gate" name="near" {
        at 1.5 0 0
    }
    spawn "gate" name="far" {
        at -3.5 0 0
    }
    spawn "vault" name="vault" {
        at 1.5 0 10
    }
    spawn "wall" {
        at 0 0 -20.9
    }
    spawn "gate" name="hidden" {
        at 0 0 -21.4
        facing 90
    }
}
level "hunt" {
    spawn "ground"
    spawn "hero" name="hero" {
        at 0 0 0
        facing 180
    }
    spawn "ghoul" name="a" {
        at 0 0 -10
    }
}
level "behind" {
    spawn "ground"
    spawn "hero" name="hero" {
        at 0 0 0
        facing 180
    }
    spawn "wall" {
        at 0 0 -5
    }
    spawn "ghoul" name="a" {
        at 0 0 -10
    }
    spawn "dummy" name="friend" {
        at 3 0 -10
    }
}
// Everyone looks away from the hero.
level "backs" {
    spawn "ground"
    spawn "hero" name="hero" {
        at 0 0 0
        facing 180
    }
    spawn "ghoul" name="a" {
        at 0 0 -10
        facing 180
    }
    spawn "ghoul" name="b" {
        at 6 0 -10
        facing 180
    }
    spawn "ghoul" name="c" {
        at -10 0 -10
        facing 180
    }
    spawn "stranger" name="d" {
        at 0 0 -14
        facing 180
    }
}
level "guns" {
    spawn "ground"
    spawn "hero" name="hero" {
        at 0 0 0
        facing 180
    }
    spawn "gunner" name="a" {
        at 0 0 -14
    }
}
level "shaky" {
    spawn "ground"
    spawn "hero" name="hero" {
        at 0 0 0
        facing 180
    }
    spawn "shaky" name="a" {
        at 0 0 -5
    }
}
level "turret" {
    spawn "ground"
    spawn "hero" name="hero" {
        at 0 0 0
        facing 180
    }
    spawn "turret" name="a" {
        at 0 0 -10
    }
}
// Two rooms with a shut door between them: one keeper in the first, two in the second, and the way out behind them.
level "house" {
    spawn "ground"
    spawn "explorer" name="hero" {
        at 0 0 6
        facing 180
    }
    spawn "wall" {
        at -10.75 0 -4
        shape {
            size 20 3 0.4
        }
    }
    spawn "wall" {
        at 10.75 0 -4
        shape {
            size 20 3 0.4
        }
    }
    spawn "gate" name="door" {
        at 0 0 -4
        facing 90
    }
    spawn "keeper" name="a" {
        at 4 0 -2
    }
    spawn "keeper" name="b" {
        at -4 0 -12
    }
    spawn "keeper" name="c" {
        at 5 0 -14
    }
    anchor "far" {
        at 0 0 -18
    }
}
`;

/** One world with a module in it, and short ways to look at it. */
export class Stage {
  readonly sim: Sim;
  readonly module: FirstPersonSim;

  constructor(sim: Sim, module: FirstPersonSim) {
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

/** A world of the checks with `level` loaded and settled for two ticks. */
export async function stage(module: FirstPersonSim, level: string, settle = 2): Promise<Stage> {
  const plugins = [scenePlugin, await physicsPlugin(), await navPlugin(), aiPlugin(), kitCommon, module.plugin];
  const result = compileContent([{ name: 'game', files: [{ path: 'content/checks.kdl', text: CONTENT }] }], plugins);
  if (result.content === undefined) throw new Error(`the contract's KDL does not compile with this module:\n${result.errors.map(formatError).join('\n')}`);
  const content = loadContent(result.content);
  content.get(WeaponViewKind, 'pistol'); // throws when the module left the record type out
  const sim = createSim({ content, plugins, seed: 1, tickRate: RATE });
  loadLevel(sim.world, level);
  sim.tick(settle);
  return new Stage(sim, module);
}
