// E27 acceptance (docs/design/E27-asset-contracts.md section 6). The sandbox's `made` level draws models and a sprite that its makers made, and
// leaving it frees them. The development server's review page, on a copy, shows all four types and follows an edit of a record.

import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { type Page } from '@playwright/test';
import { createServer } from 'vite';
import { copyExample, expect, stepHook, test as base, waitForHook } from './fixtures.ts';

interface Info { level: string; stats: { views: number; assets: number; geometries: number; textures: number; triangles: number } }

const test = base.extend<{}, { dev: { url: string; dir: string } }>({
  dev: [async ({}, use) => {
    const dir = copyExample('sandbox', 'made-dev', ['audio-approvals.json', 'art-approvals.json', 'approved-art']);
    const server = await createServer({ root: dir, logLevel: 'warn', server: { port: 0, host: '127.0.0.1', open: false } });
    await server.listen();
    await use({ url: server.resolvedUrls!.local[0]!, dir });
    await server.close();
    rmSync(dir, { recursive: true, force: true });
  }, { scope: 'worker' }],
});
test.use({ exampleName: 'sandbox' });

const loadLevel = (page: Page, id: string): Promise<void> =>
  page.evaluate((level) => (globalThis as unknown as { __engineTest: { loadLevel(id: string): Promise<void> } }).__engineTest.loadLevel(level), id);

test('a level draws what the makers made, and leaving it frees them', async ({ page, example }) => {
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => { if (m.type() === 'warning' && /asset|model|sprite/i.test(m.text())) problems.push(m.text()); });
  await page.goto(`${example.url}?loop=manual&level=empty`);
  await waitForHook(page);
  // Once there and back first, so that what the page keeps for good is counted in both.
  await loadLevel(page, 'made');
  await stepHook(page, 1);
  await loadLevel(page, 'empty');
  const held = ({ stats: { assets, geometries, textures, views } }: Info): object => ({ assets, geometries, textures, views });
  const before = held(await stepHook<Info>(page, 1));
  await loadLevel(page, 'made');
  const { stats } = await stepHook<Info>(page, 1);
  expect(stats.views).toBeGreaterThanOrEqual(3);
  expect(stats.assets).toBeGreaterThanOrEqual(3);
  const picture = (): Promise<string> => page.evaluate(() => {
    (globalThis as unknown as { __engineTest: { step(t: number): void } }).__engineTest.step(0);
    return document.querySelector('canvas')!.toDataURL();
  });
  // The dummies sway and the slime slides: half a second on, the picture is another.
  const first = await picture();
  await stepHook(page, 30);
  expect(await picture()).not.toBe(first);
  await loadLevel(page, 'empty');
  expect(held(await stepHook<Info>(page, 1))).toEqual(before);
  expect(problems).toEqual([]);
});

test('the review page shows all four types against their briefs, and follows a record', async ({ page, dev }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${dev.url}review/`);
  const choose = (name: RegExp): Promise<void> => page.getByRole('navigation').getByRole('button', { name }).click();
  const brief = page.getByRole('region', { name: 'Brief' });
  await choose(/^straw-dummy/);
  await expect(brief).toContainText('A sack on a post to hit');
  await expect(brief).toContainText('at most 700 triangles');
  await choose(/^slime/);
  await expect(brief).toContainText('A soft blob that slides');
  await choose(/^miller/);
  await expect(brief).toContainText('A broad man with a beard');
  await choose(/^potion/);
  await expect(brief).toContainText('A flask with something in it');

  // Its triangles stay as they are, and its height follows the record.
  await choose(/^straw-dummy/);
  await expect(page.getByText('1.7 m high', { exact: false }).first()).toBeVisible();
  const file = path.join(dev.dir, 'content/makers/model.kdl');
  writeFileSync(file, readFileSync(file, 'utf8').replace('dummy "straw-dummy" height=1.7', 'dummy "straw-dummy" height=2.5'));
  await expect(page.getByText('2.5 m high', { exact: false }).first()).toBeVisible({ timeout: 20_000 });
  expect(errors).toEqual([]);
});
