// The kit-fps plugin (docs/design/E11-first-person-kit.md section 3.1): content configs list `kitFpsContent`; sims and
// pages list `kitFps` after `kitCommon`. Enemies need the nav and ai plugins.

import { type Plugin } from '../../core/index.ts';
import { WeaponViewKind, type FirstPersonSim } from '../../contracts/first-person/sim/names.ts';
import { FpsEnemy, fpsEnemyAlarmSystem, fpsEnemyMachine } from './enemy.ts';
import {
  eyeHeight, FpsFire, FpsJump, FpsMove, FpsPlayer, FpsSwitch, FpsUse, fpsActionsSystem, fpsDeathsSystem, fpsMoveSystem, fpsNoiseSystem,
} from './player.ts';

export const kitFpsContent: Plugin = {
  name: 'kit-fps',
  components: [FpsPlayer, FpsEnemy],
  commands: [FpsMove, FpsJump, FpsFire, FpsUse, FpsSwitch],
  kinds: [WeaponViewKind],
};

export const kitFps: Plugin = {
  ...kitFpsContent,
  requires: ['kit-common', 'physics', 'nav', 'ai'],
  systems: [fpsEnemyAlarmSystem, fpsEnemyMachine, fpsMoveSystem, fpsActionsSystem, fpsNoiseSystem, fpsDeathsSystem],
};

/** This kit as the first-person contract describes one (docs/design/E28-first-person-contract.md). */
export const kitFpsModule: FirstPersonSim = {
  content: kitFpsContent,
  plugin: kitFps,
  Player: FpsPlayer,
  Enemy: FpsEnemy,
  eyeHeight,
};
