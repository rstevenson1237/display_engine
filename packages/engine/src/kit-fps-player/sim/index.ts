// display-engine/kit-fps-player/sim: the simulation half of the kit's first-person player (docs/design/E11-first-person-kit.md
// section 3.1): movement, firing and use from commands.
// Not a released entry point: the example module of the fps-player contract (docs/design/E31-kits-as-examples.md).

export {
  FpsPlayer, FpsMove, FpsJump, FpsFire, FpsUse, FpsSwitch, PlayerDied, eyeHeight, aimOf, fpsMoveSystem, fpsActionsSystem,
  fpsNoiseSystem, fpsDeathsSystem,
} from './player.ts';
export { WeaponViewKind } from '../../contracts/fps-player/sim/names.ts';
export { kitFpsPlayer, kitFpsPlayerContent, kitFpsPlayerModule } from './plugin.ts';
