// E13 acceptance for the arena (docs/design/E13-third-person-kit.md section 5). The kit's scripted player survives the
// waves in the page with the camera clear of walls on every frame, and the page's recording replays to the same state
// in a fresh sim in the page and in Node. With keys and the mouse, a player locks on, the camera turns to the target,
// and a swing lands. Orbiting the camera a full turn with the fighter against a wall and against a pillar never puts
// the camera inside a solid or behind one.

import { type Page } from '@playwright/test';
import { type CommandRecord } from 'display-engine/core';
import { replayHash } from '../../examples/arena/src/headless.ts';
import { expect, mouseLook, stepHook, test, waitForHook } from './fixtures.ts';

test.use({ exampleName: 'arena' });

type V3 = [number, number, number];
interface Label { entity: number; text: string; visible: boolean; x: number; y: number; bar: number | null }
interface Watch { frames: number; blocked: number; inside: number; nearest: number | null; arm: number; distance: number }
interface Info {
  audio: { played: number; late: string[] };
  level: string;
  tick: number;
  paused: boolean;
  player: { entity: number; at: V3; hp: number; facing: number; target: number; swing: number } | null;
  camera: { yaw: number; pitch: number; active: string | null; at: V3; locked: V3 | null };
  watch: Watch;
  enemies: { entity: number; state: string; hp: number; dead: boolean; at: V3 }[];
  arena: { wave: number; phase: string };
  cleared: number[];
  swings: number;
  landed: number;
  hurt: number;
  won: boolean;
  died: boolean;
  bot: { state: string; locks: number; attacks: number; dodges: number } | null;
  labels: Label[];
  marker: { x: number; y: number } | null;
  hud: Record<string, string | number>;
  hudText: string;
  ui: { state: string; screens: string[]; captions: string[] };
  stats: { assets: number };
}

async function open(page: Page, url: string, query: string): Promise<Info> {
  await page.setViewportSize({ width: 960, height: 600 });
  await page.goto(`${url}?loop=manual${query}`);
  await waitForHook(page);
  return step(page, 0);
}

const step = (page: Page, ticks: number): Promise<Info> => stepHook<Info>(page, ticks);
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
const flat = (a: V3, b: V3): number => Math.hypot(a[0] - b[0], a[2] - b[2]);

/**
 * Steps `ticks` at a time, one frame each, until `done` holds or `limit` ticks pass, calling `each` with every
 * frame's info. Runs in batches inside the page, so a long play-through takes few round trips.
 */
async function stepUntil(page: Page, ticks: number, limit: number, done: string, each?: (info: Info) => void):
Promise<Info> {
  let info = await step(page, 0);
  const start = info.tick;
  while (info.tick - start < limit) {
    const batch = await page.evaluate(([t, field]) => {
      const hook = (globalThis as unknown as { __engineTest: { step(t: number): void; info: Record<string, unknown> } })
        .__engineTest;
      const out: unknown[] = [];
      for (let i = 0; i < 40; i++) {
        hook.step(t as number);
        out.push(hook.info);
        if (hook.info[field as string] === true) break;
      }
      return out;
    }, [ticks, done] as const) as Info[];
    for (const b of batch) each?.(b);
    info = batch.at(-1)!;
    if ((info as unknown as Record<string, unknown>)[done] === true) break;
  }
  return info;
}

/** Turns the camera a full circle in small steps, drawing a frame after each. */
async function orbit(page: Page): Promise<Info> {
  // 0.15 degrees a pixel: 2400 pixels make a full turn.
  for (let i = 0; i < 48; i++) {
    await mouseLook(page, 50, i % 12 < 6 ? 6 : -6);
    await step(page, 1);
  }
  return step(page, 0);
}

/** Holds a key for `ticks`, a frame a tick. */
async function hold(page: Page, key: string, ticks: number): Promise<Info> {
  await page.keyboard.down(key);
  let info = await step(page, 0);
  for (let i = 0; i < ticks; i += 2) info = await step(page, 2);
  await page.keyboard.up(key);
  return step(page, 1);
}

test('the arena at the start (picture)', async ({ page, example }) => {
  let info = await open(page, example.url, '');
  info = await step(page, 2);
  expect(info.level).toBe('pit');
  expect(info.camera.active).toBe('follow');
  expect(info.ui.state).toBe('play');
  expect(info.hudText).toContain('Wave 1 of 3');
  await expect(page.locator('#view')).toHaveScreenshot('arena-start.png');
});

test('the scripted player survives every wave with the camera clear of walls; the recording replays',
  async ({ page, example }) => {
    test.setTimeout(300_000);
    let info = await open(page, example.url, '&bot=1&menus=1');
    // The main menu first; Enter plays.
    expect(info.ui.state).toBe('menu');
    expect(info.ui.screens).toEqual(['main']);
    await page.keyboard.press('Enter');
    info = await step(page, 0);
    expect(info.ui.state).toBe('play');

    let marked = 0;
    let lockedFrames = 0;
    let targetText = false;
    let labelBelowFull = false;
    let hudHurt = false;
    info = await stepUntil(page, 2, 6000, 'won', (i) => {
      if (i.marker !== null) marked++;
      if (i.camera.locked !== null) lockedFrames++;
      if (i.hud['target'] === 'Grunt' || i.hud['target'] === 'Brute') targetText = true;
      if (i.labels.some((l) => l.visible && l.bar !== null && l.bar < 1)) labelBelowFull = true;
      if (typeof i.hud['health'] === 'number' && i.hud['health'] < 1) hudHurt = true;
    });

    expect(info.won).toBe(true);
    expect(info.died).toBe(false);
    expect(info.cleared).toEqual([1, 2, 3]);
    expect(info.enemies.filter((e) => !e.dead)).toEqual([]);
    expect(info.player!.hp).toBeGreaterThan(0);
    // Movement, swings and lock all played a part.
    expect(info.bot!.locks).toBeGreaterThanOrEqual(3);
    expect(info.bot!.dodges).toBeGreaterThan(0);
    expect(info.landed).toBeGreaterThanOrEqual(20);
    // Every sound was rendered before the level started, not on the page during play (E18).
    expect(info.audio.late).toEqual([]);
    // The camera stood in free space, with a clear line to the fighter, on every frame drawn.
    expect(info.watch.frames).toBeGreaterThan(500);
    expect(info.watch).toMatchObject({ blocked: 0, inside: 0 });
    // The lock turned the camera and showed its marker and name; labels and the HUD followed the fight.
    expect(lockedFrames).toBeGreaterThan(200);
    expect(marked).toBeGreaterThan(200);
    expect(targetText).toBe(true);
    expect(labelBelowFull).toBe(true);
    expect(info.hurt === 0 || hudHurt).toBe(true);
    // The end screen opened over the main menu.
    expect(info.ui.screens).toEqual(['main', 'won']);
    await expect(page.locator('.de-layer-menu')).toContainText('You won');

    // The page's recording replays to the same state: in a fresh sim in the page, and in Node.
    const recorded = await page.evaluate(() => (globalThis as unknown as {
      __engineTest: { recording(): { tick: number; hash: string; records: unknown } };
    }).__engineTest.recording());
    const inPage = await page.evaluate(() => (globalThis as unknown as {
      __engineTest: { replay(): Promise<string> };
    }).__engineTest.replay());
    expect(inPage).toBe(recorded.hash);
    expect(await replayHash(recorded.records as CommandRecord[], recorded.tick)).toBe(recorded.hash);

    // Fight again: the level loads afresh and the first wave is on its way.
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await step(page, 0)).ui.state, { timeout: 20_000 }).toBe('play');
    info = await step(page, 1);
    expect(info.arena).toEqual({ wave: 0, phase: 'rest' });
    expect(info.player!.hp).toBe(100);
    expect(info.bot!.state).toBe('waiting');
  });

test('keys lock on, the camera turns to the target, and a swing lands', async ({ page, example }) => {
  let info = await open(page, example.url, '');
  info = await step(page, 5);
  const startYaw = info.camera.yaw;
  // Q with nothing in the pit locks nothing.
  await page.keyboard.press('KeyQ');
  info = await step(page, 2);
  expect(info.player!.target).toBe(0);
  // The first grunts come through the north gate.
  for (let i = 0; i < 100 && info.enemies.length === 0; i++) info = await step(page, 4);
  expect(info.enemies.length).toBeGreaterThan(0);
  // Turn away first, so the lock has something to turn back.
  await mouseLook(page, 600, 0);
  info = await step(page, 1);
  expect(Math.abs(wrap(info.camera.yaw - startYaw))).toBeGreaterThan(1);
  await page.keyboard.press('KeyQ');
  info = await step(page, 2);
  expect(info.player!.target).not.toBe(0);
  for (let i = 0; i < 20; i++) info = await step(page, 2);
  expect(info.camera.locked).not.toBeNull();
  const target = info.enemies.find((e) => e.entity === info.player!.target)!;
  // The camera looks from behind the fighter toward the target: yaw = heading to the target + pi.
  const heading = Math.atan2(target.at[0] - info.player!.at[0], target.at[2] - info.player!.at[2]);
  expect(Math.abs(wrap(info.camera.yaw - (heading + Math.PI)))).toBeLessThan(0.2);
  expect(info.marker).not.toBeNull();
  // Sideways mouse movement does not turn a locked camera.
  const before = info.camera.yaw;
  await mouseLook(page, 300, 0);
  info = await step(page, 1);
  expect(Math.abs(wrap(info.camera.yaw - before))).toBeLessThan(0.1);

  // Walk at it (W is toward the camera's view, which is the target), then strike when in reach.
  for (let i = 0; i < 120; i++) {
    const t = info.enemies.find((e) => e.entity === info.player!.target);
    if (t === undefined || flat(t.at, info.player!.at) < 1.9) break;
    await page.keyboard.down('KeyW');
    info = await step(page, 2);
  }
  await page.keyboard.up('KeyW');
  await page.keyboard.press('KeyJ');
  info = await step(page, 30);
  expect(info.swings).toBe(1);
  expect(info.landed).toBe(1);
  expect(info.enemies.find((e) => e.entity === info.player!.target)?.hp ?? 0).toBeLessThan(75);
  expect(info.watch).toMatchObject({ blocked: 0, inside: 0 });
});

test('orbiting the camera with the fighter against a wall and a pillar never puts it in or behind a solid',
  async ({ page, example }) => {
    test.setTimeout(120_000);
    let info = await open(page, example.url, '');
    info = await step(page, 5);
    // The camera starts south of the fighter, looking north (yaw 0). S walks south, to the wall behind the camera.
    expect(wrap(info.camera.yaw)).toBeCloseTo(0, 1);
    info = await hold(page, 'KeyS', 160);
    expect(info.player!.at[2]).toBeGreaterThan(11.5);
    // The wall shortened the arm.
    expect(info.watch.arm).toBeLessThan(info.watch.distance);
    info = await orbit(page);
    expect(info.watch.frames).toBeGreaterThan(100);
    expect(info.watch).toMatchObject({ blocked: 0, inside: 0 });

    // North to the pillars' row, then east against the pillar at x 5.5.
    expect(Math.abs(wrap(info.camera.yaw))).toBeLessThan(0.3);
    info = await hold(page, 'KeyW', Math.round(((info.player!.at[2] - 5.5) / 5.2) * 60));
    info = await hold(page, 'KeyD', 90);
    // Against the pillar: its radius 0.8 and the fighter's 0.3 apart, give or take the skin.
    expect(Math.hypot(info.player!.at[0] - 5.5, info.player!.at[2] - 5.5)).toBeLessThan(1.25);
    const frames = info.watch.frames;
    info = await orbit(page);
    expect(info.watch.frames - frames).toBeGreaterThan(40);
    expect(info.watch).toMatchObject({ blocked: 0, inside: 0 });
    expect(info.watch.nearest!).toBeLessThan(3);
  });

test('Escape pauses play and the pause menu resumes it', async ({ page, example }) => {
  let info = await open(page, example.url, '&menus=1');
  await page.keyboard.press('Enter');
  info = await step(page, 10);
  expect(info.ui.state).toBe('play');
  const tick = info.tick;
  await page.keyboard.press('Escape');
  info = await step(page, 10);
  expect(info.ui.state).toBe('pause');
  expect(info.tick).toBe(tick);
  await page.keyboard.press('Enter');
  info = await step(page, 10);
  expect(info.ui.state).toBe('play');
  expect(info.tick).toBe(tick + 10);
});

test('a game saved while walking and loaded with no key held leaves the fighter standing', async ({ page, example }) => {
  await open(page, example.url, '');
  await page.keyboard.down('KeyW');
  await step(page, 10);
  const slot = (name: 'saveSlot' | 'loadSlot'): Promise<void> => page.evaluate(async (n) => {
    await (globalThis as unknown as { __engineTest: Record<string, (slot: string) => unknown> }).__engineTest[n]!('walking');
  }, name);
  await slot('saveSlot');
  await page.keyboard.up('KeyW');
  await step(page, 5);
  await slot('loadSlot');
  const from = (await step(page, 5)).player!.at;
  const to = (await step(page, 30)).player!.at;
  expect(flat(to, from)).toBeLessThan(0.05);
});

test('Shift dodges a few metres, and E moves a held lock to another grunt', async ({ page, example }) => {
  let info = await open(page, example.url, '');
  info = await step(page, 5);
  const from = info.player!.at;
  await page.keyboard.press('ShiftLeft');
  info = await step(page, 30);
  // No direction held: a step back from the way the fighter faces.
  expect(flat(info.player!.at, from)).toBeGreaterThan(2.5);
  // Three grunts come through the north gate; lock one, then move the lock.
  for (let i = 0; i < 150 && info.enemies.filter((e) => !e.dead).length < 3; i++) info = await step(page, 4);
  expect(info.enemies.filter((e) => !e.dead).length).toBe(3);
  await page.keyboard.press('KeyQ');
  info = await step(page, 2);
  const first = info.player!.target;
  expect(first).not.toBe(0);
  await page.keyboard.press('KeyE');
  info = await step(page, 2);
  expect(info.player!.target).not.toBe(0);
  expect(info.player!.target).not.toBe(first);
});
