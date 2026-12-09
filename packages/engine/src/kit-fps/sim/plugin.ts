// The kit-fps plugin (docs/design/E11-first-person-kit.md section 3.1): content configs list `kitFpsContent`; sims and
// pages list `kitFps` after `kitCommon`. Enemies need the nav and ai plugins.

import { type Plugin } from '../../core/index.ts';
import { FpsEnemy, fpsEnemyAlarmSystem, fpsEnemyMachine } from './enemy.ts';
import { WeaponViewKind } from './kinds.ts';
import {
  FpsFire, FpsJump, FpsMove, FpsPlayer, FpsUse, fpsActionsSystem, fpsDeathsSystem, fpsMoveSystem, fpsNoiseSystem,
  PlayerDied,
} from './player.ts';

export const kitFpsContent: Plugin = {
  name: 'kit-fps',
  components: [FpsPlayer, FpsEnemy],
  commands: [FpsMove, FpsJump, FpsFire, FpsUse],
  events: [PlayerDied],
  kinds: [WeaponViewKind],
};

export const kitFps: Plugin = {
  ...kitFpsContent,
  requires: ['kit-common', 'physics', 'nav', 'ai'],
  systems: [fpsEnemyAlarmSystem, fpsEnemyMachine, fpsMoveSystem, fpsActionsSystem, fpsNoiseSystem, fpsDeathsSystem],
};
