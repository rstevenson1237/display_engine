// display-engine/theme: one record for a game's colours, shading, light, menus and sound, and what an asset gets of it as plain
// data (docs/design/E25-theme-record.md).

export { ThemeKind, themeColor, LIGHT_FIELDS, MENU_COLORS, THEME_COLOR, type Theme } from './kind.ts';
export { themeOf, themeIn, lookFor, shades, assetKey, lightFor, colorNames, MISSING_COLOR, type Look } from './look.ts';
