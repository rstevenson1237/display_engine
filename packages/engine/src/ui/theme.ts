// The theme as CSS, and the contrast check (docs/design/E8-ui-and-flow.md section 2.5). WCAG 2.2's relative luminance
// and contrast ratio, with its thresholds: 4.5 for text, 3 for the focus ring.

import { MENU_COLORS, type Theme } from '../theme/index.ts';

/** The part of a theme that menus use. */
export type MenuTheme = Pick<Theme, (typeof MENU_COLORS)[keyof typeof MENU_COLORS] | 'font' | 'size' | 'radius'>;

/** A colour as 0xRRGGBB, written `#rrggbb`. */
export const hex = (c: number): string => `#${c.toString(16).padStart(6, '0')}`;

/** WCAG relative luminance of a 0xRRGGBB colour. */
export function luminance(c: number): number {
  const channel = (v: number): number => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel((c >> 16) & 255) + 0.7152 * channel((c >> 8) & 255) + 0.0722 * channel(c & 255);
}

/** The WCAG contrast ratio of two colours, from 1 to 21. */
export function contrast(a: number, b: number): number {
  const la = luminance(a), lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** The pairs the check measures: foreground, background, the least ratio. */
export const CONTRAST_PAIRS: readonly [keyof MenuTheme, keyof MenuTheme, number][] = [
  ['text', 'background', 4.5],
  ['text', 'panel', 4.5],
  ['muted', 'background', 4.5],
  ['muted', 'panel', 4.5],
  ['accentText', 'accent', 4.5],
  ['focus', 'panel', 3],
  ['focus', 'background', 3],
];

/** Every pair below its ratio, as a sentence. Empty when the theme passes. */
export function themeProblems(theme: MenuTheme, name = 'theme'): string[] {
  const problems: string[] = [];
  for (const [fg, bg, least] of CONTRAST_PAIRS) {
    const ratio = contrast(theme[fg] as number, theme[bg] as number);
    if (ratio < least) {
      problems.push(`${name}: ${String(fg)} on ${String(bg)} has contrast ${ratio.toFixed(2)}, below ${least}`);
    }
  }
  return problems;
}

/** The theme as CSS custom properties, for the overlay's `style`. */
export function themeVariables(theme: MenuTheme, scale: number): Record<string, string> {
  return {
    '--ui-background': hex(theme.background),
    '--ui-panel': hex(theme.panel),
    '--ui-text': hex(theme.text),
    '--ui-muted': hex(theme.muted),
    '--ui-accent': hex(theme.accent),
    '--ui-accent-text': hex(theme.accentText),
    '--ui-focus': hex(theme.focus),
    '--ui-font': theme.font,
    '--ui-size': `${theme.size * scale}px`,
    '--ui-radius': `${theme.radius * scale}px`,
  };
}
