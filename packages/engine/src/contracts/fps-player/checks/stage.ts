// The small world the player contract's checks run in. Its targets stand still: no enemy module is in it.

import { contentOf } from '../../../content/index.ts';
import { makeStage, type Stage as AnyStage } from '../../first-person-stage.ts';
import { WeaponViewKind, type FpsPlayerSim } from '../sim/names.ts';

const CONTENT = `
weapon "quiet" mode="hitscan" damage=10 range=30 cooldown=0.3 ready=0
weapon "spare" mode="hitscan" damage=10 range=30 cooldown=0.3 ready=0
weapon "wand" mode="hitscan" damage=34 range=30 cooldown=0.5
weapon-view "pistol" {
    part "box"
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
    armed weapon="pistol"
}
prefab "target" {
    character-body radius=0.35 height=1.7
    health hp=60 max=60
    team "crypt"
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
// Two rooms with a shut door between them, a target in the first and two in the second, and the way out behind them.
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
    spawn "target" name="a" {
        at 4 0 -2
    }
    spawn "target" name="b" {
        at -4 0 -12
    }
    spawn "target" name="c" {
        at 5 0 -14
    }
    anchor "far" {
        at 0 0 -18
    }
}
`;

export type Stage = AnyStage<FpsPlayerSim>;

/** A world of the checks with `level` loaded and settled for two ticks. */
export async function stage(module: FpsPlayerSim, level: string, settle = 2): Promise<Stage> {
  const s = await makeStage(module, [module.plugin], CONTENT, level, settle);
  contentOf(s.world).content.get(WeaponViewKind, 'pistol'); // throws when the module left the record type out
  return s;
}
