// The ui module's content kinds (docs/design/E8-ui-and-flow.md section 2.1): the theme, settings, screens, the HUD and
// the flow from boot to pause. Every string they show is a text id, so a screen reads in any language.

import { defineKind, t, type Plugin } from '../core/index.ts';

/** Colours, font and size of the 2D layer. The flow uses the record `default`. */
export const ThemeKind = defineKind('theme', {
  background: t.color('#0b0d14'),
  panel: t.color('#161a26'),
  text: t.color('#e8ecf4'),
  muted: t.color('#aab3c5'),
  accent: t.color('#f0b84a'),
  accentText: t.color('#14110a'),
  focus: t.color('#7fd1ff'),
  font: t.str('system-ui, sans-serif'),
  /** CSS pixels at interface scale 1. */
  size: t.num(16),
  radius: t.num(6),
});

export const SETTING_EFFECTS = [
  'none', 'quality', 'language', 'interface-scale', 'reduced-motion', 'hold-toggle', 'volume', 'captions',
] as const;
export type SettingEffect = (typeof SETTING_EFFECTS)[number];

/** A player setting: a toggle (0 or 1), a range or a choice among options. */
export const SettingKind = defineKind('setting', {
  type: t.oneOf('toggle', 'range', 'choice'),
  /** The default of a toggle (0 or 1) or a range. */
  value: t.num(0),
  min: t.num(0),
  max: t.num(1),
  step: t.num(0.1),
  /** The default of a choice: one of its options' ids. */
  choice: t.str(''),
  options: t.list(t.struct({ id: t.str(), text: t.ref('text') }, { args: ['id'] }), { each: 'option' }),
  /** The text shown beside the control. */
  text: t.ref('text', ''),
  effect: t.oneOf(...SETTING_EFFECTS),
  /** For `hold-toggle`: the actions that latch while the setting is on. */
  actions: t.list(t.ref('action')),
  /** For `volume`: the audio bus it sets (E9). */
  bus: t.str(''),
});

export const ITEM_TYPES = ['button', 'setting', 'binding', 'heading', 'label', 'bar'] as const;
export const ITEM_DOES = [
  'none', 'open', 'back', 'resume', 'play', 'restart', 'menu', 'reset-bindings', 'reset-settings', 'event', 'save', 'load',
] as const;
export const ANCHORS = ['top-left', 'top', 'top-right', 'bottom-left', 'bottom', 'bottom-right', 'center'] as const;

const item = t.struct({
  type: t.oneOf(...ITEM_TYPES),
  text: t.ref('text', ''),
  /**
   * A screen for `open`, a setting for `setting`, an action or axis for `binding`, a level for `play`, an event name,
   * or a save slot for `save` and `load` (E15; default `quick`).
   */
  target: t.str(''),
  do: t.oneOf(...ITEM_DOES),
  /** The reactive value a `bar` shows (0 to 1). */
  value: t.str(''),
  /** Where a HUD item sits. */
  anchor: t.oneOf(...ANCHORS),
}, { args: ['type'] });

/** A menu or dialog screen: a title and a column of items. */
export const ScreenKind = defineKind('screen', {
  layer: t.oneOf('menu', 'dialog'),
  title: t.ref('text', ''),
  items: t.list(item, { each: 'item' }),
});

/** A HUD: items pinned to the corners and edges of the view. */
export const HudKind = defineKind('hud', {
  items: t.list(item, { each: 'item' }),
});

/** The game-state flow: which screens each state shows and which actions drive the menus. */
export const FlowKind = defineKind('flow', {
  menu: t.ref('screen', ''),
  pause: t.ref('screen', ''),
  loading: t.ref('screen', ''),
  hud: t.ref('hud', ''),
  /** The input context on the stack while a screen shows. It should block the game's contexts. */
  context: t.ref('input-context', ''),
  pauseAction: t.ref('action', ''),
  back: t.ref('action', ''),
  up: t.ref('action', ''),
  down: t.ref('action', ''),
  left: t.ref('action', ''),
  right: t.ref('action', ''),
  accept: t.ref('action', ''),
  /** Shown on a binding's button while it waits for the new control. */
  waiting: t.ref('text', ''),
  /** The level Play loads. Empty: the game's start level. */
  play: t.ref('level', ''),
  /** Interface sounds (E9): cue ids that `ui.onSound` listeners hear when focus moves, an item is accepted, a screen closes. */
  soundMove: t.str(''),
  soundAccept: t.str(''),
  soundBack: t.str(''),
});

export const UI_KINDS = [ThemeKind, SettingKind, ScreenKind, HudKind, FlowKind];

/** The ui kinds alone, for `content.config.ts`. The browser plugin, `uiPlugin()`, brings the same kinds. */
export const uiContent: Plugin = { name: 'ui', kinds: UI_KINDS };
