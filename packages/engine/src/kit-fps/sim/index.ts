// display-engine/kit-fps/sim: the simulation half of the first-person kit (docs/design/E11-first-person-kit.md
// section 3.1): the player's movement, firing and use from commands, and the enemies' state machine.
// Not a released entry point: the example module of the first-person contract (docs/design/E31-kits-as-examples.md).

export {
  FpsPlayer, FpsMove, FpsJump, FpsFire, FpsUse, FpsSwitch, PlayerDied, eyeHeight, aimOf, fpsMoveSystem, fpsActionsSystem,
  fpsNoiseSystem, fpsDeathsSystem,
} from './player.ts';
export { FpsEnemy, fpsEnemyMachine, fpsEnemyAlarmSystem, attackRange } from './enemy.ts';
export { WeaponViewKind } from '../../contracts/first-person/sim/names.ts';
export { kitFps, kitFpsContent, kitFpsModule } from './plugin.ts';
export { FpsBot, type FpsBotOptions, type BotSend, type BotState } from './bot.ts';
