// E26 tests in Node, on models, sprites and painted pictures (docs/design/E26-review-page.md section 7): what is another version and what is not,
// what an approval keeps, and what the content commands say. tests/accept/review.spec.ts covers the page.

import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { compileOrThrow } from '../content/fixtures.ts';
import { readArt, type GameArt } from '../content/dev/art.ts';
import { contentCommand, reviewCommand } from '../content/dev/commands.ts';
import { definePictures, type PaintPictures } from '../content/dev/node.ts';
import { decodePng, encodePng } from '../content/dev/png.ts';
import { readApprovals, saveReview } from '../content/dev/review.ts';
import { type CompiledContent } from '../content/index.ts';
import { scenePlugin } from '../scene/index.ts';
import { answersText, noApprovals, stateOf, type Answer } from './approvals.ts';
import { artChanges, diffPixels, filesOf, hashPixels, type ArtItem, type KeptRecipe, type KeptViews, type Picture, type Pixels } from './art.ts';
import { briefWarnings } from './brief.ts';

const DATE = '2026-12-25';
const sandbox = path.resolve(import.meta.dirname, '../../../../examples/sandbox/public/assets');
const CONTENT = `
pack "main"
sprite "ghoul" pack="main" { states "idle" "walk"; }
sprite "rat" pack="main" { states "idle"; }
sprite "gone" pack="main"
model "warden" file="warden.rigged.glb" rigged=#true height=1.686 { clip "idle"; clip "attack" loop=#false; }
model "urn" variants=64 height=1.257
model "ghost" file="ghost.glb"
`;
const compile = (kdl = CONTENT): CompiledContent => compileOrThrow({ 'game.kdl': 'game title="Test"', 'art.kdl': kdl }, [scenePlugin]).data;

/** A picture of one colour. */
const plain = (width: number, height: number, rgba: [number, number, number, number]): Pixels =>
  ({ width, height, data: Uint8ClampedArray.from({ length: width * height * 4 }, (_, i) => rgba[i % 4]!) });

let dir = '';
let paint: PaintPictures = () => [];
const art = (content = compile()): Promise<GameArt> =>
  readArt(dir, { title: 'Test', layers: [], plugins: [], pictures: './p.ts' }, content, async () => ({ default: paint }));
const find = (a: GameArt, id: string): ArtItem => a.items.find((i) => i.id === id)!;
const approve = (i: ArtItem, does: Answer['do'] = 'approve'): Answer => ({ do: does, type: i.type, id: i.id, key: i.key, date: DATE });
const save = (a: GameArt, ...answers: Answer[]): ReturnType<typeof saveReview> => saveReview(dir, compile(), a, 'Test', answersText('Test', answers));
const copies = (): string[] => (existsSync(path.join(dir, 'approved-art')) ? readdirSync(path.join(dir, 'approved-art')).sort() : []);
/** What changed since the approvals in the files. */
const changes = (a: GameArt, id: string): string[] => stateOf(find(a, id), readApprovals(dir)).changes;

beforeEach(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), 'review-'));
  cpSync(sandbox, path.join(dir, 'public/assets'), { recursive: true });
  paint = () => [{ id: 'items/key', views: { day: plain(4, 3, [10, 20, 30, 255]), night: plain(4, 3, [1, 2, 3, 255]) } }];
});
afterEach(() => { vi.restoreAllMocks(); rmSync(dir, { recursive: true }); });

describe('what a game has', () => {
  it('lists models, sprites and pictures, and records with nothing behind them', async () => {
    const a = await art();
    expect(a.items.map((i) => `${i.type} ${i.id}`)).toEqual(['model urn', 'model warden', 'sprite ghoul', 'sprite rat', 'picture items/key']);
    expect(a.absent.map((x) => `${x.type} ${x.id}: ${x.why}`)).toEqual(['model ghost: its file is not there', 'sprite gone: its pack "main" does not have it']);
    expect(find(a, 'warden')).toMatchObject({ states: ['idle', 'attack'], loops: ['idle'], height: 1.686 });
    const { views } = find(a, 'ghoul').kept as KeptViews;
    expect(Object.keys(views)).toHaveLength(16);
    expect(views['walk ne']).toMatchObject({ width: 32, height: 32, frames: 4, durations: [125, 125, 125, 125], loop: true });
    expect(Object.keys((find(a, 'ghoul').kept as KeptViews).parts!)).toEqual(['the normal map']);
    // Every file that an item names can be made, and a picture's holds the pixels its name says.
    for (const item of a.items) for (const f of filesOf(item.kept)) expect(a.files.has(f), f).toBe(true);
    expect(`${hashPixels(decodePng(a.files.get(`${views['walk ne']!.hash}.png`)!()))}`).toBe(views['walk ne']!.hash);
    // The same files give the same keys.
    expect((await art()).items.map((i) => i.key)).toEqual(a.items.map((i) => i.key));
  });

  it('says what is wrong with a painted picture', async () => {
    const fails = async (pictures: () => Picture[], why: RegExp): Promise<void> => { paint = definePictures(pictures); await expect(art()).rejects.toThrow(why); };
    const views = { default: plain(1, 1, [0, 0, 0, 255]) };
    await fails(() => { throw new Error('no brush'); }, /p\.ts could not paint: no brush/);
    await fails(() => [{ id: 'a/b', views }, { id: 'a/b', views }], /picture "a\/b": another picture has the same id/);
    await fails(() => [{ id: 'Key', views }], /picture "Key": its id/);
    await fails(() => [{ id: 'a/b', views: {} }], /no views/);
    await fails(() => [{ id: 'a/b', views: { day: { width: 2, height: 2, data: new Uint8ClampedArray(4) } } }], /"day" is 2 by 2, which takes 16 values, and has 4/);
  });
});

describe('versions', () => {
  it('end an approval when a pixel, a size, a view or a model byte changes, and name it', async () => {
    const a = await art();
    expect(save(a, ...a.items.map((i) => approve(i))).refused).toEqual([]);
    expect(a.items.map((i) => stateOf(i, readApprovals(dir)).state)).toEqual(a.items.map(() => 'approved'));

    const day = plain(4, 3, [10, 20, 30, 255]), night = plain(4, 3, [1, 2, 3, 255]);
    day.data[5]!++;
    paint = () => [{ id: 'items/key', views: { day, night } }];
    expect(changes(await art(), 'items/key')).toEqual(['day']);
    paint = () => [{ id: 'items/key', views: { day: plain(3, 4, [10, 20, 30, 255]), night } }];
    expect(changes(await art(), 'items/key')).toEqual(['day']);
    paint = () => [{ id: 'items/key', views: { day: plain(4, 3, [10, 20, 30, 255]), dusk: night } }];
    expect(changes(await art(), 'items/key')).toEqual(['dusk', 'night']);

    const glb = path.join(dir, 'public/assets/models/warden.rigged.glb');
    const bytes = readFileSync(glb);
    bytes[bytes.length - 1]! ^= 1;
    writeFileSync(glb, bytes);
    expect(changes(await art(), 'warden')).toEqual(['the model']);
  });

  it('follow a sprite\'s pixels, normal map and timing, and not its place in the atlas', async () => {
    const before = await art();
    save(before, approve(find(before, 'ghoul')), approve(find(before, 'rat')));
    const packFile = path.join(dir, 'public/assets/main/pack.json');
    const pack = JSON.parse(readFileSync(packFile, 'utf8'));
    const [, x, y] = pack.assets.rat.frames[0] as number[];
    const edit = (name: string, change: (p: Pixels) => Pixels): void => {
      const file = path.join(dir, 'public/assets/main', name);
      writeFileSync(file, encodePng(change(decodePng(readFileSync(file)))));
    };

    // Everything moves ten pixels down, on a taller atlas.
    const down = (p: Pixels): Pixels => {
      const data = new Uint8ClampedArray(p.width * (p.height + 10) * 4);
      data.set(p.data, p.width * 40);
      return { width: p.width, height: p.height + 10, data };
    };
    edit('main-0.png', down);
    edit('main-0.n.png', down);
    for (const asset of Object.values(pack.assets) as { frames: number[][] }[]) for (const f of asset.frames) f[2]! += 10;
    writeFileSync(packFile, JSON.stringify(pack));
    expect((await art()).items.filter((i) => i.type === 'sprite').map((i) => i.key)).toEqual(before.items.filter((i) => i.type === 'sprite').map((i) => i.key));

    const touch = (colour: number, value: number) => (p: Pixels): Pixels => { p.data[((y! + 10 + 16) * p.width + x! + 16) * 4 + colour] = value; return p; };
    edit('main-0.n.png', touch(0, 3));
    expect(changes(await art(), 'rat')).toEqual(['the normal map']);
    edit('main-0.png', (p) => touch(3, 255)(touch(0, 201)(p)));
    pack.assets.ghoul.states.walk.fps = 4;
    writeFileSync(packFile, JSON.stringify(pack));
    const after = await art();
    expect(changes(after, 'rat')).toEqual(['idle', 'the normal map']);
    expect(changes(after, 'ghoul')).toEqual(['s', 'sw', 'w', 'nw', 'n', 'ne', 'e', 'se'].map((f) => `walk ${f}`));
  });

  it('follow what a recipe makes', async () => {
    const urn = find(await art(), 'urn').kept as KeptRecipe;
    expect(urn.recipe.variants).toBe(64);
    const change = (more: Partial<KeptRecipe['recipe']>): string[] => artChanges({ recipe: { ...urn.recipe, key: 'other', ...more } }, urn);
    expect(change({ directionHash: 'x' })).toEqual(['the art direction']);
    expect(change({ generation: 99 })).toEqual(['the generator']);
    expect(change({ variants: 65 })).toEqual(['the number of variants']);
    expect(change({})).toEqual(['the recipe']);
    expect(change({ module: 'x', directionHash: 'x' })).toEqual(['the recipe', 'the art direction']);
  });

  it('do not see a colour under a clear pixel', () => {
    const a = plain(2, 2, [9, 9, 9, 0]), b = plain(2, 2, [200, 0, 0, 0]);
    expect(hashPixels(a)).toBe(hashPixels(b));
    expect(diffPixels(a, b).count).toBe(0);
    // Two shapes of the same length are not the same picture.
    expect(hashPixels(plain(1, 4, [1, 1, 1, 255]))).not.toBe(hashPixels(plain(2, 2, [1, 1, 1, 255])));
  });

  it('count the pixels that differ, and what only one has', () => {
    const a = plain(3, 2, [5, 5, 5, 255]), b = plain(3, 2, [5, 5, 5, 255]);
    b.data[4]! = 6;
    b.data[15]! = 254;
    const { count, marked } = diffPixels(a, b);
    expect(count).toBe(2);
    expect([...marked.data].filter((_, i) => i % 4 === 3)).toEqual([0, 255, 0, 255, 0, 0]);
    expect(diffPixels(a, plain(3, 3, [5, 5, 5, 255])).count).toBe(3);
  });
});

describe('approvals of art', () => {
  it('keep a copy of what was approved, and drop it when nothing names it', async () => {
    const first = await art();
    save(first, approve(find(first, 'items/key')), approve(find(first, 'urn')), approve(find(first, 'warden')));
    expect(copies()).toEqual([...new Set(['items/key', 'urn', 'warden'].flatMap((id) => filesOf(find(first, id).kept)))].sort());
    expect(existsSync(path.join(dir, 'audio-approvals.json'))).toBe(false);
    const nightCopy = `${(find(first, 'items/key').kept as KeptViews).views['night']!.hash}.png`;
    expect(decodePng(readFileSync(path.join(dir, 'approved-art', nightCopy)))).toEqual(plain(4, 3, [1, 2, 3, 255]));

    // A changed picture leaves the approved copy alone until it is approved too.
    paint = () => [{ id: 'items/key', views: { day: plain(4, 3, [99, 20, 30, 255]), night: plain(4, 3, [1, 2, 3, 255]) } }];
    const second = await art();
    const kept = copies();
    save(second, { ...approve(find(second, 'items/key'), 'note'), text: 'too red' });
    expect(copies()).toEqual(kept);
    // An approval of a version that is gone is refused.
    expect(save(second, approve(find(first, 'items/key'))).refused).toEqual([expect.stringMatching(/has changed since/)]);
    save(second, approve(find(second, 'items/key')));
    expect(copies()).toHaveLength(kept.length);
    expect(copies()).not.toEqual(kept);
    expect(copies()).toContain(nightCopy);

    // A file of somebody else's is not deleted, and the folder goes when it is empty.
    save(second, ...['items/key', 'urn'].map((id) => approve(find(second, id), 'withdraw')));
    writeFileSync(path.join(dir, 'approved-art/README.md'), 'mine');
    save(second, approve(find(second, 'warden'), 'withdraw'));
    expect(copies()).toEqual(['README.md']);
    expect(readApprovals(dir).picture['items/key']!.note!.text).toBe('too red');
  });

  it('cannot name a file outside their folder', async () => {
    const a = await art();
    save(a, approve(find(a, 'warden')));
    const file = path.join(dir, 'art-approvals.json');
    const text = readFileSync(file, 'utf8');
    writeFileSync(file, text.replace(/"model": "[0-9a-f]{16}\.glb"/, '"model": "../../secret.glb"'));
    expect(() => readApprovals(dir)).toThrow(/art-approvals\.json cannot be read: model\.warden\.approved\.file .*secret/);
    writeFileSync(file, text.replace('"key"', '"kee"'));
    expect(() => readApprovals(dir)).toThrow(/model\.warden\.approved\.key is missing/);
  });

  it('are held against briefs, a picture by its views, which end no approval', async () => {
    const content = compile(`${CONTENT}
brief "warden" of="model" height=1.2 { states "idle" "walk" "hurt"; }
brief "rat-look" of="sprite" asset="rat" height=9 { states "idle"; }
brief "crown" of="picture"
brief "key" of="picture" asset="items/key" { states "day" "dusk"; }`);
    const a = await art(content);
    expect(briefWarnings(content, a.items)).toEqual([
      'the brief for picture crown is about an asset that is not there yet',
      'picture items/key has no state dusk',
      'model warden has no states walk, hurt', 'model warden is 1.686 m high, and the brief says 1.2 m',
    ]);
    expect(find(a, 'warden').key).toBe(find(await art(), 'warden').key);
  });
});

it('the content check warns about art, takes a review, and fails for a painter that throws', async () => {
  const said: string[] = [];
  vi.spyOn(console, 'log').mockImplementation((line: string) => { said.push(line); });
  const engine = path.resolve(import.meta.dirname, '..');
  mkdirSync(path.join(dir, 'content'));
  writeFileSync(path.join(dir, 'package.json'), '{"type":"module"}');
  writeFileSync(path.join(dir, 'content.config.ts'), `import { scenePlugin } from '${engine}/scene/index.ts';
export default { title: 'Test', layers: ['content'], plugins: [scenePlugin], out: '.', pictures: './paint.ts' };`);
  writeFileSync(path.join(dir, 'content/art.kdl'), 'pack "main"\nsprite "rat" pack="main"');
  writeFileSync(path.join(dir, 'paint.ts'), `export default (content) => [
  { id: 'rats/' + content.ids('sprite')[0], views: { default: { width: 1, height: 1, data: new Uint8ClampedArray([1, 2, 3, 255]) } } }];`);
  const games = { root: dir, dirs: [dir] };
  expect(await contentCommand('build', games)).toBe(0);
  expect(said).toContain('.: review warning: 2 not approved by a person yet: sprite "rat", picture "rats/rat"');
  const config = { title: 'Test', layers: [], plugins: [] };
  const rat = find(await readArt(dir, config, compile(), async () => ({})), 'rat');
  expect(await reviewCommand(answersText('Test', [approve(rat)]), games)).toBe(0);
  expect(said.at(-1)).toBe('art-approvals.json: 1 answer(s) saved, 0 refused.');
  expect(Object.keys(readApprovals(dir).sprite)).toEqual(['rat']);

  // Node keeps a module that it has imported, so a broken painter is another file.
  copyFileSync(path.join(dir, 'content.config.ts'), path.join(dir, 'old.ts'));
  const broken = mkdtempSync(path.join(os.tmpdir(), 'review-broken-'));
  cpSync(dir, broken, { recursive: true });
  writeFileSync(path.join(broken, 'paint.ts'), 'export default () => { throw new Error("no brush"); };');
  expect(await contentCommand('check', { root: broken, dirs: [broken] })).toBe(1);
  expect(said.join('\n')).toMatch(/paint\.ts could not paint: no brush/);
  rmSync(broken, { recursive: true });
});

it('the arena\'s sounds are still approved, by the file that E20 wrote', () => {
  const approvals = readApprovals(path.resolve(import.meta.dirname, '../../../../examples/arena'));
  expect(Object.keys(approvals.sound)).toHaveLength(8);
  expect(approvals.model).toEqual(noApprovals().model);
});
