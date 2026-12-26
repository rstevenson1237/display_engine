// display-engine/kit-tps/sim: the simulation half of the third-person kit (docs/design/E13-third-person-kit.md
// section 2): the player's movement, swings and target lock from commands, melee attacks timed from clip data, and the
// enemies' state machine.
// Not a released entry point: a second module of the third-person contract (docs/design/E31-kits-as-examples.md).

export {
  TpsPlayer, TpsMove, TpsJump, TpsAttack, TpsLock, TpsDodge, Dodged, lockTarget, switchTarget, tpsMoveSystem, tpsActionsSystem, tpsLockSystem,
  tpsDeathsSystem,
} from './player.ts';
export {
  Melee, MeleeAttackKind, Swing, Struck, Staggered, meleeAttack, stagger, clipLength, attackOf, swingThreatens,
  headingOf, headingTo, meleeSystem,
} from './melee.ts';
export { TpsEnemy, tpsEnemyMachine, tpsEnemyAlarmSystem } from './enemy.ts';
export { kitTps, kitTpsContent, kitTpsModule } from './plugin.ts';
export { TpsBot, type TpsBotOptions, type TpsBotSend, type TpsBotState } from './bot.ts';
export { PlayerDied } from '../../kit-common/sim/index.ts';
