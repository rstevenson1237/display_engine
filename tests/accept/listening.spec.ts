// E20 acceptance (docs/design/E20-listening-page.md section 5). The arena's built listening page plays each variant and the
// tune, and gives answers as lines to copy. The development server's page, on a copy of the arena, writes the approvals
// file, follows an edit of the KDL, and plays the approved version beside the changed one.

import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { type Page } from '@playwright/test';
import { build, createServer, preview } from 'vite';
import { repoRoot } from '../../tools/harness/serve.ts';
import { expect, test as base } from './fixtures.ts';

interface State { ready: string | null; playing: boolean; level: number; warnings: string[] }

const state = (page: Page): Promise<State> =>
  page.evaluate(() => (globalThis as unknown as { __listening: { state: State } }).__listening.state);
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

/**
 * Copies the arena without its approvals, so that checks neither change the arena's files nor depend on what is approved. The
 * copy lies in the repository to find the same packages.
 */
function copyArena(name: string): string {
  const dir = path.join(repoRoot, '.session', name);
  rmSync(dir, { recursive: true, force: true });
  cpSync(path.join(repoRoot, 'examples/arena'), dir, {
    recursive: true, filter: (from) => !/[\\/](node_modules|dist)$/.test(from) && !from.endsWith('audio-approvals.json'),
  });
  writeFileSync(path.join(dir, 'tsconfig.json'), '{}');
  return dir;
}

const SERVER = { port: 0, host: '127.0.0.1', open: false };

const test = base.extend<{}, { dev: { url: string; dir: string }; built: { url: string } }>({
  dev: [async ({}, use) => {
    const dir = copyArena('listening-dev');
    const server = await createServer({ root: dir, logLevel: 'warn', server: SERVER });
    await server.listen();
    await use({ url: server.resolvedUrls!.local[0]!, dir });
    await server.close();
    rmSync(dir, { recursive: true, force: true });
  }, { scope: 'worker' }],
  built: [async ({}, use) => {
    const dir = copyArena('listening-built');
    await build({ root: dir, logLevel: 'error' });
    const server = await preview({ root: dir, logLevel: 'warn', preview: SERVER });
    await use({ url: server.resolvedUrls!.local[0]! });
    await new Promise((done) => server.httpServer.close(done));
    rmSync(dir, { recursive: true, force: true });
  }, { scope: 'worker' }],
});

test.use({ exampleName: 'arena' });

test('the built page plays every variant and the tune, and shows pictures and checks (listen)', async ({ page, example }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${example.url}listen/`);
  await expect(page.getByRole('navigation').getByRole('button')).toHaveCount(9);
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
  await page.goto(`${built.url}listen/`);
  await ready(page, 'sound bell-toll');
  await page.getByRole('button', { name: 'Approve', exact: true }).click();
  await page.getByRole('navigation').getByRole('button', { name: /^whoosh/ }).click();
  await ready(page, 'sound whoosh');
  await page.getByRole('textbox', { name: 'Note' }).fill('a little\nharsh');
  await page.getByRole('button', { name: 'Save note' }).click();
  const lines = page.getByRole('region', { name: 'Your answers' }).locator('pre');
  const expected = /^listening review: arena\napprove sound bell-toll sound-[0-9a-f]{16} \d{4}-\d\d-\d\d\nnote sound whoosh sound-[0-9a-f]{16} \d{4}-\d\d-\d\d a little harsh\n$/;
  expect(await lines.textContent()).toMatch(expected);
  await page.reload();
  await expect(page.getByText('1 of 9 approved')).toBeVisible();
  expect(await lines.textContent()).toMatch(expected);
  // Taking an answer back leaves nothing to copy.
  await choose(page, 'bell-toll', 'sound bell-toll');
  await page.getByRole('button', { name: 'Withdraw approval' }).click();
  await expect(page.getByText('0 of 9 approved')).toBeVisible();
  expect(await lines.textContent()).not.toContain('bell-toll');
});

test('the development page writes approvals, follows an edit and compares (compare)', async ({ page, dev }) => {
  const file = path.join(dev.dir, 'audio-approvals.json');
  const kdl = path.join(dev.dir, 'content/audio.kdl');
  await page.goto(`${dev.url}listen/`);
  await ready(page, 'sound bell-toll');
  expect(existsSync(file)).toBe(false);
  await choose(page, 'punch', 'sound punch');
  await page.getByRole('button', { name: 'Approve', exact: true }).click();
  await expect(page.getByText('1 of 9 approved')).toBeVisible();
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
  await expect(page.getByText('1 of 9 approved')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('alert')).toHaveCount(0);
  // Another site's form cannot write the file.
  const refused = await page.request.post(`${dev.url}listen/review`, { headers: { 'content-type': 'text/plain' }, data: '{"text":""}' });
  expect(refused.status()).toBe(415);
});
