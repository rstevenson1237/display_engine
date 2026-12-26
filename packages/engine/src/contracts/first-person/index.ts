// display-engine/contracts/first-person: the first-person contract for pages: the simulation half's names, and the shape
// of the controls, the HUD and the held weapon (docs/design/E28-first-person-contract.md). The rules are in
// contracts/first-person/SKILL.md.

export * from './sim/index.ts';
export {
  type FirstPersonView, type FpsControls, type FpsControlsOptions, type FpsHud, type FpsHudOptions, type WeaponView, type WeaponViewOptions,
} from './view.ts';
