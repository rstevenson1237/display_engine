// display-engine/kit-fps-player: the kit's first-person player for pages (docs/design/E11-first-person-kit.md section 3): the
// simulation half, the controls, the weapon view and the HUD's values. Game sim code imports display-engine/kit-fps-player/sim.
// Not a released entry point: the example module of the fps-player contract (docs/design/E31-kits-as-examples.md).

import { type FpsPlayerView } from '../contracts/fps-player/index.ts';
import { findPlayer, fpsControls } from './controls.ts';
import { fpsHud } from './hud.ts';
import { weaponView } from './weapon-view.ts';

export * from './sim/index.ts';
export { fpsControls, findPlayer, type FpsControls, type FpsControlsOptions } from './controls.ts';
export { weaponView, type WeaponView } from './weapon-view.ts';
export { fpsHud, type FpsHud } from './hud.ts';

/** The kit's page half as the contract describes one (docs/design/E33-first-person-modules.md). */
export const kitFpsPlayerView: FpsPlayerView = { controls: fpsControls, hud: fpsHud, weapon: weaponView, findPlayer };
