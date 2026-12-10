// The kit-tps plugin (docs/design/E13-third-person-kit.md section 2): content configs list `kitTpsContent`; sims and
// pages list `kitTps` after `kitCommon`. Enemies need the nav and ai plugins.

import { type Plugin } from '../../core/index.ts';
import { TpsEnemy, tpsEnemyAlarmSystem, tpsEnemyMachine } from './enemy.ts';
import { Melee, MeleeAttackKind, meleeSystem, Staggered, Struck, Swing } from './melee.ts';
import {
  Dodged, TpsAttack, TpsDodge, TpsJump, TpsLock, TpsMove, TpsPlayer, tpsActionsSystem, tpsDeathsSystem, tpsLockSystem, tpsMoveSystem,
} from './player.ts';

export const kitTpsContent: Plugin = {
  name: 'kit-tps',
  components: [TpsPlayer, TpsEnemy, Melee],
  commands: [TpsMove, TpsJump, TpsAttack, TpsLock, TpsDodge],
  events: [Swing, Struck, Staggered, Dodged],
  kinds: [MeleeAttackKind],
};

export const kitTps: Plugin = {
  ...kitTpsContent,
  requires: ['kit-common', 'physics', 'nav', 'ai'],
  systems: [tpsEnemyAlarmSystem, tpsEnemyMachine, tpsMoveSystem, tpsActionsSystem, meleeSystem, tpsLockSystem,
    tpsDeathsSystem],
};
