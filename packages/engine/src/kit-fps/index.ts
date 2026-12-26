// display-engine/kit-fps: the first-person kit for pages (docs/design/E11-first-person-kit.md section 3): the
// simulation half, the controls, the weapon view and the HUD's values. Game sim code imports display-engine/kit-fps/sim.
// Not a released entry point: the example module of the first-person contract (docs/design/E31-kits-as-examples.md).

import { type FirstPersonView } from '../contracts/first-person/index.ts';
import { findPlayer, fpsControls } from './controls.ts';
import { fpsHud } from './hud.ts';
import { weaponView } from './weapon-view.ts';

export * from './sim/index.ts';
export { fpsControls, findPlayer, type FpsControls, type FpsControlsOptions } from './controls.ts';
export { weaponView, type WeaponView } from './weapon-view.ts';
export { fpsHud, type FpsHud } from './hud.ts';

/** This kit's view half as the first-person contract describes one (docs/design/E28-first-person-contract.md). */
export const kitFpsView: FirstPersonView = { controls: fpsControls, hud: fpsHud, weapon: weaponView, findPlayer };
