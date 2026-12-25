// The theme record (docs/design/E25-theme-record.md section 4): what it accepts, what an asset gets of it, and which of it wins.

import { describe, expect, it } from 'vitest';
import { compileContent } from '../content/compile.ts';
import { loadContent, type CompiledContent } from '../content/index.ts';
import { formatError } from '../content/errors.ts';
import { listenItems } from '../audio/approvals.ts';
import { audioContent } from '../audio/kinds.ts';
import { styleIn } from '../audio/generated.ts';
import { createData, defineKind, loadData, t, type Plugin } from '../core/index.ts';
import { scenePlugin } from '../scene/index.ts';
import { assetKey, colorNames, lightFor, lookFor, MISSING_COLOR, shades, themeColor, themeOf, ThemeKind, type Theme } from './index.ts';

const BadgeKind = defineKind('badge', {
  field: themeColor('panel'),
  size: t.num(16),
  marks: t.list(t.struct({ color: themeColor(), at: t.num() }, { args: ['color', 'at'] }), { each: 'mark' }),
});
const badges: Plugin = { name: 'badges', kinds: [BadgeKind] };

const compile = (text: string) => compileContent([{ name: 'game', files: [{ path: 'a.kdl', text }] }], [scenePlugin, audioContent, badges]);
function compiled(text: string): CompiledContent {
  const result = compile(text);
  expect(result.errors.map(formatError)).toEqual([]);
  return result.content!;
}
const errorsOf = (text: string): string[] => compile(text).errors.map(formatError);
const contentOf = (text: string) => loadContent(compiled(text));

const THEME = `
theme "default" accent="#e0a040" line="#101010" {
    color "cloth" "#8c2f28"
    color "metal" "#a8b0bc"
    shade shadow="#17233c" highlight="#fff0b8" shadow-pull=0.34 highlight-pull=0.22 contrast=0.95 saturation=1.08
}`;
const BADGE = `
badge "crest" field="cloth" {
    mark "accent" 1
    mark "#6f9440" 2
}`;

/** What the CRPG's `Palette.ramp` gives for #6f9440 in its style "crown-crystal". */
const RAMP = ['#263424', '#40582c', '#6e963b', '#92b756', '#b7d274'];

const keyOf = (text: string): string => {
  const content = contentOf(text), record = content.get(BadgeKind, 'crest');
  return assetKey(BadgeKind, record, lookFor(BadgeKind.schema, record, themeOf(content)));
};

describe('which theme holds', () => {
  it('is the one the game names, else "default", else the defaults of the fields', () => {
    const two = 'theme "default" accent="#111111"\ntheme "dusk" accent="#222222"\n';
    expect(themeOf(contentOf(two)).accent).toBe(0x111111);
    expect(themeOf(contentOf(`${two}game theme="dusk"`)).accent).toBe(0x222222);
    expect(themeOf(contentOf(''))).toEqual(createData(ThemeKind.schema));
    expect(errorsOf(`${two}game theme="dask"`)).toEqual([expect.stringMatching(/a\.kdl:3:.*E-MISSING-REF no theme with the id "dask"/)]);
  });

  it('reads a theme written before E25 as it was, with no light and no sound of its own', () => {
    const theme = themeOf(contentOf('theme "default" background="#0c0a0e" size=15 radius=4'));
    expect(theme).toMatchObject({ background: 0x0c0a0e, size: 15, radius: 4, colors: [], light: null, sound: null });
  });
});

describe('mistakes in content', () => {
  it('names a colour that a theme lacks, at its line, for every theme that lacks it', () => {
    expect(errorsOf(`${THEME}\nbadge "crest" field="cloht"`)).toEqual([
      expect.stringMatching(/a\.kdl:7:21 E-MISSING-REF no colour "cloht" in theme "default"\..*cloth/)]);
    const errors = errorsOf(`${THEME}${BADGE}\ntheme "bare" {\n color "metal" "#000000"\n}`);
    expect(errors).toEqual([expect.stringContaining('no colour "cloth" in theme "bare"')]);
    expect(errorsOf('badge "crest" field="cloth"')).toEqual([expect.stringContaining('the game has no theme')]);
    expect(errorsOf('badge "crest" field="accent"\nbadge "none" field=""\nbadge "hex" field="#A0b0c0"')).toEqual([]);
  });

  it('refuses a colour name twice, a menu colour\'s name, a badly formed name and a bad sound', () => {
    expect(errorsOf('theme "default" {\n color "a" "#000000"\n color "a" "#111111"\n}')).toEqual([expect.stringContaining('the colour "a" appears twice')]);
    expect(errorsOf('theme "default" {\n color "accent-text" "#000000"\n}')).toEqual([expect.stringContaining('"accent-text" is a menu colour')]);
    expect(errorsOf('theme "default" {\n color "hairRed" "#000000"\n}')).toEqual([expect.stringContaining('Try "hair-red"')]);
    expect(errorsOf('theme "default" {\n sound key="H"\n}')).toEqual([expect.stringContaining('style.key: "H"')]);
  });
});

describe('what an asset gets', () => {
  it('is the colours its record names, through lists and structs, with the shading and the line, as plain JSON', () => {
    const content = contentOf(THEME + BADGE), record = content.get(BadgeKind, 'crest');
    const look = lookFor(BadgeKind.schema, record, themeOf(content));
    expect(look).toEqual({
      colors: { cloth: 0x8c2f28, accent: 0xe0a040, '#6f9440': 0x6f9440 },
      line: 0x101010,
      shade: { shadow: 0x17233c, highlight: 0xfff0b8, shadowPull: 0.34, highlightPull: 0.22, contrast: 0.95, saturation: 1.08 },
    });
    expect(JSON.parse(JSON.stringify(look))).toEqual(look);
    expect(colorNames(themeOf(content))).toEqual(['background', 'panel', 'text', 'muted', 'accent', 'accent-text', 'focus', 'cloth', 'metal']);
  });

  it('has a key that follows what the asset uses and nothing else', () => {
    const key = keyOf(THEME + BADGE);
    expect(key).toMatch(/^badge-[0-9a-f]{16}$/);
    expect(keyOf(THEME + BADGE)).toBe(key);
    // Used: a named colour, a menu colour, the line, the shading, and the record.
    for (const [from, to] of [['#8c2f28', '#8c2f29'], ['#e0a040', '#e0a041'], ['#101010', '#101011'], ['contrast=0.95', 'contrast=1'], ['1\n', '3\n']] as const) {
      expect(keyOf((THEME + BADGE).replace(from, to)), from).not.toBe(key);
    }
    // Not used: another colour, a menu colour it does not name, the font, light, sound, and a theme the game does not use.
    const more = `${THEME.replace('#a8b0bc', '#000000').replace('line=', 'text="#ffffff" size=20 line=').replace(/\}$/, '    light background="#123456"\n    sound key="A"\n}')}`;
    expect(keyOf(more + BADGE)).toBe(key);
    expect(keyOf(`${THEME}${BADGE}\n${THEME.replace('default', 'other').replace('#8c2f28', '#00ff00')}`)).toBe(key);
    const content = contentOf(THEME + BADGE), record = content.get(BadgeKind, 'crest');
    expect(assetKey(BadgeKind, record, lookFor(BadgeKind.schema, record, themeOf(content)), 2)).not.toBe(key);
  });

  it('draws a colour that no theme has as magenta', () => {
    const look = lookFor(BadgeKind.schema, createData(BadgeKind.schema, { field: 'nowhere' }), themeOf(contentOf(THEME)));
    expect(look.colors).toEqual({ nowhere: MISSING_COLOR });
  });

  it('shades a colour in the five steps of the CRPG\'s painter', () => {
    const content = contentOf(THEME + BADGE), record = content.get(BadgeKind, 'crest');
    const look = lookFor(BadgeKind.schema, record, themeOf(content));
    expect(shades(look, '#6f9440').map((c) => `#${c.toString(16).padStart(6, '0')}`)).toEqual(RAMP);
  });
});

describe('light', () => {
  const lit = (extra = ''): Theme => themeOf(contentOf(`theme "default" {\n light background="#101010" {\n  ambient "#202020" intensity=2\n  sun "#303030"\n }\n}${extra}`));

  it('takes from the theme the parts that a level leaves out', () => {
    const env = { ambient: { color: 0xffffff } };
    expect(lightFor(lit(), env)).toMatchObject({ background: 0x101010, ambient: { color: 0xffffff, intensity: 0.2 }, sun: { color: 0x303030 }, fog: null });
    expect(lightFor(lit()).ambient).toEqual({ color: 0x202020, intensity: 2 });
    // `background=#null` is written, so it is the level's choice.
    expect(lightFor(lit(), { background: null }).background).toBeNull();
  });

  it('takes nothing when the level says so, or when the theme has no light', () => {
    const nothing = { background: null, fog: null, ambient: null, sky: null, sun: null };
    expect(lightFor(lit(), { theme: false })).toMatchObject(nothing);
    expect(lightFor(themeOf(contentOf(THEME)))).toEqual(nothing);
    expect(contentOf('level "cave" {\n environment theme=#false\n}').level('cave')!.blocks['environment']).toEqual({ theme: false });
  });
});

describe('sound', () => {
  const SOUND = 'sound "clash" {\n strike "metal"\n}\ntune "air" {\n layer "pad" instrument="pad"\n}\n';
  const THEMED = 'theme "default" {\n sound key="D" roughness=0.4\n}\n';
  const keys = (text: string): string[] => listenItems(compiled(SOUND + text)).map((i) => i.key);

  it('is the style of what names none, below any sound-style', () => {
    const style = (text: string, id = '') => styleIn(compiled(text).kinds, id);
    expect(style(THEMED)).toMatchObject({ key: 'D', roughness: 0.4, scale: 'major' });
    expect(style(`${THEMED}sound-style "default" key="E"`)).toMatchObject({ key: 'E', roughness: 0.3 });
    expect(style(`${THEMED}sound-style "bright" key="A"`, 'bright')).toMatchObject({ key: 'A' });
    expect(style('')).toEqual({});
  });

  it('gives the same keys as a sound-style that says the same, so approvals hold', () => {
    expect(keys(THEMED)).toEqual(keys('sound-style "default" key="D" roughness=0.4'));
    expect(keys('')).toEqual(keys('theme "default" accent="#123456"'));
    expect(keys(THEMED)).not.toEqual(keys(''));
    expect(keys(`${THEMED}theme "other" {\n sound key="B"\n}`)).toEqual(keys(THEMED));
  });
});

it('keeps every field when a theme goes through JSON', () => {
  const kinds = compiled(THEME).kinds['theme']!;
  expect(loadData(ThemeKind.schema, JSON.parse(JSON.stringify(kinds['default'])), 'theme')).toEqual(themeOf(contentOf(THEME)));
});
