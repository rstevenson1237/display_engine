// The kit-tps plugin (docs/design/E13-third-person-kit.md section 2): content configs list `kitTpsContent`; sims and
// pages list `kitTps` after `kitCommon`. Enemies need the nav and ai plugins.

import { type Plugin } from '../../core/index.ts';
import { type ThirdPersonSim } from '../../contracts/third-person/sim/names.ts';
import { TpsEnemy, tpsEnemyAlarmSystem, tpsEnemyMachine } from './enemy.ts';
import { Melee, meleeAttack, MeleeAttackKind, meleeSystem, Staggered, Struck, Swing, swingThreatens } from './melee.ts';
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

/** This kit as the third-person contract describes one (docs/design/E23-contract-trial.md). */
export const kitTpsModule: ThirdPersonSim = {
  content: kitTpsContent,
  plugin: kitTps,
  Player: TpsPlayer,
  Melee,
  Enemy: TpsEnemy,
  target: (world, player) => world.get(player, TpsPlayer)?.target ?? 0,
  facing: (world, player) => world.get(player, TpsPlayer)?.facing ?? 0,
  fighter(world, e) {
    const m = world.get(e, Melee);
    if (m === undefined) return undefined;
    return {
      doing: m.stun > 0 ? 'staggered' : m.swing >= 0 ? 'swinging' : m.wait > 0 ? 'resting' : 'free',
      seconds: Math.max(0, m.swing),
      aim: m.aim,
      threatens: swingThreatens(world, e),
    };
  },
  attack: meleeAttack,
};
