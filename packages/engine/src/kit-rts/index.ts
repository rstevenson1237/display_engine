// display-engine/kit-rts: the strategy kit for pages (docs/design/E14-strategy-kit.md section 3): the simulation half,
// the controls, the overlay of discs, health bars and tracers, the fog view, the minimap and the HUD. Game sim code
// imports display-engine/kit-rts/sim.

export * from './sim/index.ts';
export { groundPoint, pick, drawnAt, type Picked } from './ground.ts';
export {
  rtsControls, selectionTypes, type RtsControls, type RtsControlsOptions, type ControlMode, type ControlRequest,
} from './controls.ts';
export { rtsOverlay, type RtsOverlay, type OverlayStats } from './overlay.ts';
export { fogView, type FogView } from './fog-view.ts';
export { rtsMinimap, type RtsMinimap } from './minimap.ts';
export { rtsHud, type RtsHud } from './hud.ts';
