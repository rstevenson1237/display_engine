// E7's artgen part (docs/design/E7-generation.md section 9; accept list in docs/design/A1-A3-artgen-generation.md
// section 7.4): models generated from artgen's barrel recipe while the sandbox's `barrels` level loads.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { type Page } from '@playwright/test';
import { generateModel, type AssetModule, type Direction, type FinishModule, type RecipeEntry } from 'artgen-generate/models';
import { hashBytes } from 'display-engine/procgen/gen';
import { expect, stepHook, test, waitForHook } from './fixtures.ts';

test.use({ exampleName: 'sandbox' });

interface Stats { generated: number; memoryHits: number; cacheHits: number; failed: number; workerMs: number; mainMs: number }
interface Info {
  level: string;
  stats: { geometries: number; textures: number; views: number; assets: number };
  art: {
    stats: Stats | null;
    results: Record<string, { key: string; hash: string }>;
    models: { entity: number; key: string; drawn: boolean }[];
  };
}

const CACHE = 'display-engine-art-1';

async function open(page: Page, url: string, level: string): Promise<void> {
  await page.setViewportSize({ width: 960, height: 600 });
  await page.goto(`${url}?loop=manual&level=${level}`);
  await waitForHook(page);
}

const loadLevel = (page: Page, id: string): Promise<Info> => page.evaluate(async (level) => {
  const hook = (globalThis as unknown as { __engineTest: { loadLevel(id: string): Promise<void>; info: unknown } }).__engineTest;
  await hook.loadLevel(level);
  return hook.info;
}, id) as Promise<Info>;

const call = (page: Page, name: 'save' | 'restore'): Promise<Info> => page.evaluate((n) => {
  const hook = (globalThis as unknown as { __engineTest: Record<string, () => void> & { info: unknown } }).__engineTest;
  hook[n]!();
  return hook.info;
}, name) as Promise<Info>;

/** Variant 0 of the barrel, generated in Node from the sandbox's recipe bundle: the hash of its `.glb`. */
async function nodeVariantZero(): Promise<string> {
  const dir = new URL('../../examples/sandbox/public/assets/recipes/', import.meta.url);
  const bundle = JSON.parse(readFileSync(new URL('recipes.json', dir), 'utf8')) as {
    direction: Direction; recipes: Record<string, RecipeEntry>;
  };
  const entry = bundle.recipes['barrel']!;
  const module = await import(fileURLToPath(new URL(entry.module, dir))) as AssetModule;
  const finish = await import(fileURLToPath(new URL(entry.finish!, dir))) as FinishModule;
  const glb = generateModel({ entry, module, finish }, bundle.direction).glb;
  return hashBytes(glb.slice().buffer);
}

const barrels = (info: Info) => info.art.models.filter((m) => m.key.startsWith('model-gen:barrel/'));

test('twenty barrels from one varied prefab load as at least ten distinct models (picture)', async ({ page, example }) => {
  await open(page, example.url, 'sandbox');
  await page.evaluate((name) => caches.delete(name), CACHE);
  await loadLevel(page, 'barrels');
  const info = await stepHook<Info>(page, 1);
  const varied = barrels(info).filter((m) => m.key !== 'model-gen:barrel/0');
  expect(varied).toHaveLength(20);
  expect(new Set(varied.map((m) => m.key)).size).toBeGreaterThanOrEqual(10);
  // loadLevel waited for every model: none is a greybox now.
  expect(barrels(info).every((m) => m.drawn)).toBe(true);
  expect(info.art.stats).toMatchObject({ failed: 0, cacheHits: 0 });
  expect(info.art.stats!.generated).toBe(new Set(barrels(info).map((m) => m.key)).size);
  await expect(page.locator('canvas')).toHaveScreenshot('artgen-barrels.png');
});

test('a reload generates nothing and reads every model from the cache', async ({ page, example }) => {
  await open(page, example.url, 'sandbox');
  await page.evaluate((name) => caches.delete(name), CACHE);
  const first = await loadLevel(page, 'barrels');
  const distinct = new Set(barrels(first).map((m) => m.key)).size;
  expect(first.art.stats!.generated).toBe(distinct);
  await page.reload();
  await waitForHook(page);
  const second = await loadLevel(page, 'barrels');
  expect(second.art.stats).toMatchObject({ generated: 0, cacheHits: distinct, failed: 0 });
  expect(second.art.results).toEqual(first.art.results);
});

test('saving and restoring keeps each barrel its variant', async ({ page, example }) => {
  await open(page, example.url, 'barrels');
  const saved = await call(page, 'save');
  const keys = (info: Info) => Object.fromEntries(barrels(info).map((m) => [m.entity, m.key]));
  // Loading the level again draws new seeds, so the barrels change; the restore brings the saved ones back.
  const reloaded = await loadLevel(page, 'barrels');
  expect(keys(reloaded)).not.toEqual(keys(saved));
  await call(page, 'restore');
  const restored = await stepHook<Info>(page, 1);
  expect(keys(restored)).toEqual(keys(saved));
});

test('a request the recipe refuses draws a greybox and one clear warning', async ({ page, example }) => {
  const messages: string[] = [];
  page.on('console', (m) => { if (m.type() === 'warning' || m.type() === 'error') messages.push(m.text()); });
  await open(page, example.url, 'sandbox');
  messages.length = 0;
  await loadLevel(page, 'barrels-refused');
  const info = await stepHook<Info>(page, 2);
  const refused = barrels(info);
  expect(refused).toEqual([expect.objectContaining({ key: 'model-gen:barrel/0?hoops=2', drawn: false })]);
  expect(info.art.stats!.failed).toBe(1);
  const about = messages.filter((m) => m.includes('barrel'));
  expect(about).toHaveLength(1);
  expect(about[0]).toContain('hoops is not an open parameter');
});

test('generating the barrels never blocks the page for more than 50 ms', async ({ page, example }) => {
  await open(page, example.url, 'sandbox');
  await page.evaluate((name) => caches.delete(name), CACHE);
  const measured = await page.evaluate(async () => {
    const tasks: number[] = [];
    const observer = new PerformanceObserver((list) => { for (const e of list.getEntries()) tasks.push(e.duration); });
    observer.observe({ type: 'longtask', buffered: false });
    const hook = (globalThis as unknown as {
      __engineTest: { loadLevel(id: string, draw: boolean): Promise<void>; info: { art: { stats: Stats } } };
    }).__engineTest;
    const start = performance.now();
    // Loading only: the first frame that draws twenty new models compiles and uploads them, which is drawing.
    await hook.loadLevel('barrels', false);
    const took = performance.now() - start;
    await new Promise((r) => setTimeout(r, 100));
    observer.disconnect();
    return { tasks, took, stats: hook.info.art.stats };
  });
  console.log(`barrels: ${measured.stats.generated} models in ${measured.took.toFixed(0)} ms, workers`
    + ` ${measured.stats.workerMs.toFixed(0)} ms, page parsing ${measured.stats.mainMs.toFixed(0)} ms, longest task`
    + ` ${Math.max(0, ...measured.tasks).toFixed(0)} ms`);
  expect(measured.stats.generated).toBeGreaterThanOrEqual(10);
  expect(measured.tasks.filter((d) => d > 50)).toEqual([]);
});

test('variant 0 generated in the browser is the same file Node generates', async ({ page, example }) => {
  await open(page, example.url, 'barrels');
  const info = await stepHook<Info>(page, 1);
  expect(info.art.results['barrel/0']?.hash).toBe(await nodeVariantZero());
});

test('leaving the barrels frees their models', async ({ page, example }) => {
  // The sun's shadow map is made the first time a level has a sun, and kept: visit the barrels once first.
  await open(page, example.url, 'barrels');
  await loadLevel(page, 'sandbox');
  const before = await stepHook<Info>(page, 1);
  await loadLevel(page, 'barrels');
  await loadLevel(page, 'sandbox');
  const after = await stepHook<Info>(page, 1);
  expect(after.stats.geometries).toBe(before.stats.geometries);
  expect(after.stats.textures).toBe(before.stats.textures);
  expect(after.stats.assets).toBe(before.stats.assets);
});
