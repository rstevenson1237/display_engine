// E7 acceptance (docs/design/E7-generation.md section 6): worlds generated at load time in the sandbox. Every page
// runs in manual mode, so pictures come from fixed steps and no clock.

import { type Page } from '@playwright/test';
import { createSim } from 'display-engine/core';
import { levelRequests } from 'display-engine/content';
import { encodeResult, hashBytes, procgenContent } from 'display-engine/procgen/gen';
import { content } from '../../examples/sandbox/src/content.gen.ts';
import { expect, stepHook, test, waitForHook } from './fixtures.ts';

test.use({ exampleName: 'sandbox' });

interface Stats { generated: number; memoryHits: number; cacheHits: number; failed: number; workerMs: number; mainMs: number }
interface Info {
  level: string;
  procgen: {
    stats: Stats | null; results: Record<string, string>; anchors: Record<string, number[]>; progress: [number, number][];
  };
}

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

/** What Node makes for a level of the sandbox: each request's key and the hash of its result's encoding. */
function nodeResults(level: string, seed: number): Record<string, string> {
  const sim = createSim({ content, plugins: [procgenContent], seed });
  const out: Record<string, string> = {};
  for (const r of levelRequests(content, sim.registry, seed, level)) {
    out[r.key] = hashBytes(encodeResult(r.generator.generate!(r.settings, r.seed)));
  }
  return out;
}

test('the outdoors level shows generated hills, rocks, trees and a sun (picture)', async ({ page, example }) => {
  await open(page, example.url, 'outdoors');
  const info = await stepHook<Info>(page, 1);
  expect(info.level).toBe('outdoors');
  expect(Object.keys(info.procgen.results).length).toBe(3);
  await expect(page.locator('canvas')).toHaveScreenshot('procgen-outdoors.png');
});

test('the night level shows stars from a seed (picture)', async ({ page, example }) => {
  await open(page, example.url, 'night');
  await stepHook<Info>(page, 1);
  await expect(page.locator('canvas')).toHaveScreenshot('procgen-night.png');
});

test('a dungeon generated in the browser matches the same seed generated in Node (picture)', async ({ page, example }) => {
  await open(page, example.url, 'dungeon');
  const info = await stepHook<Info>(page, 1);
  expect(info.procgen.results).toEqual(nodeResults('dungeon', 1));
  expect(Object.keys(info.procgen.anchors).sort()).toEqual(
    ['entrance', 'far', ...Array.from({ length: 8 }, (_, i) => [`room-${i + 1}`, `room:r${i + 1}`]).flat()].sort());
  await expect(page.locator('canvas')).toHaveScreenshot('procgen-dungeon.png');
});

test('terrain and scatter made in workers match Node byte for byte', async ({ page, example }) => {
  await open(page, example.url, 'sandbox');
  await page.evaluate(() => caches.delete('display-engine-gen-1'));
  const info = await loadLevel(page, 'outdoors');
  expect(info.procgen.stats!.generated).toBe(3);
  expect(info.procgen.results).toEqual(nodeResults('outdoors', 1));
});

test('a second load of the same level generates nothing and reads the cache', async ({ page, example }) => {
  await open(page, example.url, 'sandbox');
  await page.evaluate(() => caches.delete('display-engine-gen-1'));
  const first = await loadLevel(page, 'outdoors');
  expect(first.procgen.stats).toMatchObject({ generated: 3, cacheHits: 0, failed: 0 });
  // Progress counts the three results, then the level's assets, and ends complete.
  const progress = first.procgen.progress;
  expect(progress[0]![0]).toBe(0);
  expect(progress.at(-1)![0]).toBe(progress.at(-1)![1]);
  expect(progress.at(-1)![1]).toBeGreaterThan(3);
  expect(progress.map(([d]) => d)).toEqual([...progress.map(([d]) => d)].sort((a, b) => a - b));
  await page.reload();
  await waitForHook(page);
  const second = await loadLevel(page, 'outdoors');
  expect(second.procgen.stats).toMatchObject({ generated: 0, cacheHits: 3, failed: 0 });
  expect(second.procgen.results).toEqual(first.procgen.results);
});

test('generation never blocks the page for more than 50 ms', async ({ page, example }) => {
  await open(page, example.url, 'sandbox');
  await page.evaluate(() => caches.delete('display-engine-gen-1'));
  const measured = await page.evaluate(async () => {
    const tasks: number[] = [];
    const observer = new PerformanceObserver((list) => { for (const e of list.getEntries()) tasks.push(e.duration); });
    observer.observe({ type: 'longtask', buffered: false });
    // Frames keep coming while the workers generate: count the gaps between them.
    let last = performance.now(), worstGap = 0, running = true;
    const frame = (now: number) => {
      worstGap = Math.max(worstGap, now - last);
      last = now;
      if (running) requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
    const hook = (globalThis as unknown as {
      __engineTest: { prepare(id: string): Promise<void>; info: { procgen: { stats: unknown } } };
    }).__engineTest;
    const start = performance.now();
    await hook.prepare('outdoors-large');
    const took = performance.now() - start;
    running = false;
    await new Promise((r) => setTimeout(r, 100));
    observer.disconnect();
    return { tasks, worstGap, took, stats: hook.info.procgen.stats as { generated: number; workerMs: number; mainMs: number } };
  });
  console.log(`outdoors-large: generated in ${measured.took.toFixed(0)} ms, workers ${measured.stats.workerMs.toFixed(0)} ms,`
    + ` page ${measured.stats.mainMs.toFixed(1)} ms, longest task ${Math.max(0, ...measured.tasks).toFixed(0)} ms,`
    + ` longest frame gap ${measured.worstGap.toFixed(0)} ms`);
  expect(measured.stats.generated).toBe(4);
  expect(measured.stats.workerMs).toBeGreaterThan(0);
  expect(measured.tasks.filter((d) => d > 50)).toEqual([]);
});

test('leaving a generated level frees its meshes and its results', async ({ page, example }) => {
  // The sky dome is made once, the first time a level has a sky, and kept: visit one first.
  await open(page, example.url, 'night');
  await loadLevel(page, 'sandbox');
  const before = await stepHook<Info & { stats: { geometries: number; views: number } }>(page, 1);
  for (const level of ['outdoors', 'dungeon', 'night', 'sandbox']) await loadLevel(page, level);
  const after = await stepHook<Info & { stats: { geometries: number; views: number } }>(page, 1);
  expect(after.stats.geometries).toBe(before.stats.geometries);
  expect(after.stats.views).toBe(before.stats.views);
  expect(after.procgen.results).toEqual({});
});
