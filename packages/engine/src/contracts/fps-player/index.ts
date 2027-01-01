// display-engine/contracts/fps-player: the first-person player's contract for pages: the simulation half's names, and the shape
// of the controls, the HUD and the held weapon (docs/design/E33-first-person-modules.md). The rules are in
// contracts/fps-player/SKILL.md.

export * from './sim/index.ts';
export {
  type FpsControls, type FpsControlsOptions, type FpsHud, type FpsHudOptions, type FpsPlayerView, type WeaponView, type WeaponViewOptions,
} from './view.ts';
