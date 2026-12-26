// E9 acceptance (docs/design/E9-audio.md section 6): in the sandbox's physics room, a game event (the player stepping on
// the pad) produces output on its bus, the volume setting changes it, its caption shows, and with no audio device the
// module does nothing and nothing fails. Manual mode for the game; sound itself runs on the browser's audio clock.

import { type Page } from '@playwright/test';
import { expect, test, waitForHook } from './fixtures.ts';

test.use({ exampleName: 'sandbox' });

interface Info {
  level: string;
  room: { triggers: number } | null;
  ui: { state: string; screens: string[]; focused: string | null; language: string };
  audio: {
    enabled: boolean; state: string; voices: number; played: number; recent: string[]; track: string | null;
    captions: string[];
  };
}

type Hook = {
  step(t: number): void; info: unknown; error?: string; meter(bus: string): number; play(cue: string): boolean;
  setting(id: string, value: number | string): void;
};

async function open(page: Page, url: string): Promise<string[]> {
  const errors: string[] = [];
  // Keeps the page's audio context where `audioTime` can read its clock.
  await page.addInitScript(() => {
    const Base = globalThis.AudioContext as typeof AudioContext | undefined;
    if (Base === undefined) return;
    globalThis.AudioContext = class extends Base {
      constructor(options?: AudioContextOptions) {
        super(options);
        (globalThis as unknown as { __audioContext: AudioContext }).__audioContext = this;
      }
    };
  });
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 960, height: 600 });
  await page.goto(`${url}?loop=manual&ui=1`);
  await waitForHook(page);
  return errors;
}

const step = (page: Page, ticks = 0): Promise<Info> => page.evaluate((t) => {
  const hook = (globalThis as unknown as { __engineTest: Hook }).__engineTest;
  hook.step(t);
  return hook.info;
}, ticks) as Promise<Info>;

const setting = (page: Page, id: string, value: number | string): Promise<void> => page.evaluate(([i, v]) => {
  (globalThis as unknown as { __engineTest: Hook }).__engineTest.setting(i as string, v!);
}, [id, value] as const);

/** The loudest a bus's meter reads over `ms` of real time, sampled every 10 ms. */
const peak = (page: Page, bus: string, ms: number): Promise<number> => page.evaluate(async ([b, d]) => {
  const hook = (globalThis as unknown as { __engineTest: Hook }).__engineTest;
  let max = 0;
  const end = performance.now() + (d as number);
  while (performance.now() < end) {
    max = Math.max(max, hook.meter(b as string));
    await new Promise((r) => setTimeout(r, 10));
  }
  return max;
}, [bus, ms] as const);

/**
 * Waits until the audio clock has moved on by `seconds`. Volume ramps and sounds run on that clock, which falls behind real
 * time on a loaded machine, so a wait in real time can end before a ramp has.
 */
const audioTime = (page: Page, seconds: number): Promise<void> => page.evaluate(async (s) => {
  const ctx = (globalThis as unknown as { __audioContext: AudioContext }).__audioContext;
  const until = ctx.currentTime + s;
  while (ctx.currentTime < until) await new Promise((r) => setTimeout(r, 5));
}, seconds);

async function tap(page: Page, code: string, times = 1): Promise<Info> {
  let info: Info | undefined;
  for (let i = 0; i < times; i++) {
    await page.keyboard.down(code);
    await step(page);
    await page.keyboard.up(code);
    info = await step(page);
  }
  return info!;
}

/** From the main menu, with the keyboard: Levels, then Room. Returns once the room is in play. */
async function enterRoom(page: Page): Promise<Info> {
  await tap(page, 'ArrowDown');
  let info = await tap(page, 'Enter');
  expect(info.ui.screens).toEqual(['main', 'levels']);
  info = await tap(page, 'ArrowDown', 2);
  expect(info.ui.focused).toBe('Physics room');
  await tap(page, 'Enter');
  await expect.poll(async () => (await step(page)).ui.state, { timeout: 20_000 }).toBe('play');
  info = await step(page, 2);
  expect(info.level).toBe('room');
  return info;
}

/** Walks forward until the pad's trigger fires the chime, then stops. */
async function walkOntoPad(page: Page): Promise<Info> {
  await page.keyboard.down('KeyW');
  let info = await step(page, 1);
  for (let i = 0; i < 60 && !info.audio.recent.includes('chime'); i++) info = await step(page, 1);
  await page.keyboard.up('KeyW');
  info = await step(page, 1);
  expect(info.room!.triggers).toBe(1);
  expect(info.audio.recent).toContain('chime');
  return info;
}

test('stepping on the pad sounds on the effects bus with its caption, and the room plays its music (game event)',
  async ({ page, example }) => {
    const errors = await open(page, example.url);
    const before = await enterRoom(page);
    expect(before.audio.enabled).toBe(true);
    // The menus played interface sounds as they moved.
    expect(before.audio.recent).toEqual(expect.arrayContaining(['ui-move', 'ui-accept']));
    expect(before.audio.track).toBe('room-hum');

    const info = await walkOntoPad(page);
    expect(info.audio.state).toBe('running');
    expect(info.audio.captions).toContain('[A chime rings]');
    await expect(page.locator('.de-caption', { hasText: '[A chime rings]' })).toBeVisible();
    expect(await peak(page, 'effects', 300)).toBeGreaterThan(0.01);
    // The hum fades in over 1.5 s on the music bus.
    await page.waitForTimeout(1200);
    expect(await peak(page, 'music', 400)).toBeGreaterThan(0.005);
    // Captions go when their time is up: 2.5 s at 30 ticks a second.
    const later = await step(page, 80);
    expect(later.audio.captions).not.toContain('[A chime rings]');
    expect(errors).toEqual([]);
  });

test('the effects volume setting changes the output on its bus (volume)', async ({ page, example }) => {
  await open(page, example.url);
  await setting(page, 'volume-music', 0);
  await enterRoom(page);
  await setting(page, 'volume-effects', 0);
  // Let the bus ramp to silence before the landing thud and the chime play, or they start while it is still loud.
  await audioTime(page, 0.1);
  const info = await walkOntoPad(page);
  expect(info.audio.played).toBeGreaterThan(0);
  expect(await peak(page, 'effects', 300)).toBeLessThan(0.0005);

  const loudness = async (volume: number): Promise<number> => {
    await setting(page, 'volume-effects', volume);
    await audioTime(page, 0.1);
    await page.evaluate(() => (globalThis as unknown as { __engineTest: Hook }).__engineTest.play('chime'));
    const level = await peak(page, 'effects', 250);
    await page.waitForTimeout(600);
    return level;
  };
  const full = await loudness(1);
  const half = await loudness(0.5);
  expect(full).toBeGreaterThan(0.01);
  expect(half / full).toBeGreaterThan(0.3);
  expect(half / full).toBeLessThan(0.7);
});

test('a page logs no sound warning before the first key or click (quiet start)', async ({ page, example }) => {
  const logged: string[] = [];
  page.on('console', (m) => { if (m.text().includes('AudioContext')) logged.push(m.text()); });
  await page.addInitScript(() => {
    const Base = globalThis.AudioContext;
    globalThis.AudioContext = class extends Base {
      constructor(options?: AudioContextOptions) {
        super(options);
        setTimeout(() => console.log(`AudioContext is ${this.state}`), 1000);
      }
    };
  });
  // Nothing here may run code in the page before then: Playwright's `evaluate` counts as a person's click.
  const made = page.waitForEvent('console', (m) => m.text().startsWith('AudioContext is'));
  await page.goto(`${example.url}?loop=manual&ui=1`);
  await made;
  expect(logged).toEqual(['AudioContext is suspended']);
});

test('muting just as the last sound ends still mutes the next one (mute)', async ({ page, example }) => {
  await open(page, example.url);
  await setting(page, 'volume-music', 0);
  await enterRoom(page);
  await audioTime(page, 1);
  // The landing thud lasts 0.16 s. Muting it at moments around its end, the next chime must stay silent every time.
  const heard = await page.evaluate(async () => {
    const hook = (globalThis as unknown as { __engineTest: Hook }).__engineTest;
    const ctx = (globalThis as unknown as { __audioContext: AudioContext }).__audioContext;
    const until = async (time: number) => { while (ctx.currentTime < time) await new Promise((r) => setTimeout(r, 1)); };
    const peaks: number[] = [];
    for (let i = 0; i < 16; i++) {
      hook.setting('volume-effects', 1);
      await until(ctx.currentTime + 0.05);
      const start = ctx.currentTime;
      hook.play('land');
      await until(start + 0.136 + (i % 8) * 0.004);
      hook.setting('volume-effects', 0);
      await until(start + 0.4);
      hook.play('chime');
      let peak = 0;
      const end = ctx.currentTime + 0.15;
      while (ctx.currentTime < end) {
        peak = Math.max(peak, hook.meter('effects'));
        await new Promise((r) => setTimeout(r, 5));
      }
      peaks.push(peak);
      await until(ctx.currentTime + 0.7);
    }
    return peaks;
  });
  expect(heard.filter((peak) => peak > 0.0005)).toEqual([]);
});

test('captions follow the language, and stay hidden with captions turned off (captions)', async ({ page, example }) => {
  await open(page, example.url);
  await setting(page, 'language', 'fr');
  await setting(page, 'captions', 0);
  await page.evaluate(() => (globalThis as unknown as { __engineTest: Hook }).__engineTest.play('chime'));
  let info = await step(page);
  expect(info.audio.captions).toEqual([]);
  await setting(page, 'captions', 1);
  await page.evaluate(() => (globalThis as unknown as { __engineTest: Hook }).__engineTest.play('chime'));
  info = await step(page);
  expect(info.audio.captions).toEqual(['[Un carillon sonne]']);
});

test('with no audio device the module does nothing and nothing fails (no device)', async ({ page, example }) => {
  await page.addInitScript(() => {
    delete (globalThis as { AudioContext?: unknown }).AudioContext;
    delete (globalThis as { webkitAudioContext?: unknown }).webkitAudioContext;
  });
  const errors = await open(page, example.url);
  const before = await enterRoom(page);
  expect(before.audio).toMatchObject({ enabled: false, state: 'none', voices: 0, played: 0 });
  const info = await walkOntoPad(page);
  expect(info.audio.played).toBe(0);
  expect(info.audio.captions).toContain('[A chime rings]');
  expect(await peak(page, 'effects', 50)).toBe(0);
  expect(await page.evaluate(() => (globalThis as unknown as { __engineTest: Hook }).__engineTest.error)).toBeUndefined();
  expect(errors).toEqual([]);
});
