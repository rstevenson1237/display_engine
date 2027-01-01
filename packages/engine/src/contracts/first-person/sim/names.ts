// The first-person package (docs/design/E33-first-person-modules.md section 1): what a whole first-person game is made of, and
// the function that joins its modules. The rule that only the whole can break is in
// packages/engine/contracts/first-person/SKILL.md.

import { type Plugin } from '../../../core/index.ts';
import { type FpsEnemySim } from '../../fps-enemy/sim/index.ts';
import { type FpsPlayerSim } from '../../fps-player/sim/index.ts';

/** The package's version. It rises when modules that passed its checks before may no longer pass. */
export const FIRST_PERSON_CONTRACT = 2;

/** A player module and an enemy module, ready to list in a game. */
export interface FirstPersonSim {
  player: FpsPlayerSim;
  enemy: FpsEnemySim;
  /** The modules' names, for `plugins` in `content.config.ts`. */
  content: readonly Plugin[];
  /** The modules with their systems, for a sim or a page. */
  plugins: readonly Plugin[];
}

/** Joins the two modules. Neither needs the other, so any two that pass their own checks go together. */
export function firstPersonOf(player: FpsPlayerSim, enemy: FpsEnemySim): FirstPersonSim {
  return { player, enemy, content: [enemy.content, player.content], plugins: [enemy.plugin, player.plugin] };
}
