// display-engine/kit-tps: the third-person kit for pages (docs/design/E13-third-person-kit.md section 2): the
// simulation half, the controls and the HUD's values. Game sim code imports display-engine/kit-tps/sim.

export * from './sim/index.ts';
export { tpsControls, findTpsPlayer, type TpsControls, type TpsControlsOptions } from './controls.ts';
export { tpsHud, type TpsHud } from './hud.ts';
