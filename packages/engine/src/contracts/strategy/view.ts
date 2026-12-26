// The shape of a strategy module's view half (docs/design/E29-strategy-contract.md): the controls, which turn input into the
// contract's commands and hold the selection, and what is drawn over the scene. None of it changes game state.

import { type Entity } from '../../core/index.ts';
import { type InputPlugin } from '../../input/index.ts';
import { type ClientPlugin } from '../../render/index.ts';
import { type UiPlugin } from '../../ui/index.ts';

/** `place` is choosing where a building of `type` goes. */
export type ControlMode = { kind: 'normal' } | { kind: 'attack-move' } | { kind: 'place'; type: string };

export interface RtsControlsOptions {
  /** The command player the controls send as. Default 0. */
  player?: number;
  /** The strategy camera rig to make active. Default: the first `strategy-camera`. */
  camera?: string;
}

/** Something the HUD, the minimap or a game asks the controls for; done in the next `frameStart`. */
export type ControlRequest =
  /** What the type's key does: trains it, or starts placing it. */
  | { kind: 'type'; type: string }
  /** Moves the camera. */
  | { kind: 'focus'; x: number; z: number }
  /** Orders the selection there, as the order button does on open ground. */
  | { kind: 'order'; x: number; z: number };

/** Something under the pointer. */
export interface Picked {
  entity: Entity;
  kind: 'unit' | 'building' | 'node';
}

/** Named `rts-controls`. */
export interface RtsControls extends ClientPlugin {
  /**
   * Makes the strategy rig active, looking at `focus` (or the player's first building, or first unit), with nothing
   * selected. Call once a level has its sides.
   */
  start(focus?: { x: number; z: number }): void;
  /** The team the player controls, or ''. */
  readonly team: string;
  /** The selection, in the order it was made. */
  readonly selection: readonly Entity[];
  /** The control groups by their place in the record's `groups`, from 0. */
  readonly groups: ReadonlyMap<number, readonly Entity[]>;
  readonly mode: ControlMode;
  /** What the pointer is over. */
  readonly hover: Picked | null;
  /** The selection box in CSS pixels while dragging. */
  readonly box: { left: number; top: number; right: number; bottom: number } | null;
  /** The building being placed, where, and whether it may stand there. */
  readonly ghost: { type: string; x: number; y: number; z: number; ok: boolean } | null;
  request(r: ControlRequest): void;
  /** True when the player may see an entity: its own, one with no side, an enemy unit in sight, an enemy building once explored. */
  shown(e: Entity): boolean;
  /** The first key bound to an input action, as the controls screen shows it ('' when unbound). */
  keyOf(action: string): string;
}

/** Named `rts-hud`. A page lists it before the ui plugin. */
export interface RtsHud extends ClientPlugin {
  /** The command card's buttons now: type, label, enabled. */
  card(): { type: string; text: string; enabled: boolean }[];
}

export interface OverlayStats {
  discs: number;
  bars: number;
  tracers: number;
  /** Draw calls the overlay made last frame. */
  calls: number;
  /** Draw calls the bars alone made. */
  barCalls: number;
}

/** Named `rts-overlay`: discs, health bars, tracers and the building being placed. */
export interface RtsOverlay extends ClientPlugin {
  stats(): OverlayStats;
}

/** Named `rts-fog-view`. */
export interface FogView extends ClientPlugin {
  /** How often the picture of the fog changed, the shares of the map visible and explored (0 to 1), and how many entities are hidden. */
  stats(): { updates: number; visible: number; explored: number; hidden: number };
}

/** Named `rts-minimap`. */
export interface RtsMinimap extends ClientPlugin {
  /** The canvas; undefined until the first frame of play. */
  readonly canvas: HTMLCanvasElement | undefined;
  /** CSS pixels on the page for a map point. */
  pagePoint(x: number, z: number): { x: number; y: number } | null;
  /** How many times it was drawn. */
  readonly draws: number;
}

/** The view half of a strategy module. */
export interface StrategyView {
  controls(input: InputPlugin, options?: RtsControlsOptions): RtsControls;
  hud(ui: UiPlugin, controls: RtsControls): RtsHud;
  overlay(controls: RtsControls): RtsOverlay;
  fog(controls: RtsControls): FogView;
  minimap(ui: UiPlugin, controls: RtsControls): RtsMinimap;
}
