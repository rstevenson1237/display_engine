// E32 acceptance (docs/design/E32-low-poly-shapes.md section 5): low-poly shapes and merged forms draw as they should,
// in few draw calls and in team colours, and leave nothing behind.

import { type Page } from '@playwright/test';
import { expect, test, waitForHook, stepHook } from './fixtures.ts';

test.use({ exampleName: 'sandbox' });

interface Info {
  stats: {
    calls: number; batches: number; instances: number; palettes: number; views: number; assets: number; geometries: number;
  };
  budget: { over: string[] } | null;
}

const load = (page: Page, id: string): Promise<void> => page.evaluate(async (level) => {
  await (globalThis as unknown as { __engineTest: { loadLevel(id: string): Promise<void> } }).__engineTest.loadLevel(level);
}, id);

test('trees and soldiers of many parts draw in a batch each, in their own and team colours (picture)', async ({ page, example }) => {
  const problems: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') problems.push(m.text()); });
  await page.setViewportSize({ width: 960, height: 600 });
  await page.goto(`${example.url}?loop=manual&level=forms`);
  await waitForHook(page);
  const info = await stepHook<Info>(page, 2);
  // Firs, crowned trees, and the soldiers of both teams.
  expect(info.stats.batches).toBe(3);
  expect(info.stats.instances).toBe(84);
  expect(info.stats.palettes).toBe(1);
  // Three batches and three stones, each drawn once and once for the sun's shadow, the ground, and the engine's own passes.
  expect(info.stats.calls).toBeLessThanOrEqual(18);
  expect((info.budget?.over ?? []).filter((b) => !b.endsWith('-ms'))).toEqual([]);
  await expect(page.locator('canvas')).toHaveScreenshot('forms.png');
  expect(problems.filter((p) => !p.includes('GPU stall'))).toEqual([]);
});

test('a level of forms leaves nothing behind', async ({ page, example }) => {
  await page.goto(`${example.url}?loop=manual&level=empty`);
  await waitForHook(page);
  await load(page, 'forms');
  await load(page, 'empty');
  const start = (await stepHook<Info>(page, 1)).stats;
  await load(page, 'forms');
  expect((await stepHook<Info>(page, 2)).stats.geometries).toBeGreaterThan(start.geometries);
  await load(page, 'empty');
  const end = (await stepHook<Info>(page, 1)).stats;
  for (const k of ['views', 'assets', 'geometries', 'batches', 'palettes'] as const) expect(end[k], k).toBe(start[k]);
});
