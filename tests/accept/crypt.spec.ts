// E11 acceptance for the crypt (docs/design/E11-first-person-kit.md section 6). The scripted player plays the crypt in
// the page to the exit; the page's recording of commands replays to the same state in a fresh sim in the page and in
// Node. With keys and the mouse, a player walks, turns and fires. Labels follow the keepers, the HUD and the weapon view
// show, and the menus lead into play and out again.

import { type Page } from '@playwright/test';
import { type CommandRecord } from 'display-engine/core';
import { replayHash } from '../../examples/crypt/src/headless.ts';
import { expect, mouseLook, stepHook, test, waitForHook } from './fixtures.ts';

test.use({ exampleName: 'crypt' });

type V3 = [number, number, number];
interface Label { entity: number; text: string; visible: boolean; x: number; y: number; bar: number | null }
interface Info {
  audio: { played: number; late: string[] };
  level: string;
  tick: number;
  paused: boolean;
  player: { at: V3; hp: number; items: string[]; weapon: string } | null;
  camera: { yaw: number; pitch: number; active: string | null };
  enemies: { name: string; state: string; hp: number; at: V3 }[];
  door: { open: boolean; amount: number } | null;
  shots: number;
  hits: number;
  hurt: number;
  escaped: boolean;
  died: boolean;
  bot: string | null;
  labels: Label[];
  weapon: { weapon: string; kick: number; drawn: boolean; meshes: number };
  flash: number;
  hud: Record<string, string | number>;
  hudText: string;
  ui: { state: string; screens: string[]; captions: string[] };
  bodies: number;
}

async function open(page: Page, url: string, query: string): Promise<Info> {
  await page.setViewportSize({ width: 960, height: 600 });
  await page.goto(`${url}?loop=manual${query}`);
  await waitForHook(page);
  return step(page, 0);
}

const step = (page: Page, ticks: number): Promise<Info> => stepHook<Info>(page, ticks);
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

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

test('the crypt at the start (picture)', async ({ page, example }) => {
  const info = await open(page, example.url, '');
  expect(info.level).toBe('crypt');
  expect(info.enemies).toHaveLength(3);
  expect(info.camera.active).toBe('eyes');
  expect(info.weapon).toMatchObject({ weapon: 'wand', drawn: true, meshes: 3 });
  expect(info.ui.state).toBe('play');
  await expect(page.locator('#view')).toHaveScreenshot('crypt-start.png');
});

test('the scripted player clears the chamber, takes the key, opens the door and escapes; the recording replays',
  async ({ page, example }) => {
    test.setTimeout(240_000);
    let info = await open(page, example.url, '&bot=1&menus=1');
    // The main menu first; Enter plays.
    expect(info.ui.state).toBe('menu');
    expect(info.ui.screens).toEqual(['main']);
    await page.keyboard.press('Enter');
    info = await step(page, 0);
    expect(info.ui.state).toBe('play');

    let maxLabels = 0;
    let labelBelowFull = false;
    let hudHurt = false;
    let tookKey = false;
    let sawCleared = false;
    info = await stepUntil(page, 2, 4000, 'escaped', (i) => {
      const shown = i.labels.filter((l) => l.visible);
      maxLabels = Math.max(maxLabels, shown.length);
      if (shown.some((l) => l.bar !== null && l.bar < 1 && /Ghoul|Caster/.test(l.text))) labelBelowFull = true;
      if (typeof i.hud['health'] === 'number' && i.hud['health'] < 1) hudHurt = true;
      if (i.hud['items'] === 'the vault key') tookKey = true;
      if (i.hudText.includes('Keepers left: 0')) sawCleared = true;
    });

    expect(info.escaped).toBe(true);
    expect(info.died).toBe(false);
    expect(info.enemies).toHaveLength(0);
    expect(info.player!.items).toEqual(['crypt-key']);
    expect(info.door).toMatchObject({ open: true });
    expect(info.hits).toBeGreaterThanOrEqual(8);
    // Every sound was rendered before the level started, not on the page during play (E18).
    expect(info.audio.late).toEqual([]);
    // Labels showed over the keepers, with their health going down, and were removed with them.
    expect(maxLabels).toBeGreaterThanOrEqual(2);
    expect(labelBelowFull).toBe(true);
    expect(info.labels).toHaveLength(0);
    // The HUD followed: health while hurt, the key once taken.
    expect(info.hurt === 0 || hudHurt).toBe(true);
    expect(tookKey).toBe(true);
    expect(info.hud['enemies']).toBe(0);
    expect(sawCleared).toBe(true);
    // The end screen opened over the main menu.
    expect(info.ui.screens).toEqual(['main', 'escaped']);
    await expect(page.locator('.de-layer-menu')).toContainText('You escaped');

    // The page's recording replays to the same state: in a fresh sim in the page, and in Node.
    const recorded = await page.evaluate(() => (globalThis as unknown as {
      __engineTest: { recording(): { tick: number; hash: string; records: unknown } };
    }).__engineTest.recording());
    const inPage = await page.evaluate(() => (globalThis as unknown as {
      __engineTest: { replay(): Promise<string> };
    }).__engineTest.replay());
    expect(inPage).toBe(recorded.hash);
    expect(await replayHash(recorded.records as CommandRecord[], recorded.tick)).toBe(recorded.hash);

    // Try again: the level loads afresh and play starts at the entrance.
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await step(page, 0)).ui.state, { timeout: 20_000 }).toBe('play');
    info = await step(page, 1);
    expect(info.escaped).toBe(true); // the page's own record of the last run
    expect(info.enemies).toHaveLength(3);
    expect(info.player!.at[2]).toBeGreaterThan(14.5);
    expect(info.bot).toBe('enter');
    expect(info.player!.items).toEqual([]);
  });

test('keys and the mouse walk, turn and fire, and a hit shows', async ({ page, example }) => {
  let info = await open(page, example.url, '');
  info = await step(page, 5);
  // Straight down the corridor from the entrance, the caster stands 25 m away: F fires at it.
  expect(wrap(info.camera.yaw)).toBeCloseTo(0, 3);
  await page.keyboard.down('KeyF');
  info = await step(page, 2);
  await page.keyboard.up('KeyF');
  info = await step(page, 2);
  expect(info.shots).toBe(1);
  expect(info.hits).toBe(1);
  expect(info.enemies.find((e) => e.name === 'caster')!.hp).toBeLessThan(70);
  expect(info.weapon.kick).toBeGreaterThan(0);

  // The mouse turns the camera, and back.
  await mouseLook(page, 120, 0);
  const turned = await step(page, 0);
  expect(Math.abs(turned.camera.yaw - info.camera.yaw)).toBeGreaterThan(0.1);
  await mouseLook(page, -120, 0);
  info = await step(page, 0);
  expect(wrap(info.camera.yaw)).toBeCloseTo(0, 3);

  // W walks toward the corridor.
  await page.keyboard.down('KeyW');
  info = await step(page, 60);
  await page.keyboard.up('KeyW');
  info = await step(page, 5);
  expect(info.player!.at[2]).toBeLessThan(12);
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

test('a game saved while walking and loaded with no key held stands still', async ({ page, example }) => {
  let info = await open(page, example.url, '');
  await page.keyboard.down('KeyW');
  info = await step(page, 30);
  await page.evaluate(() => (globalThis as unknown as { __engineTest: { saveSlot(slot: string): unknown } }).__engineTest.saveSlot('walking'));
  await page.keyboard.up('KeyW');
  info = await step(page, 10);
  await page.evaluate(() => (globalThis as unknown as { __engineTest: { loadSlot(slot: string): Promise<unknown> } }).__engineTest.loadSlot('walking'));
  info = await step(page, 10);
  const z = info.player!.at[2];
  info = await step(page, 60);
  expect(info.player!.at[2]).toBeCloseTo(z, 2);
});
