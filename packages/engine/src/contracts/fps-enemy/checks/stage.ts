// The small world the enemy contract's checks run in. What the enemies hunt is a stand-in: no player module is in it.

import { makeStage, type Stage as AnyStage } from '../../first-person-stage.ts';
import { type FpsEnemySim } from '../sim/names.ts';
import { standIn } from './stand-in.ts';

const CONTENT = `
weapon "wand" mode="hitscan" damage=34 range=30 cooldown=0.5
weapon "claws" mode="hitscan" damage=10 range=1.6 cooldown=0.5
weapon "gun" mode="hitscan" damage=1 range=20 cooldown=0.1
weapon "bow" mode="hitscan" damage=3 range=20 cooldown=0.8
prefab "hero" {
    character-body radius=0.3 height=1.7
    stand-in speed=4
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
// Two rooms with a gap between them: one keeper in the first and two in the second.
level "rooms" {
    spawn "ground"
    spawn "hero" name="hero" {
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
    spawn "keeper" name="a" {
        at 4 0 -2
    }
    spawn "keeper" name="b" {
        at -4 0 -12
    }
    spawn "keeper" name="c" {
        at 5 0 -14
    }
}
`;

export type Stage = AnyStage<FpsEnemySim>;

/** A world of the checks with `level` loaded and settled for two ticks. */
export const stage = (module: FpsEnemySim, level: string, settle = 2): Promise<Stage> =>
  makeStage(module, [module.plugin, standIn], CONTENT, level, settle);
