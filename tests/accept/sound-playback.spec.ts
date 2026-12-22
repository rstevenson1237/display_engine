// E18 acceptance (docs/design/E18-sound-playback.md section 4), in the sandbox's sounds level: its sounds are rendered
// before play, a moving source changes its left and right levels, a looping source stops with its entity, the same cue
// rings longer in a place with echo, and leaving the level returns every count. The game runs in manual mode; sound
// itself runs on the browser's audio clock. The kits' games hold the first check in their own play-throughs.

import { type Page } from '@playwright/test';
import { expect, stepHook, test, waitForHook } from './fixtures.ts';

test.use({ exampleName: 'sandbox' });

interface Info {
  level: string;
  player: [number, number, number];
  audio: {
    enabled: boolean; state: string; voices: number; loops: number; sources: number; echo: string | null; echoes: number;
    buffers: number; rendered: number; cached: number; failed: number; late: string[]; recent: string[]; captions: string[];
  };
}

interface Hook {
  meter(bus: string): number;
  sides(bus: string): [number, number];
  play(cue: string): boolean;
  loadLevel(id: string): Promise<void>;
  info: unknown;
}

const step = (page: Page, ticks = 0): Promise<Info> => stepHook<Info>(page, ticks);

async function open(page: Page, url: string, query = ''): Promise<Info> {
  await page.setViewportSize({ width: 640, height: 400 });
  await page.goto(`${url}?loop=manual&level=sounds${query}`);
  await waitForHook(page);
  // Browsers hold sound until a gesture.
  await page.keyboard.press('KeyP');
  await expect.poll(async () => (await step(page)).audio.state).toBe('running');
  return step(page, 1);
}

const load = async (page: Page, id: string): Promise<Info> => {
  await page.evaluate((l) => (globalThis as unknown as { __engineTest: Hook }).__engineTest.loadLevel(l), id);
  return step(page, 1);
};

/** The mean left and right levels of the effects bus over `ms`, once what played before has left the meters. */
const sides = (page: Page, ms = 200): Promise<[number, number]> => page.evaluate(async (d) => {
  const hook = (globalThis as unknown as { __engineTest: Hook }).__engineTest;
  hook.sides('effects');
  await new Promise((r) => setTimeout(r, 150));
  const sum: [number, number] = [0, 0];
  let n = 0;
  for (const end = performance.now() + d; performance.now() < end; n++) {
    const [l, r] = hook.sides('effects');
    sum[0] += l;
    sum[1] += r;
    await new Promise((next) => setTimeout(next, 10));
  }
  return [sum[0] / n, sum[1] / n];
}, ms);

/** Plays the chime and returns how many milliseconds the effects bus stays above `floor`. */
const ringing = (page: Page, floor: number): Promise<number> => page.evaluate(async (f) => {
  const hook = (globalThis as unknown as { __engineTest: Hook }).__engineTest;
  const start = performance.now();
  hook.play('chime');
  let last = 0;
  while (performance.now() - start < 3500) {
    if (hook.meter('effects') > f) last = performance.now() - start;
    await new Promise((r) => setTimeout(r, 10));
  }
  return last;
}, floor);

/** Walks forward until `done`. */
async function walk(page: Page, done: (info: Info) => boolean): Promise<Info> {
  await page.keyboard.down('KeyW');
  let info = await step(page, 1);
  for (let i = 0; i < 200 && !done(info); i++) info = await step(page, 2);
  await page.keyboard.up('KeyW');
  info = await step(page, 1);
  expect(done(info)).toBe(true);
  return info;
}

test('a level\'s sounds are rendered in workers before it starts, and read from the cache on the next visit (prepared)',
  async ({ page, example }) => {
    let info = await open(page, example.url);
    expect(info.audio).toMatchObject({ enabled: true, late: [], failed: 0 });
    // The buzz, the chime, the drip, the hero's landing and the cave.
    expect(info.audio.rendered).toBeGreaterThanOrEqual(5);
    info = await walk(page, (i) => i.player[2] < -4);
    expect(info.audio.recent).toEqual(expect.arrayContaining(['chime', 'drip', 'land']));
    expect(info.audio.echo).toBe('cave');
    expect(info.audio.late).toEqual([]);

    // Storing is not waited for, so give it a moment before the next visit.
    await page.waitForTimeout(500);
    info = await open(page, example.url);
    expect(info.audio).toMatchObject({ rendered: 0, late: [], failed: 0 });
    expect(info.audio.cached).toBeGreaterThanOrEqual(5);
  });

test('a moving source is louder on the side it is on (follows)', async ({ page, example }) => {
  let info = await open(page, example.url);
  expect(info.audio.loops).toBe(1);
  // The ball starts on the left and crosses to the right in four seconds.
  const [leftFirst, rightFirst] = await sides(page);
  expect(leftFirst).toBeGreaterThan(0.005);
  expect(leftFirst / rightFirst).toBeGreaterThan(1.5);
  info = await step(page, 130);
  expect(info.audio.loops).toBe(1);
  const [leftThen, rightThen] = await sides(page);
  expect(rightThen).toBeGreaterThan(0.005);
  expect(rightThen / leftThen).toBeGreaterThan(1.5);
});

test('loops are silent while the game is paused, and caption themselves once (pause)', async ({ page, example }) => {
  const tap = async (code: string, times = 1): Promise<Info> => {
    let info: Info | undefined;
    for (let i = 0; i < times; i++) {
      await page.keyboard.down(code);
      await step(page);
      await page.keyboard.up(code);
      info = await step(page);
    }
    return info!;
  };
  // With the menus on, the main menu holds the game.
  let info = await open(page, example.url, '&ui=1');
  expect(info.audio.loops).toBe(0);
  await tap('ArrowDown');
  await tap('Enter');
  await tap('ArrowDown', 6);
  await tap('Enter');
  await expect.poll(async () => (await step(page, 1)).audio.loops).toBe(1);
  info = await step(page);
  expect(info.level).toBe('sounds');
  expect(info.audio.captions).toContain('[Something buzzes]');
  await step(page, 80);
  expect((await tap('Escape')).audio.loops).toBe(0);
  await page.waitForTimeout(300);
  expect((await sides(page))[0]).toBeLessThan(0.001);
  info = await tap('Escape');
  expect(info.audio.loops).toBe(1);
  expect(info.audio.captions).toEqual([]);
  expect(info.audio.late).toEqual([]);
});

test('a looping source stops and is released with its entity (loops)', async ({ page, example }) => {
  let info = await open(page, example.url);
  // The hero's landing is over; only the ball sounds.
  await expect.poll(async () => (await step(page)).audio.sources).toBe(1);
  // The near pad's rule despawns the ball.
  info = await walk(page, (i) => i.audio.recent.includes('chime'));
  info = await step(page, 1);
  expect(info.audio.loops).toBe(0);
  await expect.poll(async () => (await step(page)).audio.sources, { timeout: 5000 }).toBe(0);
  const [left, right] = await sides(page);
  expect(left + right).toBeLessThan(0.001);
});

test('the same cue rings longer in a place with echo (echo)', async ({ page, example }) => {
  let info = await open(page, example.url);
  info = await walk(page, (i) => i.audio.recent.includes('chime'));
  expect(info.audio.echo).toBeNull();
  await expect.poll(async () => (await step(page)).audio.sources).toBe(0);
  const dry = await ringing(page, 0.001);
  expect(dry).toBeGreaterThan(300);
  info = await walk(page, (i) => i.audio.echo === 'cave');
  await page.waitForTimeout(700);
  const wet = await ringing(page, 0.001);
  console.log(`the chime rings for ${Math.round(dry)} ms in the open and ${Math.round(wet)} ms in the cave`);
  expect(wet).toBeGreaterThan(dry * 1.5);
});

test('visiting the level again and leaving it returns every count (leaks)', async ({ page, example }) => {
  await open(page, example.url);
  const settle = async (id: string): Promise<Info['audio']> => {
    await load(page, id);
    // Past the longest one-shot sound and the echo's fade.
    await page.waitForTimeout(1200);
    return (await step(page)).audio;
  };
  const counts = (a: Info['audio']) => ({
    voices: a.voices, loops: a.loops, sources: a.sources, echo: a.echo, echoes: a.echoes, buffers: a.buffers,
  });
  const before = counts(await settle('sandbox'));
  expect(before).toMatchObject({ voices: 0, loops: 0, sources: 0, echo: null, echoes: 0 });
  const inside = counts(await settle('sounds'));
  expect(inside.buffers).toBeGreaterThan(before.buffers);
  expect(inside).toMatchObject({ loops: 1, sources: 1 });
  expect(counts(await settle('sandbox'))).toEqual(before);
  expect(counts(await settle('sounds'))).toEqual(inside);
});
