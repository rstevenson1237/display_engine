// E20 and E26 acceptance (docs/design/E20-listening-page.md section 5, docs/design/E26-review-page.md section 7). The arena's built review page
// plays each variant and the tune, and gives answers as lines to copy. The development server's page, on copies of the arena and the sandbox,
// writes the approvals files, follows edits, and shows the approved version beside the changed one.

import { cpSync, existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { type Page } from '@playwright/test';
import { build, createServer, preview } from 'vite';
import { repoRoot } from '../../tools/harness/serve.ts';
import { expect, test as base } from './fixtures.ts';

interface State { ready: string | null; playing: boolean; level: number; warnings: string[]; memory: { geometries: number; textures: number } }

const state = (page: Page): Promise<State> =>
  page.evaluate(() => (globalThis as unknown as { __review: { state: State } }).__review.state);
const ready = (page: Page, name: string): Promise<void> => expect.poll(async () => (await state(page)).ready, { timeout: 20_000 }).toBe(name);
const choose = async (page: Page, id: string, name: string): Promise<void> => {
  await page.getByRole('navigation').getByRole('button', { name: id }).click();
  await ready(page, name);
};
const heard = (page: Page): Promise<void> => expect.poll(async () => (await state(page)).level, { intervals: [20] }).toBeGreaterThan(0.005);
/** How many different colours a frequency picture holds: a blank one has one. */
const colours = (page: Page, section: string): Promise<number> =>
  page.getByRole('region', { name: section }).getByRole('img', { name: 'Frequency picture' }).evaluate((c) => {
    const { data } = (c as HTMLCanvasElement).getContext('2d')!.getImageData(0, 0, 800, 160);
    return new Set(new Uint32Array(data.buffer)).size;
  });

/** The colour in the middle of a picture on the page, and how many colours the whole of it has. */
const look = (page: Page, section: string | RegExp, picture: string): Promise<{ middle: number[]; colours: number; width: number }> =>
  page.getByRole('region', { name: section }).getByRole('img', { name: picture }).first().evaluate((c) => {
    const canvas = c as HTMLCanvasElement;
    const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
    const at = (Math.floor(canvas.height / 2) * canvas.width + Math.floor(canvas.width / 2)) * 4;
    return { middle: [...data.slice(at, at + 4)], colours: new Set(new Uint32Array(data.buffer)).size, width: canvas.getBoundingClientRect().width };
  });

/**
 * Copies an example without its approvals, so that checks neither change its files nor depend on what is approved. The
 * copy lies in the repository to find the same packages.
 */
function copyExample(example: string, name: string): string {
  const dir = path.join(repoRoot, '.session', name);
  rmSync(dir, { recursive: true, force: true });
  cpSync(path.join(repoRoot, 'examples', example), dir, {
    recursive: true, filter: (from) => !/[\\/](node_modules|dist)$/.test(from) && !/(-approvals\.json|approved-art)$/.test(from),
  });
  writeFileSync(path.join(dir, 'tsconfig.json'), '{}');
  return dir;
}

const SERVER = { port: 0, host: '127.0.0.1', open: false };

const test = base.extend<{}, { dev: { url: string; dir: string }; art: { url: string; dir: string }; built: { url: string } }>({
  dev: [async ({}, use) => {
    const dir = copyExample('arena', 'review-dev');
    const server = await createServer({ root: dir, logLevel: 'warn', server: SERVER });
    await server.listen();
    await use({ url: server.resolvedUrls!.local[0]!, dir });
    await server.close();
    rmSync(dir, { recursive: true, force: true });
  }, { scope: 'worker' }],
  art: [async ({}, use) => {
    const dir = copyExample('sandbox', 'review-art');
    const server = await createServer({ root: dir, logLevel: 'warn', server: SERVER });
    await server.listen();
    await use({ url: server.resolvedUrls!.local[0]!, dir });
    await server.close();
    rmSync(dir, { recursive: true, force: true });
  }, { scope: 'worker' }],
  built: [async ({}, use) => {
    const dir = copyExample('arena', 'review-built');
    await build({ root: dir, logLevel: 'error' });
    const server = await preview({ root: dir, logLevel: 'warn', preview: SERVER });
    await use({ url: server.resolvedUrls!.local[0]! });
    await server.close();
    rmSync(dir, { recursive: true, force: true });
  }, { scope: 'worker' }],
});

test.use({ exampleName: 'arena' });

test('the built page plays every variant and the tune, and shows pictures and checks (listen)', async ({ page, example }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${example.url}review/`);
  await expect(page.getByRole('navigation').getByRole('button')).toHaveCount(10);
  await choose(page, 'sword-hit', 'sound sword-hit');
  expect(await colours(page, 'Listen')).toBeGreaterThan(50);
  await expect(page.getByRole('region', { name: 'Checks' })).toContainText('variants');
  await expect(page.getByRole('region', { name: 'Checks' }).getByText('✕ fail')).toHaveCount(0);
  await expect(page.getByText('Your answers')).toBeHidden();
  await expect(page.getByText('Played by hit (volume 0.6)')).toBeVisible();

  for (let i = 1; i <= 6; i++) {
    const button = page.getByRole('button', { name: `Variant ${i}`, exact: true });
    await button.click();
    await heard(page);
    await expect(button).toHaveAttribute('aria-pressed', 'true');
  }
  // One that ends by itself stops.
  await expect.poll(async () => (await state(page)).playing).toBe(false);
  await choose(page, 'punch', 'sound punch');
  await page.getByRole('button', { name: 'Play all' }).click();
  await expect(page.getByRole('button', { name: 'Variant 6', exact: true })).toHaveAttribute('aria-pressed', 'true', { timeout: 15_000 });
  await expect.poll(async () => (await state(page)).playing).toBe(false);

  await choose(page, 'last-stand', 'tune last-stand');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await heard(page);
  await page.getByRole('button', { name: 'As in calm' }).click();
  await expect(page.getByRole('checkbox', { name: /drums/ })).not.toBeChecked();
  await expect(page.getByRole('checkbox', { name: /pad/ })).toBeChecked();
  expect((await state(page)).playing).toBe(true);
  // With every layer off the tune goes on in silence.
  for (const name of [/pad/, /bass/]) await page.getByRole('checkbox', { name }).uncheck();
  await expect.poll(async () => (await state(page)).level).toBeLessThan(0.0005);
  await page.getByRole('button', { name: 'Stop' }).click();
  expect(await state(page)).toMatchObject({ playing: false, warnings: [] });
  expect(errors).toEqual([]);
});

test('the built page keeps answers and gives them as lines (answers)', async ({ page, built }) => {
  await page.goto(`${built.url}review/`);
  await ready(page, 'model warden');
  await choose(page, 'bell-toll', 'sound bell-toll');
  await page.getByRole('button', { name: 'Approve', exact: true }).click();
  await page.getByRole('navigation').getByRole('button', { name: /^whoosh/ }).click();
  await ready(page, 'sound whoosh');
  await page.getByRole('textbox', { name: 'Note' }).fill('a little\nharsh');
  await page.getByRole('button', { name: 'Save note' }).click();
  const lines = page.getByRole('region', { name: 'Your answers' }).locator('pre');
  const expected = /^asset review: arena\napprove sound bell-toll sound-[0-9a-f]{16} \d{4}-\d\d-\d\d\nnote sound whoosh sound-[0-9a-f]{16} \d{4}-\d\d-\d\d a little harsh\n$/;
  expect(await lines.textContent()).toMatch(expected);
  await page.reload();
  await expect(page.getByText('1 of 10 approved')).toBeVisible();
  expect(await lines.textContent()).toMatch(expected);
  // Taking an answer back leaves nothing to copy.
  await choose(page, 'bell-toll', 'sound bell-toll');
  await page.getByRole('button', { name: 'Withdraw approval' }).click();
  await expect(page.getByText('0 of 10 approved')).toBeVisible();
  expect(await lines.textContent()).not.toContain('bell-toll');
});

test('the development page writes approvals, follows an edit and compares (compare)', async ({ page, dev }) => {
  const file = path.join(dev.dir, 'audio-approvals.json');
  const kdl = path.join(dev.dir, 'content/audio.kdl');
  await page.goto(`${dev.url}review/`);
  await ready(page, 'model warden');
  await choose(page, 'bell-toll', 'sound bell-toll');
  expect(existsSync(file)).toBe(false);
  await choose(page, 'punch', 'sound punch');
  await page.getByRole('button', { name: 'Approve', exact: true }).click();
  await expect(page.getByText('1 of 10 approved')).toBeVisible();
  const { approved } = JSON.parse(readFileSync(file, 'utf8')).sound.punch;
  expect(approved.key).toMatch(/^sound-[0-9a-f]{16}$/);
  expect(approved.spec.level).toBe(-17);

  // A change to the sound: the page follows it, and has both versions.
  const before = readFileSync(kdl, 'utf8');
  writeFileSync(kdl, before.replace('force=1.5', 'force=0.4'));
  await expect(page.getByText(/and the sound changed since/)).toBeVisible({ timeout: 20_000 });
  await ready(page, 'sound punch');
  for (const section of [/^As it is now/, /^As approved on/]) {
    const view = page.getByRole('region', { name: section });
    await view.getByRole('button', { name: 'Variant 1' }).click();
    await heard(page);
  }
  const pictures = await page.getByRole('img', { name: 'Frequency picture' }).evaluateAll((all) => all.map((c) => (c as HTMLCanvasElement).toDataURL()));
  expect(pictures).toHaveLength(2);
  expect(pictures[0]).not.toBe(pictures[1]);

  // A mistake is shown, and the page goes on when it is put right. The old sound is the approved one again.
  writeFileSync(kdl, before.replace('force=1.5', 'forse=1.5'));
  await expect(page.getByRole('alert')).toContainText('forse', { timeout: 20_000 });
  writeFileSync(kdl, before);
  await expect(page.getByText('1 of 10 approved')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('alert')).toHaveCount(0);
  // Another site's form cannot write the file.
  const refused = await page.request.post(`${dev.url}review/review`, { headers: { 'content-type': 'text/plain' }, data: '{"text":""}' });
  expect(refused.status()).toBe(415);
});

test('the built page draws a model in the light of the game, turns it and plays it (model)', async ({ page, example }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // Links to the listening page lead here.
  await page.goto(`${example.url}listen/`);
  await page.waitForURL(`${example.url}review/`);
  await choose(page, 'warden', 'model warden');
  await expect(page.getByRole('region', { name: 'Brief' })).toContainText('A heavy guard with a blade');
  await expect(page.getByText('3968 triangles')).toBeVisible();
  const shot = await look(page, 'Look', 'Large');
  expect(shot.colours).toBeGreaterThan(100);
  expect((await look(page, 'Look', 'Silhouette')).middle).toEqual([16, 16, 16, 255]);

  const picture = page.getByRole('img', { name: 'Large' });
  const pixels = (): Promise<string> => picture.evaluate((c) => (c as HTMLCanvasElement).toDataURL());
  const first = await pixels();
  await page.getByRole('slider', { name: 'Turn' }).fill('180');
  const behind = await pixels();
  expect(behind).not.toBe(first);
  await page.getByRole('combobox', { name: 'Light' }).selectOption('Plain light');
  const plain = await pixels();
  expect(plain).not.toBe(behind);
  await page.getByRole('button', { name: 'attack' }).click();
  expect(await pixels()).not.toBe(plain);
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  const swing = await pixels();
  await expect.poll(pixels).not.toBe(swing);

  // A model leaves nothing behind on the graphics card.
  const held = (await state(page)).memory;
  for (let i = 0; i < 3; i++) {
    await choose(page, 'punch', 'sound punch');
    await choose(page, 'warden', 'model warden');
  }
  expect((await state(page)).memory).toEqual(held);
  expect(errors).toEqual([]);
});

test('the development page approves art, follows an edit and compares (art)', async ({ page, art }) => {
  test.setTimeout(120_000);
  const at = (...parts: string[]): string => path.join(art.dir, ...parts);
  const saved = (): Record<string, Record<string, { approved?: { key: string } }>> => JSON.parse(readFileSync(at('art-approvals.json'), 'utf8'));
  await page.goto(`${art.url}review/`);
  await ready(page, 'model urn');
  await expect(page.getByText('model ghost: its file is not there')).toBeVisible();

  // A sheet shows a group at once and approves all of it.
  await choose(page, 'All 2 at once', 'sheet Pictures: icons');
  await expect(page.getByRole('img', { name: 'icons/key night' })).toBeVisible();
  await page.getByRole('button', { name: 'Approve these 2' }).click();
  await expect(page.getByText('All of them are approved.')).toBeVisible();
  expect(Object.keys(saved()['picture']!)).toEqual(['icons/heart', 'icons/key']);
  expect(readdirSync(at('approved-art'))).toHaveLength(4);
  for (const id of ['urn', 'warden', 'rat']) {
    await choose(page, id, id === 'rat' ? 'sprite rat' : `model ${id}`);
    await page.getByRole('button', { name: 'Approve', exact: true }).click();
    await expect(page.getByText(/^Approved on [-0-9]+\.$/)).toBeVisible();
  }
  expect((await look(page, 'Look', 'Large')).colours).toBeGreaterThan(4);
  await page.getByRole('button', { name: 'Play', exact: true }).click();

  // An edit of the KDL that the painter reads: two pixels of the key change, in both styles.
  await choose(page, 'key', 'picture icons/key');
  expect((await look(page, 'Look', 'At its size in the game')).width).toBeCloseTo(78, 0);
  const kdl = at('content/icons.kdl');
  writeFileSync(kdl, readFileSync(kdl, 'utf8').replace('"#+..+########"', '"#+..+######++"'));
  await expect(page.getByText('day and night changed since')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText('2 pixels differ')).toBeVisible();
  await page.getByRole('button', { name: 'Flip to the approved one' }).click();
  await expect(page.getByRole('region', { name: 'Look' }).getByRole('img', { name: /^As approved on/ })).toHaveCount(2);

  // An edit of the painter's code.
  const code = at('src/pictures.ts');
  writeFileSync(code, readFileSync(code, 'utf8').replace('colour & 255, 255]', 'colour & 255, 200]'));
  await expect(page.getByText(/^\d{2} pixels differ/)).toBeVisible({ timeout: 20_000 });

  // A model file that changed: both versions are drawn. A name inside it is enough to make it another file.
  const glb = at('public/assets/models/warden.rigged.glb');
  const bytes = readFileSync(glb);
  const name = bytes.indexOf('"generator":"') + '"generator":"'.length;
  bytes[name] = bytes[name] === 88 ? 89 : 88;
  writeFileSync(glb, bytes);
  await expect(page.getByRole('navigation').getByRole('button', { name: /^warden/ })).toContainText('changed', { timeout: 20_000 });
  await choose(page, 'warden', 'model warden');
  await expect(page.getByText('and the model changed since')).toBeVisible();
  for (const section of [/^As it is now/, /^As approved on/]) expect((await look(page, section, 'Large')).colours).toBeGreaterThan(100);

  // A recipe that changed: the approved one is made again from its copy, though the export no longer has it.
  const bundle = at('public/assets/recipes/recipes.json');
  const recipes = JSON.parse(readFileSync(bundle, 'utf8')) as { recipes: { urn: { module: string; sourceHash: string } } };
  const old = at('public/assets/recipes', recipes.recipes.urn.module);
  writeFileSync(at('public/assets/recipes/modules/urn.new.js'), `${readFileSync(old, 'utf8')}\n// Another version.\n`);
  recipes.recipes.urn.module = 'modules/urn.new.js';
  recipes.recipes.urn.sourceHash = '0123456789abcdef';
  writeFileSync(bundle, JSON.stringify(recipes));
  rmSync(old);
  await expect(page.getByRole('navigation').getByRole('button', { name: /^urn/ })).toContainText('changed', { timeout: 20_000 });
  await choose(page, 'urn', 'model urn');
  await expect(page.getByText('and the recipe changed since')).toBeVisible();
  await page.getByRole('combobox', { name: 'Variant' }).selectOption('3');
  for (const section of [/^As it is now/, /^As approved on/]) {
    await expect.poll(async () => (await look(page, section, 'Large')).colours).toBeGreaterThan(20);
  }
  await expect(page.getByRole('alert')).toBeHidden();
});
