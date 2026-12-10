// E16 browser checks on the benchmark page (docs/design/E16-effects-and-performance.md section 5): batches, palette
// colours, stand-ins, particles and effect sprites, lamp shadow rationing, nothing left behind by a level, and the
// benchmark itself running every scene.

import { test, expect, waitForHook, stepHook } from './fixtures.ts';
import type { Page } from '@playwright/test';

test.use({ exampleName: 'bench' });
test.setTimeout(240_000);

interface Info {
  level: string;
  stats: {
    calls: number; triangles: number; textures: number; geometries: number; batches: number; instances: number;
    palettes: number; standIns: number; localShadows: number;
  };
  budget: { over: string[]; record: string } | null;
  effects: { fields: number; particles: number; sprites: number; played: number };
  models: { count: number; drawn: number; far: number };
  bench?: { done: boolean; text: string };
  materialTextures: number;
}

/** The budgets the browser can check: draw calls, triangles and textures. Times are measured in Node and on real cards. */
const overDrawing = (info: Info): string[] => (info.budget?.over ?? []).filter((b) => !b.endsWith('-ms'));

/** Steps one tick a frame, as a real frame loop does. */
const play = (page: Page, frames: number): Promise<Info> => page.evaluate((n) => {
  const hook = (globalThis as unknown as { __engineTest: { step(t: number): void; info: unknown } }).__engineTest;
  for (let i = 0; i < n; i++) hook.step(1);
  return hook.info;
}, frames) as Promise<Info>;

async function open(page: Page, example: { url: string }, query = 'loop=manual'): Promise<void> {
  await page.goto(`${example.url}?${query}`);
  await waitForHook(page, 120_000);
}

const load = (page: Page, id: string): Promise<Info> => page.evaluate(async (level) => {
  const hook = (globalThis as unknown as { __engineTest: { loadLevel(id: string): Promise<void>; info: unknown } }).__engineTest;
  await hook.loadLevel(level);
  return hook.info;
}, id) as Promise<Info>;

const quality = (page: Page, id: string): Promise<void> => page.evaluate((q) => {
  (globalThis as unknown as { __engineTest: { quality(id: string): void } }).__engineTest.quality(q);
}, id);

test('2,000 batched props draw in a few calls; the same props unbatched take one each', async ({ page, example }) => {
  await open(page, example);
  let info = await stepHook<Info>(page, 1);
  expect(info.level).toBe('props');
  expect(info.stats.batches).toBe(2);
  expect(info.stats.instances).toBe(2000);
  expect(info.stats.calls).toBeLessThan(12);
  expect(overDrawing(info)).toEqual([]);
  await load(page, 'props-unbatched');
  info = await stepHook<Info>(page, 1);
  expect(info.stats.batches).toBe(0);
  expect(info.stats.calls).toBeGreaterThan(500);
  expect(info.budget!.record).toBe('props-unbatched');
});

test('200 wardens in two team colours use the textures of one; the far ones draw as stand-ins', async ({ page, example }) => {
  await open(page, example, 'loop=manual&level=one-unit');
  let info = await stepHook<Info>(page, 2);
  expect(info.models).toEqual({ count: 1, drawn: 1, far: 0 });
  const one = info.materialTextures;
  await load(page, 'units');
  info = await stepHook<Info>(page, 2);
  expect(info.models.count).toBe(200);
  expect(info.models.drawn).toBe(200);
  // One texture set for the unit type, whatever the colours and however many draw. (Each skinned copy also has a bone
  // texture of its own on the graphics card, which is animation data, not art.)
  expect(info.materialTextures).toBe(one);
  const later = await play(page, 30);
  expect(later.materialTextures).toBe(one);
  // The far rows are past the stand-in distance and draw as instances of one batch.
  expect(info.models.far).toBeGreaterThan(20);
  expect(info.models.far).toBeLessThan(200);
  expect(info.stats.standIns).toBe(1);
  expect(info.stats.instances).toBeGreaterThanOrEqual(info.models.far);
  // Each level of detail's material in each row, and the stand-in's for every row at once.
  expect(info.stats.palettes).toBeLessThanOrEqual(7);
  expect(overDrawing(info)).toEqual([]);
});

test('a team row recolours the warden without a texture', async ({ page, example }) => {
  await open(page, example, 'loop=manual&level=one-unit');
  await stepHook(page, 2);
  const before = await page.evaluate(() => {
    const canvas = document.querySelector('canvas')!;
    const c = document.createElement('canvas');
    c.width = canvas.width; c.height = canvas.height;
    const g = c.getContext('2d')!;
    g.drawImage(canvas, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height).data;
    let blue = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i + 2]! > d[i]! + 50 && d[i + 2]! > d[i + 1]! + 30) blue++;
    return blue;
  });
  // The warden's own colours have no strong blue: the blue row's colours do.
  expect(before).toBeGreaterThan(200);
});

test('particles are one draw call a field and go with their level; lamps get sprites and rationed shadows',
  async ({ page, example }) => {
    await open(page, example);
    const base = await stepHook<Info>(page, 1);
    const callsBefore = base.stats.calls;
    let info = await load(page, 'particles');
    info = await play(page, 30);
    expect(info.effects.fields).toBe(1);
    expect(info.effects.particles).toBeGreaterThan(5000);
    // The fountains' bases are one batch; the particles one more call.
    expect(info.stats.calls).toBeLessThan(callsBefore + 4);

    info = await load(page, 'lamps');
    info = await stepHook<Info>(page, 4);
    expect(info.effects.fields).toBe(0);
    expect(info.effects.sprites).toBe(8);
    expect(info.stats.localShadows).toBe(2);
    await quality(page, 'lamps-8');
    info = await stepHook<Info>(page, 1);
    expect(info.stats.localShadows).toBe(8);
    await quality(page, 'lamps-4-every-2');
    info = await stepHook<Info>(page, 1);
    expect(info.stats.localShadows).toBe(4);
    await quality(page, 'medium');

    // Nothing grows from one round of levels to the next: particle fields, sprites, batches, palette copies and
    // stand-ins go with their level. (The first round makes a few things three.js and the engine keep on purpose: the
    // sprites' shared quad and the pool of lamp shadow maps.)
    const round = async (): Promise<Info> => {
      for (const id of ['particles', 'lamps', 'units']) {
        await load(page, id);
        await play(page, 4);
      }
      await load(page, 'props');
      return play(page, 2);
    };
    const first = await round();
    const second = await round();
    expect(second.effects).toMatchObject({ fields: 0, sprites: 0 });
    expect(second.stats.geometries).toBe(first.stats.geometries);
    expect(second.stats.textures).toBe(first.stats.textures);
    expect(second.stats).toMatchObject({ batches: base.stats.batches, palettes: 0, standIns: 0 });
  });

test('the benchmark runs every scene at every quality and prints its results', async ({ page, example }) => {
  await page.goto(`${example.url}?auto=1&frames=4&warmup=2`);
  await waitForHook(page, 120_000);
  await page.waitForFunction(() => {
    const info = (globalThis as unknown as { __engineTest: { info: { bench?: { done: boolean } } } }).__engineTest.info;
    return info.bench?.done === true;
  }, undefined, { timeout: 200_000 });
  const text = await page.locator('#results').textContent();
  for (const scene of ['props', 'props-unbatched', 'units', 'particles', 'lamps', 'field']) expect(text).toContain(scene);
  expect(text).toContain('lamps-4-every-2');
  expect(text).toMatch(/graphics: \S/);
});
