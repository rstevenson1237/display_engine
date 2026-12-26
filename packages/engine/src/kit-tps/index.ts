// display-engine/kit-tps: the third-person kit for pages (docs/design/E13-third-person-kit.md section 2): the
// simulation half, the controls and the HUD's values.
// Not a released entry point: a second module of the third-person contract (docs/design/E31-kits-as-examples.md).

import { type ThirdPersonView } from '../contracts/third-person/index.ts';
import { findTpsPlayer, tpsControls } from './controls.ts';
import { tpsHud } from './hud.ts';

export * from './sim/index.ts';
export { tpsControls, findTpsPlayer, type TpsControls, type TpsControlsOptions } from './controls.ts';
export { tpsHud, type TpsHud } from './hud.ts';

/** This kit's view half as the third-person contract describes one (docs/design/E23-contract-trial.md). */
export const kitTpsView: ThirdPersonView = { controls: tpsControls, hud: tpsHud, findPlayer: findTpsPlayer };
