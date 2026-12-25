// The shape of a third-person module's view half (docs/design/E23-contract-trial.md): the controls, which turn input into
// the contract's commands, and the HUD's values and lock marker. Neither changes game state.

import { type Entity, type World } from '../../core/index.ts';
import { type InputPlugin } from '../../input/index.ts';
import { type ClientPlugin } from '../../render/index.ts';
import { type UiPlugin } from '../../ui/index.ts';

export interface TpsControlsOptions {
  /**
   * Action and axis names. Defaults: `move`, `attack`, `lock`, `jump`, `dodge`, and `lock-next` and `lock-last`, which
   * move a held lock to the next target right or left.
   */
  move?: string;
  attack?: string;
  lock?: string;
  jump?: string;
  dodge?: string;
  lockNext?: string;
  lockLast?: string;
  /** The player number whose body the camera follows. Default 0. */
  player?: number;
  /** Metres above the target's feet the camera keeps in view. Default 1. */
  lockHeight?: number;
}

/** Named `tps-controls`. */
export interface TpsControls extends ClientPlugin {
  /** Makes the player's rig active, following it. Call after a level loads. */
  start(): void;
  /** The player's entity, or 0. */
  readonly player: Entity;
}

export interface TpsHudOptions {
  /** The player number whose values are shown. Default 0. */
  player?: number;
  /** Metres above the target's feet the marker sits. Default 1. */
  markerHeight?: number;
}

/** Named `tps-hud`. A page lists it before the ui plugin. */
export interface TpsHud extends ClientPlugin {
  /** Where the lock marker is, in CSS pixels from the canvas's top left, or null when it is hidden. */
  readonly marker: { x: number; y: number } | null;
}

/** The view half of a third-person module. */
export interface ThirdPersonView {
  controls(input: InputPlugin, options?: TpsControlsOptions): TpsControls;
  hud(ui: UiPlugin, options?: TpsHudOptions): TpsHud;
  /** The first entity with a `tps-player` for this player number (default 0), or 0. */
  findPlayer(world: World, player?: number): Entity;
}
