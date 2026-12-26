// One record changes the arena's menus, its banners and its music (docs/design/E25-theme-record.md section 4), and nothing that
// does not use what changed.

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { listenItems } from 'display-engine/audio';
import { compileContent, loadContent, type Content } from 'display-engine/content';
import { readLayers } from 'display-engine/content/node';
import { assetKey, lookFor, themeOf } from 'display-engine/theme';
import { noApprovals, parseApprovals, stateOf } from 'display-engine/review';
import { themeProblems, themeVariables } from 'display-engine/ui';
import config from '../content.config.ts';
import { BANNER_VERSION, BannerKind, paintBanner } from './sim/banner.ts';

const game = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const layers = readLayers(game, config.layers);

/** The arena's content with an edit to its theme file. */
function arena(edit: (theme: string) => string = (s) => s): Content {
  const edited = layers.map((l) => ({ ...l, files: l.files.map((f) => (f.path === 'content/theme.kdl' ? { ...f, text: edit(f.text) } : f)) }));
  const { content, errors } = compileContent(edited, config.plugins);
  expect(errors).toEqual([]);
  return loadContent(content!);
}

/** What a player sees and hears of the theme. */
function made(content: Content) {
  const theme = themeOf(content), record = content.get(BannerKind, 'pit'), look = lookFor(BannerKind.schema, record, theme);
  const items = listenItems(content.data);
  return {
    menus: themeVariables(theme, 1),
    banner: { key: assetKey(BannerKind, record, look, BANNER_VERSION), pixels: Buffer.from(paintBanner(record, look).data).toString('base64') },
    tune: items.find((i) => i.type === 'tune')!.key,
    sounds: items.filter((i) => i.type === 'sound').map((i) => i.key),
  };
}

const before = made(arena());

describe('the arena\'s theme', () => {
  it('changes the menus, the banner and the tune together', () => {
    const after = made(arena((s) => s.replace('accent="#e0a040"', 'accent="#70c0e0"').replace('key="D"', 'key="A"')));
    expect(after.menus['--ui-accent']).toBe('#70c0e0');
    expect(after.banner.key).not.toBe(before.banner.key);
    expect(after.banner.pixels).not.toBe(before.banner.pixels);
    expect(after.tune).not.toBe(before.tune);
    // A key is heard in tunes only. How rough things are is heard in every sound.
    expect(after.sounds).toEqual(before.sounds);
    const rough = made(arena((s) => s.replace('sound key', 'sound roughness=0.9 key')));
    expect(rough.sounds.filter((k, i) => k === before.sounds[i])).toEqual([]);
  });

  it('changes nothing that does not use what changed', () => {
    expect(made(arena())).toEqual(before);
    expect(made(arena((s) => s.replace('focus="#8fd0ff"', 'focus="#90d0ff"').replace('intensity=1.1', 'intensity=2'))).banner).toEqual(before.banner);
    expect(made(arena((s) => `${s}\ntheme "spare" accent="#00ff00" {\n color "blood" "#00ff00"\n sound key="G"\n}`))).toEqual(before);
  });

  it('kept every sound approval when the sound style moved into it', () => {
    const file = readFileSync(path.join(game, 'audio-approvals.json'), 'utf8');
    const approvals = { ...noApprovals(), ...parseApprovals(file, ['sound', 'tune']) };
    const items = listenItems(arena().data);
    expect(items.filter((i) => stateOf(i, approvals).state === 'changed')).toEqual([]);
    expect(items.some((i) => stateOf(i, approvals).state === 'approved')).toBe(true);
  });

  it('passes the contrast check', () => {
    expect(themeProblems(themeOf(arena()))).toEqual([]);
  });
});
