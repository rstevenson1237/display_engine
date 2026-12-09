// display-engine/kit-fps: the first-person kit for pages (docs/design/E11-first-person-kit.md section 3): the
// simulation half, the controls, the weapon view and the HUD's values. Game sim code imports display-engine/kit-fps/sim.

export * from './sim/index.ts';
export { fpsControls, findPlayer, type FpsControls, type FpsControlsOptions } from './controls.ts';
export { weaponView, type WeaponView } from './weapon-view.ts';
export { fpsHud } from './hud.ts';
