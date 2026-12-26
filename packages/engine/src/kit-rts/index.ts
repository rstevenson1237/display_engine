// display-engine/kit-rts: the strategy kit for pages (docs/design/E14-strategy-kit.md section 3): the simulation half,
// the controls, the overlay of discs, health bars and tracers, the fog view, the minimap and the HUD. Game sim code
// imports display-engine/kit-rts/sim.
// Not a released entry point: the example module of the strategy contract (docs/design/E31-kits-as-examples.md).

import { type StrategyView } from '../contracts/strategy/view.ts';
import { rtsControls } from './controls.ts';
import { fogView } from './fog-view.ts';
import { rtsHud } from './hud.ts';
import { rtsMinimap } from './minimap.ts';
import { rtsOverlay } from './overlay.ts';

export * from './sim/index.ts';
export {
  type ControlMode, type ControlRequest, type FogView, type OverlayStats, type Picked, type RtsControls, type RtsControlsOptions, type RtsHud,
  type RtsMinimap, type RtsOverlay,
} from '../contracts/strategy/view.ts';
export { groundPoint, pick, drawnAt } from './ground.ts';
export { rtsControls, selectionTypes } from './controls.ts';
export { rtsOverlay } from './overlay.ts';
export { fogView } from './fog-view.ts';
export { rtsMinimap } from './minimap.ts';
export { rtsHud } from './hud.ts';

/** This kit's view half as the strategy contract describes one (docs/design/E29-strategy-contract.md). */
export const kitRtsView: StrategyView = { controls: rtsControls, hud: rtsHud, overlay: rtsOverlay, fog: fogView, minimap: rtsMinimap };
