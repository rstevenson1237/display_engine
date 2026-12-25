// display-engine/ui: the 2D layer in HTML over the canvas, with screens, a HUD, a theme, settings and the flow from
// boot to pause, all read from KDL (docs/design/E8-ui-and-flow.md).

export { ThemeKind, type Theme } from '../theme/index.ts';
export {
  SettingKind, ScreenKind, HudKind, FlowKind, UI_KINDS, uiContent, SETTING_EFFECTS, ITEM_TYPES, ITEM_DOES,
  ANCHORS, type SettingEffect,
} from './kinds.ts';
export { contrast, luminance, themeProblems, themeVariables, hex, CONTRAST_PAIRS, type MenuTheme } from './theme.ts';
export { Settings, settingsKey, type SettingRecord, type SettingValue } from './settings.ts';
export { Flow, type FlowState, type FlowScreens } from './flow.ts';
export { controlLabel } from './text.ts';
export { LAYERS, type Layer } from './dom.ts';
export { uiPlugin, UiValues, type UiPlugin, type UiOptions } from './plugin.ts';
