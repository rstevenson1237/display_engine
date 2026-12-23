// E19 acceptance (docs/design/E19-generated-sound.md section 4), in the arena: its effects and music are generated, with no
// audio file; every variant and the tune are made before play; the first wave raises the music's intensity, and the fight
// layers come in while the tune keeps its place. The game runs in manual mode; sound runs on the browser's audio clock.

import { type Page } from '@playwright/test';
import { expect, stepHook, test, waitForHook } from './fixtures.ts';

test.use({ exampleName: 'arena' });

interface Info {
  arena: { wave: number; phase: string };
  audio: {
    state: string; voices: number; sources: number; buffers: number; rendered: number; cached: number; failed: number;
    late: string[]; recent: string[]; track: string | null; intensity: string | null;
    tune: { at: number; layers: Record<string, number> } | null;
  };
}

interface Hook {
  play(cue: string): boolean;
  music(track: string | null, fade: number): void;
  meter(): number;
  warnings: string[];
}

const step = (page: Page, ticks = 0): Promise<Info> => stepHook<Info>(page, ticks);

/** Opens the pit with sound running, once its rules have started the music, and lists every audio file the page asks for. */
async function open(page: Page, url: string): Promise<{ info: Info; files: string[] }> {
  const files: string[] = [];
  page.on('request', (r) => { if (r.resourceType() === 'media' || /\.(ogg|mp3|wav|m4a|flac|opus)\b/i.test(r.url())) files.push(r.url()); });
  await page.setViewportSize({ width: 640, height: 400 });
  await page.goto(`${url}?loop=manual`);
  await waitForHook(page);
  // Browsers hold sound until a gesture. T does nothing in the arena; P would pause it.
  await page.keyboard.press('KeyT');
  await expect.poll(async () => (await step(page)).audio.state).toBe('running');
  return { info: await step(page, 3), files };
}

/** The music bus's mean level over `ms`. */
const loudness = (page: Page, ms: number): Promise<number> => page.evaluate(async (d) => {
  const hook = (globalThis as unknown as { __engineTest: Hook }).__engineTest;
  let sum = 0;
  let n = 0;
  for (const end = performance.now() + d; performance.now() < end; n++) {
    sum += hook.meter();
    await new Promise((next) => setTimeout(next, 10));
  }
  return sum / n;
}, ms);

test('a wave raises the music\'s intensity, and the tune keeps its place (intensity)', async ({ page, example }) => {
  const opened = await open(page, example.url);
  let info = opened.info;
  expect(info.audio).toMatchObject({ track: 'pit-battle', intensity: 'calm', sources: 1, late: [], failed: 0 });
  expect(info.audio.tune!.layers).toEqual({ pad: 1, bass: 1, lead: 0, drums: 0, shaker: 0 });
  // Past the track's fade in.
  await page.waitForTimeout(2200);
  const calm = await loudness(page, 1500);
  expect(calm).toBeGreaterThan(0.005);

  // The wave starts: read the tune's place and the page's clock together, before and after.
  const place = (): Promise<{ at: number; clock: number }> => page.evaluate(() => {
    const hook = (globalThis as unknown as { __engineTest: { step(t: number): void; info: Info } }).__engineTest;
    hook.step(0);
    return { at: hook.info.audio.tune!.at, clock: performance.now() / 1000 };
  });
  const before = await place();
  for (let i = 0; i < 300 && info.audio.intensity !== 'fight'; i++) info = await step(page, 2);
  expect(info.arena).toEqual({ wave: 1, phase: 'fight' });
  expect(info.audio.recent).toContain('horn');
  await expect.poll(async () => (await step(page)).audio.tune!.layers).toEqual({ pad: 1, bass: 1, lead: 1, drums: 1, shaker: 1 });
  const fight = await loudness(page, 1500);
  const after = await place();
  console.log(`the music's level is ${calm.toFixed(4)} when calm and ${fight.toFixed(4)} in the fight`);
  expect(fight).toBeGreaterThan(calm * 1.1);

  // The tune went on by as long as the clock did, round its loop: 32 beats at 132 a minute.
  const loop = (32 * 60) / 132;
  const moved = (((after.at - before.at) % loop) + loop) % loop;
  const passed = (after.clock - before.clock) % loop;
  const apart = Math.abs(moved - passed);
  expect(Math.min(apart, loop - apart)).toBeLessThan(0.15);

  info = await step(page);
  expect(info.audio).toMatchObject({ track: 'pit-battle', late: [], failed: 0 });
  expect(opened.files).toEqual([]);
  expect(await page.evaluate(() => (globalThis as unknown as { __engineTest: Hook }).__engineTest.warnings)).toEqual([]);
});

test('every variant is made before play and read from the cache later, and all is released (prepared)', async ({ page, example }) => {
  let { info } = await open(page, example.url);
  // 6 whooshes, 6 heavy, 4 huge, 6 hits, 6 punches, the horn, 6 bells, the victory bells and the tune, at least.
  expect(info.audio.rendered).toBeGreaterThanOrEqual(37);
  const buffers = info.audio.buffers;
  for (let i = 0; i < 12; i++) {
    expect(await page.evaluate(() => (globalThis as unknown as { __engineTest: Hook }).__engineTest.play('hit'))).toBe(true);
  }
  info = await step(page);
  expect(info.audio).toMatchObject({ late: [], buffers });
  await page.evaluate(() => (globalThis as unknown as { __engineTest: Hook }).__engineTest.music(null, 0.1));
  await expect.poll(async () => {
    const a = (await step(page)).audio;
    return [a.sources, a.voices, a.tune];
  }, { timeout: 8000 }).toEqual([0, 0, null]);

  // Storing is not waited for, so give it a moment before the next visit.
  await page.waitForTimeout(1000);
  info = (await open(page, example.url)).info;
  expect(info.audio).toMatchObject({ rendered: 0, late: [], failed: 0 });
  expect(info.audio.cached).toBeGreaterThanOrEqual(37);
});
