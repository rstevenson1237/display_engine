// The kit's player plugin (docs/design/E11-first-person-kit.md section 3.1): content configs list `kitFpsPlayerContent`; sims
// and pages list `kitFpsPlayer` after `kitCommon`.

import { type Plugin } from '../../core/index.ts';
import { WeaponViewKind, type FpsPlayerSim } from '../../contracts/fps-player/sim/names.ts';
import {
  eyeHeight, FpsFire, FpsJump, FpsMove, FpsPlayer, FpsSwitch, FpsUse, fpsActionsSystem, fpsDeathsSystem, fpsMoveSystem, fpsNoiseSystem,
} from './player.ts';

export const kitFpsPlayerContent: Plugin = {
  name: 'fps-player',
  components: [FpsPlayer],
  commands: [FpsMove, FpsJump, FpsFire, FpsUse, FpsSwitch],
  kinds: [WeaponViewKind],
};

export const kitFpsPlayer: Plugin = {
  ...kitFpsPlayerContent,
  requires: ['kit-common', 'physics', 'ai'],
  systems: [fpsMoveSystem, fpsActionsSystem, fpsNoiseSystem, fpsDeathsSystem],
};

/** The kit's player as the contract describes one (docs/design/E33-first-person-modules.md). */
export const kitFpsPlayerModule: FpsPlayerSim = { content: kitFpsPlayerContent, plugin: kitFpsPlayer, Player: FpsPlayer, eyeHeight };
