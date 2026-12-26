// The shape of a first-person module's view half (docs/design/E28-first-person-contract.md): the controls, which turn
// input into the contract's commands, the HUD's values and the held weapon. None of them changes game state.

import { type Entity, type World } from '../../core/index.ts';
import { type InputPlugin } from '../../input/index.ts';
import { type ClientPlugin } from '../../render/index.ts';
import { type UiPlugin } from '../../ui/index.ts';

export interface FpsControlsOptions {
  /** Action and axis names. Defaults: `move`, `fire`, `use`, `jump`, `weapon-next`, `weapon-last`. */
  move?: string;
  fire?: string;
  use?: string;
  jump?: string;
  next?: string;
  last?: string;
  /** Actions that take the first, second... carried weapon in hand. Default `weapon-1` to `weapon-4`. */
  slots?: string[];
  /** The player number whose body the camera follows. Default 0. */
  player?: number;
}

/** Named `fps-controls`. */
export interface FpsControls extends ClientPlugin {
  /** Puts the camera in the player's eyes, through the rig its `fps-player` names. Call after a level loads. */
  start(): void;
  /** The player's entity, or 0. */
  readonly player: Entity;
}

export interface FpsHudOptions {
  /** The player number whose values are shown. Default 0. */
  player?: number;
}

/** Named `fps-hud`. A page lists it before the ui plugin. */
export interface FpsHud extends ClientPlugin {
  /** How strong the flash of being hurt is, from 1 at the blow to 0. */
  readonly flash: number;
}

export interface WeaponViewOptions {
  /** The player number whose weapon is drawn. Default 0. */
  player?: number;
}

/** Named `weapon-view`. */
export interface WeaponView extends ClientPlugin {
  /** What the view drew last frame, for checks: the weapon id ('' for none) and how far it is kicked back. */
  readonly state: { weapon: string; kick: number; drawn: boolean; meshes: number };
}

/** The view half of a first-person module. */
export interface FirstPersonView {
  controls(input: InputPlugin, options?: FpsControlsOptions): FpsControls;
  hud(ui: UiPlugin, options?: FpsHudOptions): FpsHud;
  /** The weapon in the player's hand, drawn over the scene. */
  weapon(options?: WeaponViewOptions): WeaponView;
  /** The first entity with an `fps-player` for this player number (default 0), or 0. */
  findPlayer(world: World, player?: number): Entity;
}
