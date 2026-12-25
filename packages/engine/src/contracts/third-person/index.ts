// display-engine/contracts/third-person: the third-person contract for pages: the simulation half's names, and the shape of
// the controls and the HUD (docs/design/E23-contract-trial.md). The rules are in contracts/third-person/SKILL.md.

export * from './sim/index.ts';
export {
  type ThirdPersonView, type TpsControls, type TpsControlsOptions, type TpsHud, type TpsHudOptions,
} from './view.ts';
