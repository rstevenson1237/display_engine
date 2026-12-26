// What the rest of a game gets from its theme (docs/design/E25-theme-record.md section 3). An asset is drawn from its
// record and its look, and its key is made from the same two, so a theme changes only the assets that use what changed.

import { canonicalJson, createData, fnv64, loadData, saveData, type DataOf, type Field, type Kind, type SaveValue, type Schema } from '../core/index.ts';
import { HEX_COLOR, LIGHT_FIELDS, MENU_COLORS, THEME_COLOR, ThemeKind, type Theme } from './kind.ts';

/** Records by kind, then id, as compiled content holds them. */
type Kinds = Record<string, Record<string, unknown>>;

/** The theme a game uses, from its compiled records: the one `game` names, else `default`, else the fields' defaults. */
export function themeIn(kinds: Kinds): Theme {
  const named = (kinds['game']?.[''] as { theme?: string } | undefined)?.theme ?? '';
  const id = named === '' ? 'default' : named;
  const json = kinds[ThemeKind.name]?.[id];
  return json === undefined ? createData(ThemeKind.schema) : loadData(ThemeKind.schema, json as SaveValue, `theme ${id}`);
}

/** The theme a game uses. */
export const themeOf = (content: { readonly data: { readonly kinds: Kinds } }): Theme => themeIn(content.data.kinds);

/** The names an asset may give a colour in this theme, menu colours first. */
export const colorNames = (theme: Pick<Theme, 'colors'>): string[] => [...Object.keys(MENU_COLORS), ...theme.colors.map((c) => c.name)];

/** Everything an asset may know of the theme, as plain JSON: the colours its record names, the shading and the line. */
export interface Look {
  /** 0xRRGGBB by the name the record gives it, `#rrggbb` included. */
  readonly colors: Readonly<Record<string, number>>;
  readonly line: number;
  readonly shade: Readonly<Theme['shade']>;
}

/** What a colour that no theme has is drawn as: magenta, which nobody takes for a choice. */
export const MISSING_COLOR = 0xff00ff;

function colorIn(theme: Theme, name: string): number {
  if (HEX_COLOR.test(name)) return Number.parseInt(name.slice(1), 16);
  if (Object.hasOwn(MENU_COLORS, name)) return theme[MENU_COLORS[name as keyof typeof MENU_COLORS]];
  return theme.colors.find((c) => c.name === name)?.value ?? MISSING_COLOR;
}

/** The look for one asset: `record` is its data, and `schema` says which of its fields name colours (`themeColor`). */
export function lookFor<S extends Schema>(schema: S, record: Readonly<DataOf<S>>, theme: Theme): Look {
  const colors: Record<string, number> = {};
  const visit = (field: Field<unknown>, value: unknown): void => {
    if (value === null || value === undefined) return;
    if (field.info.refKind === THEME_COLOR) {
      if (value !== '') colors[value as string] = colorIn(theme, value as string);
    } else if (field.kind === 'maybe') visit(field.info.item!, value);
    else if (field.kind === 'list') for (const item of value as unknown[]) visit(field.info.item!, item);
    else if (field.kind === 'struct') visitAll(field.info.fields!, value as Record<string, unknown>);
  };
  const visitAll = (fields: Schema, data: Record<string, unknown>): void => {
    for (const [name, field] of Object.entries(fields)) visit(field, data[name]);
  };
  visitAll(schema, record);
  return { colors, line: theme.line, shade: { ...theme.shade } };
}

/**
 * The key of an asset as it is drawn now, `<kind>-<16 hex digits>`. It changes when the record, its look or `version`
 * does, and at no other time. `version` is the maker's: raise it when the same record and look give another result.
 */
export function assetKey<S extends Schema>(kind: Kind<S>, record: Readonly<DataOf<S>>, look: Look, version = 1): string {
  const parts = { version, record: saveData(kind.schema, record, kind.name), look: look as unknown as SaveValue };
  return `${kind.name}-${fnv64(canonicalJson(parts))}`;
}

type RGB = readonly [number, number, number];
const rgb = (c: number): RGB => [(c >> 16) & 255, (c >> 8) & 255, c & 255];
const mix = (a: RGB, b: RGB, k: number): RGB => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const scale = (a: RGB, k: number): RGB => [a[0] * k, a[1] * k, a[2] * k];
const grey = (c: RGB): number => c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11;
const packed = (c: RGB): number => {
  const [r, g, b] = c.map((v) => Math.max(0, Math.min(255, Math.round(v)))) as [number, number, number];
  return (r << 16) | (g << 8) | b;
};

/**
 * Five shades of a colour the look holds, darkest first, as 0xRRGGBB. The third is the colour itself. Shadows lean to the
 * theme's shadow colour and lights to its highlight, which is what makes a set of colours belong together.
 */
export function shades(look: Look, name: string): [number, number, number, number, number] {
  const { contrast, saturation, shadowPull, highlightPull } = look.shade;
  const plain = rgb(look.colors[name] ?? MISSING_COLOR), l = grey(plain);
  const base = mix([l, l, l], plain, saturation);
  const dark = rgb(look.shade.shadow), light = rgb(look.shade.highlight);
  // A dark colour keeps its darkness: black hair takes less of the highlight than a white wall.
  const shine = highlightPull * (0.3 + 0.7 * Math.min(1, grey(base) / 130));
  return [
    packed(mix(scale(base, 1 - 0.62 * contrast), dark, shadowPull)),
    packed(mix(scale(base, 1 - 0.34 * contrast), dark, shadowPull * 0.6)),
    packed(base),
    packed(mix(scale(base, 1 + 0.16 * contrast), light, shine * 0.7)),
    packed(mix(scale(base, 1 + 0.3 * contrast), light, Math.min(0.8, shine * 1.7))),
  ];
}

/** A level's light: the parts its `environment` block writes, and the theme's for the rest unless it says `theme=#false`. */
export function lightFor(theme: Theme, environment: Readonly<Record<string, SaveValue>> = {}): DataOf<typeof LIGHT_FIELDS> {
  const own = loadData(LIGHT_FIELDS, environment, 'environment');
  if (theme.light === null || environment['theme'] === false) return own;
  const missing = Object.entries(theme.light).filter(([part]) => environment[part] === undefined);
  return { ...own, ...Object.fromEntries(missing) };
}
