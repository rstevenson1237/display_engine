// E3 acceptance (docs/design/E3-render-and-art.md section 11.2): the sandbox draws greybox shapes, the walking warden
// and the ghoul sprite through the engine. The page runs in manual mode, so every picture comes from fixed ticks.

import { type Page } from '@playwright/test';
import { expect, test, waitForHook } from './fixtures.ts';

test.use({ exampleName: 'sandbox' });

interface Info {
  level: string;
  stats: { views: number; assets: number; geometries: number; textures: number; contextLosses: number; buffer: [number, number] };
  warden: { clip: string; lod: number; at: [number, number, number]; next: number } | null;
  ghoul: { facing: string } | null;
}

async function open(page: Page, url: string, query = ''): Promise<void> {
  await page.setViewportSize({ width: 960, height: 600 });
  await page.goto(`${url}?loop=manual${query}`);
  await waitForHook(page);
}

const step = (page: Page, ticks: number, alpha = 0): Promise<Info> => page.evaluate(([t, a]) => {
  const hook = (globalThis as unknown as { __engineTest: { step(t: number, a: number): void; info: unknown } }).__engineTest;
  hook.step(t!, a!);
  return hook.info;
}, [ticks, alpha]) as Promise<Info>;

const call = (page: Page, name: string, ...args: unknown[]): Promise<void> => page.evaluate(async ([n, rest]) => {
  const hook = (globalThis as unknown as { __engineTest: Record<string, (...a: unknown[]) => unknown> }).__engineTest;
  await hook[n as string]!(...(rest as unknown[]));
}, [name, args] as const);

test('draws the sandbox, and the ghoul turns with the camera (pictures)', async ({ page, example }) => {
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await open(page, example.url);
  const front = await step(page, 30);
  expect(front.level).toBe('sandbox');
  expect(front.warden?.clip).toBe('walk');
  await expect(page.locator('canvas')).toHaveScreenshot('sandbox-front.png');

  await call(page, 'orbit', 100);
  const orbited = await step(page, 0);
  expect(orbited.ghoul?.facing).not.toBe(front.ghoul?.facing);
  await expect(page.locator('canvas')).toHaveScreenshot('sandbox-orbit.png');
  expect(errors).toEqual([]);
});

test('the warden walks its path', async ({ page, example }) => {
  await open(page, example.url);
  const before = await step(page, 30);
  const after = await step(page, 60);
  expect(after.warden?.clip).toBe('walk');
  expect(after.warden?.at).not.toEqual(before.warden?.at);
  expect(after.warden?.lod).toBeGreaterThanOrEqual(0);
});

test('loading then unloading a level returns the memory counts to where they started (leaks)', async ({ page, example }) => {
  await open(page, example.url, '&level=empty');
  // One round first: three.js makes a few things once per renderer on first use (such as the lookup texture its
  // physically based materials share), and keeps them until the renderer goes. Those are not a level's to free.
  await call(page, 'loadLevel', 'sandbox');
  await step(page, 10);
  await call(page, 'loadLevel', 'empty');
  const start = (await step(page, 1)).stats;
  await call(page, 'loadLevel', 'sandbox');
  const loaded = (await step(page, 10)).stats;
  expect(loaded.views).toBeGreaterThan(start.views);
  expect(loaded.textures).toBeGreaterThan(start.textures);
  await call(page, 'loadLevel', 'empty');
  const end = (await step(page, 1)).stats;
  expect({ views: end.views, assets: end.assets, geometries: end.geometries, textures: end.textures })
    .toEqual({ views: start.views, assets: start.assets, geometries: start.geometries, textures: start.textures });
});

test('a lost graphics context recovers to the same picture (recovery)', async ({ page, example }) => {
  await open(page, example.url);
  await step(page, 30);
  await call(page, 'loseContext');
  await page.waitForTimeout(100);
  await call(page, 'restoreContext');
  const info = await step(page, 0);
  expect(info.stats.contextLosses).toBe(1);
  await expect(page.locator('canvas')).toHaveScreenshot('sandbox-front.png');
});

test('a model whose file is missing draws a placeholder and warns once (placeholder)', async ({ page, example }) => {
  await open(page, example.url, '&level=missing');
  await step(page, 5);
  const info = await step(page, 5);
  const warnings = await page.evaluate(() => (globalThis as unknown as { __engineTest: { warnings: string[] } }).__engineTest.warnings);
  expect(warnings.filter((w) => w.includes('model:ghost'))).toHaveLength(1);
  expect(info.stats.views).toBe(1);
  expect(info.stats.assets).toBeGreaterThan(0);
});

test('the pixel profile keeps the buffer 200 pixels high when the page resizes (profiles)', async ({ page, example }) => {
  await open(page, example.url);
  expect((await step(page, 0)).stats.buffer).toEqual([320, 200]);
  await page.setViewportSize({ width: 1300, height: 700 });
  await page.evaluate(() => { document.querySelector<HTMLElement>('#view')!.style.cssText = 'width: 1200px; height: 600px'; });
  expect((await step(page, 0)).stats.buffer).toEqual([400, 200]);
});

test('1,000 moving entities hold the tick budget in the browser too (stress)', async ({ page, example }) => {
  await open(page, example.url, '&movers=1000');
  await step(page, 10);
  const info = await step(page, 30) as Info & { timings: { ticks: number; draw: number } };
  expect(info.stats.views).toBeGreaterThan(1000);
  // 30 ticks in one frame: the budget is 4 ms a tick.
  expect(info.timings.ticks / 30).toBeLessThan(4);
  console.log(`1,000 movers: ${(info.timings.ticks / 30).toFixed(2)} ms a tick, ${info.timings.draw.toFixed(1)} ms to draw`);
});

test('flat sprites from straight above keep whole pixels, and the lower row covers the upper (pixel art)', async ({ page, example }) => {
  await open(page, example.url, '&level=pixels');
  const info = await step(page, 2);
  expect(info.level).toBe('pixels');
  await expect(page.locator('canvas')).toHaveScreenshot('sandbox-pixels.png');
});
