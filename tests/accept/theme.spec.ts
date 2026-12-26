// E25 acceptance (docs/design/E25-theme-record.md section 4). On a copy of the arena, saving its theme changes the open menu and
// the banners in the running page, frees what they replace, and gives the music another version on the review page.

import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { type Page } from '@playwright/test';
import { createServer } from 'vite';
import { copyExample, expect, stepHook, test as base, waitForHook } from './fixtures.ts';

interface Info { banner: string; ui: { screens: string[] }; stats: { assets: number; textures: number } }

const test = base.extend<{}, { dev: { url: string; dir: string } }>({
  dev: [async ({}, use) => {
    const dir = copyExample('arena', 'theme-dev');
    const server = await createServer({ root: dir, logLevel: 'warn', server: { port: 0, host: '127.0.0.1', open: false } });
    await server.listen();
    await use({ url: server.resolvedUrls!.local[0]!, dir });
    await server.close();
    rmSync(dir, { recursive: true, force: true });
  }, { scope: 'worker' }],
});

/** The accent colour in the menu layer, as the browser computes it. */
const accent = (page: Page): Promise<string> => page.evaluate(() => {
  const probe = document.createElement('i');
  probe.style.color = 'var(--ui-accent)';
  document.querySelector('.de-layer-menu')!.append(probe);
  const { color } = getComputedStyle(probe);
  probe.remove();
  return color;
});

test('one record changes the menu, the banners and the music', async ({ page, dev }) => {
  const file = path.join(dev.dir, 'content/theme.kdl');
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${dev.url}?loop=manual&menus=1`);
  await waitForHook(page);
  const before = await stepHook<Info>(page, 0);
  expect(before.ui.screens).toEqual(['main']);
  expect(before.stats.assets).toBeGreaterThan(0);
  expect(await accent(page)).toBe('rgb(224, 160, 64)');
  await page.evaluate(() => { (globalThis as { samePage?: boolean }).samePage = true; });

  writeFileSync(file, readFileSync(file, 'utf8').replace('accent="#e0a040"', 'accent="#70c0e0"').replace('key="D"', 'key="A"'));
  await expect.poll(async () => (await stepHook<Info>(page, 0)).banner, { timeout: 20_000 }).not.toBe(before.banner);
  const after = await stepHook<Info>(page, 0);
  expect(await accent(page)).toBe('rgb(112, 192, 224)');
  expect(after.stats.assets, 'the old banner is freed').toBe(before.stats.assets);
  expect(after.stats.textures).toBe(before.stats.textures);
  expect(await page.evaluate(() => (globalThis as { samePage?: boolean }).samePage), 'the page was not reloaded').toBe(true);

  await page.goto(`${dev.url}review/`);
  await expect(page.getByRole('navigation').getByRole('button', { name: /last-stand/ })).toContainText('changed');
  await expect(page.getByRole('navigation').getByRole('button', { name: /^whoosh/ })).toContainText('approved');
  await page.getByRole('navigation').getByRole('button', { name: /last-stand/ }).click();
  await expect(page.getByText(/and the style changed since/)).toBeVisible();
  // The pit's light is the theme's, and the page still shows models in it.
  await page.getByRole('navigation').getByRole('button', { name: /^warden/ }).click();
  await expect(page.getByRole('combobox', { name: 'Light' })).toHaveValue('pit');
  expect(errors).toEqual([]);
});
