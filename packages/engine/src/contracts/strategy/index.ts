// display-engine/contracts/strategy: the strategy contract for pages: the simulation half's names, and the shape of the
// controls, the HUD, the overlay, the fog and the minimap (docs/design/E29-strategy-contract.md). The rules are in
// contracts/strategy/SKILL.md.

export * from './sim/index.ts';
export {
  type ControlMode, type ControlRequest, type FogView, type OverlayStats, type Picked, type RtsControls, type RtsControlsOptions, type RtsHud,
  type RtsMinimap, type RtsOverlay, type StrategyView,
} from './view.ts';
