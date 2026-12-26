// The `theme` record (docs/design/E25-theme-record.md): a game's colours, shading, light, menus and sound in one place.
// The content module registers it, because menus, light and sound all read it.

import { FIELDS, soundKey, type Field as LibraryField, type Fields, type StyleSpec } from '../soundgen/index.ts';
import { defineKind, kebab, t, type DataOf, type Field, type Schema } from '../core/index.ts';

// ---------------------------------------------------------------------------------------------------------------
// Colours by name

/** What a `themeColor` field points into. It is no kind of its own: the compiler looks in every theme (compile.ts). */
export const THEME_COLOR = 'theme-color';

/** The menu colours, by the names that an asset's record gives them. */
export const MENU_COLORS = {
  background: 'background', panel: 'panel', text: 'text', muted: 'muted', accent: 'accent', 'accent-text': 'accentText', focus: 'focus',
} as const;

/** A colour written out, as a `themeColor` field also takes it. */
export const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

/**
 * A field that names a colour of the theme: one of its `color` nodes, a menu colour such as `accent`, or `#rrggbb`. Empty
 * means none. Give a default that every theme has, so a menu colour: the compiler checks only what a record writes.
 */
export const themeColor = (value = ''): Field<string> => t.ref(THEME_COLOR, value);

// ---------------------------------------------------------------------------------------------------------------
// Fields shared with other records

/** One field of the soundgen library as a content field. One that the library requires is null until it is written. */
function contentField(field: LibraryField): Field<any> {
  switch (field.type) {
    case 'number': return t.num(field.default as number);
    case 'integer': return t.int(field.default as number);
    case 'text': return t.str((field.default as string | undefined) ?? '');
    case 'choice': {
      const values = field.values as [string, ...string[]];
      // `oneOf` takes its first value as the default, so the library's default goes first.
      return field.default === undefined ? t.maybe(t.oneOf(...values))
        : t.oneOf(field.default as string, ...values.filter((v) => v !== field.default));
    }
    case 'list': throw new Error('a list field needs a schema of its own');
  }
}

/** Library fields as a schema, without the ones named in `skip`. Its keys are the library's names, `sway-rate` too. */
export function contentFields(fields: Fields, skip: readonly string[] = []): Schema {
  return Object.fromEntries(Object.entries(fields).filter(([name]) => !skip.includes(name)).map(([name, f]) => [name, contentField(f)]));
}

/** The mistake the library finds in a sound style, or none. */
export function soundStyleProblems(style: StyleSpec): string[] {
  try {
    soundKey({ blocks: [{ kind: 'tone' }] }, style);
    return [];
  } catch (err) {
    return [err instanceof Error ? err.message : String(err)];
  }
}

/** A look for a place: background, fog, ambient light, a sky with a sun disc and stars, and a sun. Every part is optional. */
export const LIGHT_FIELDS = {
  background: t.maybe(t.color('#000000')),
  fog: t.maybe(t.struct({ color: t.color('#000000'), near: t.num(1), far: t.num(100) }, { args: ['color'] })),
  ambient: t.maybe(t.struct({ color: t.color('#ffffff'), intensity: t.num(0.2) }, { args: ['color'] })),
  sky: t.maybe(t.struct({
    top: t.color('#203050'),
    bottom: t.color('#000000'),
    /** A third colour at the horizon. Without it the sky blends from top to bottom (E7 design note 2.2). */
    horizon: t.maybe(t.color('#808080')),
    /** The sun's disc across, in degrees, along the `sun` direction. 0 draws none. */
    sunSize: t.angle(0),
    /** The share of the sky's star cells lit, 0 to 1. */
    stars: t.num(0),
    /** Where the stars are. */
    seed: t.int(0),
  })),
  sun: t.maybe(t.struct({
    color: t.color('#ffffff'), intensity: t.num(1), direction: t.vec3(-0.4, -1, -0.3),
  }, { args: ['color'] })),
};

// ---------------------------------------------------------------------------------------------------------------
// The record

const SHADE_FIELDS = {
  /** What every shadow leans to, and what every highlight leans to. */
  shadow: t.color('#1a1a40'),
  highlight: t.color('#fff4d0'),
  /** How far they lean, 0 to 1. */
  shadowPull: t.num(0.35),
  highlightPull: t.num(0.25),
  /** How far the shades of one colour are apart. 1 is usual, 0 makes them alike. */
  contrast: t.num(1),
  /** 0 is grey, 1 leaves colours as they are. */
  saturation: t.num(1),
};

/** A game's colours, shading, light, menus and sound. `game theme=` names the one it uses; without it, `default`. */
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
  /** The colour of outlines in drawn assets. */
  line: t.color('#1a1420'),
  /** Colours that assets name. */
  colors: t.list(t.struct({ name: t.str(), value: t.color() }, { args: ['name', 'value'] }), { each: 'color' }),
  shade: t.struct(SHADE_FIELDS),
  /** What a level's `environment` leaves out. */
  light: t.maybe(t.struct(LIGHT_FIELDS)),
  /** The style of sounds and tunes, in a game with no `sound-style "default"`. */
  sound: t.maybe(t.struct(contentFields(FIELDS.style))),
}, { check: (data) => [...colorProblems(data.colors), ...(data.sound === null ? [] : soundStyleProblems(data.sound as StyleSpec))] });

export type Theme = DataOf<typeof ThemeKind.schema>;

function colorProblems(colors: readonly { name: string }[]): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const { name } of colors) {
    if (!/^[a-z0-9-]+$/.test(name)) {
      problems.push(`the colour name "${name}" may hold only lower-case letters, digits and hyphens. Try "${kebab(name).replace(/[^a-z0-9-]+/g, '-')}"`);
    } else if (Object.hasOwn(MENU_COLORS, name)) problems.push(`"${name}" is a menu colour: set it as a property, ${name}="#rrggbb"`);
    else if (seen.has(name)) problems.push(`the colour "${name}" appears twice`);
    seen.add(name);
  }
  return problems;
}
