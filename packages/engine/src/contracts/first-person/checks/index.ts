// display-engine/contracts/first-person/checks: what only a whole first-person game can show
// (docs/design/E33-first-person-modules.md). Each module's own rules are in its own checks.
//
//   for (const c of firstPersonChecks) it(`${c.rule} ${c.name}`, () => c.run(firstPerson), 60_000);

import { alive, Door } from '../../../kit-common/sim/index.ts';
import { must, RATE, type ContractCheck } from '../../checking.ts';
import { makeStage } from '../../first-person-stage.ts';
import { FirstPersonBot } from '../../fps-player/sim/index.ts';
import { type FirstPersonSim } from '../sim/names.ts';

const CONTENT = `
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
prefab "explorer" {
    character-body radius=0.3 height=1.7
    fps-player camera="eyes" speed=4 reach=2
    health hp=100 max=100
    team "heroes"
    armed weapon="wand"
    noticeable eye=1.4
}
weapon "wand" mode="hitscan" damage=34 range=30 cooldown=0.5
weapon "bow" mode="hitscan" damage=3 range=20 cooldown=0.8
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

const checks: ContractCheck<FirstPersonSim>[] = [];
const check = (rule: string, name: string, run: (module: FirstPersonSim) => Promise<void>): void => {
  checks.push({ rule, name, run });
};

export { type ContractCheck };

/** Every check of the package, in the order of its rules. */
export const firstPersonChecks: readonly ContractCheck<FirstPersonSim>[] = checks;

check('W1', 'the scripted player shoots its way through two rooms and a door', async (m) => {
  const s = await makeStage(m, m.plugins, CONTENT, 'house');
  const bot = new FirstPersonBot(m.player, { player: 'hero' });
  while (bot.state !== 'arrived' && alive(s.world, s.hero) && s.world.tick < 60 * RATE) {
    bot.step(s.world, (type, data) => s.sim.send(type, data as never));
    s.sim.tick();
  }
  must(alive(s.world, s.hero), 'the scripted player died');
  must(bot.state === 'arrived', `it must reach the far side within a minute; it is ${bot.state}`);
  must(s.world.get(s.named('door'), Door)!.open, 'it must have opened the door');
  must(['a', 'b', 'c'].every((n) => !alive(s.world, s.named(n))), 'the three keepers must have fallen on the way');
});
