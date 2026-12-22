// E12 acceptance for the depths (docs/design/E12-levels-from-maps.md section 8). In the page, the scripted player
// crosses a crypt built from an artgen dungeon file, a 20-room dungeon from a seed and a hall imported from a glTF
// scene, whose door a level rule opens from a pressure plate; the recording replays to the same state. The kit draws
// the dungeons with no gaps between pieces, the vale's ground is drawn from its tile grid and units cross it, and
// moving between levels leaks nothing.

import { type Page } from '@playwright/test';
import { type CommandRecord } from 'display-engine/core';
import { replayHash } from '../../examples/depths/src/headless.ts';
import { expect, stepHook, test, waitForHook } from './fixtures.ts';

test.use({ exampleName: 'depths' });
// Lamp shadows draw a level up to thirteen times a frame; in CI's software drawing a check can take minutes.
test.describe.configure({ timeout: 240_000 });

type V3 = [number, number, number];
interface Stats { views: number; assets: number; geometries: number; textures: number; calls: number }
interface Info {
  audio: { played: number; late: string[] };
  level: string;
  levels: string[];
  tick: number;
  player: { entity: number; at: V3; hp: number } | null;
  anchors: Record<string, V3>;
  kit: { fromModel: boolean; batches: number } | null;
  ground: { textured: boolean } | null;
  hallDoor: { open: boolean; amount: number } | null;
  walkers: { at: V3; arrived: boolean }[];
  grids: number;
  escaped: boolean;
  died: boolean;
  bot: string | null;
  art: { generated: number; failed: number } | null;
  hud: Record<string, string | number>;
  bodies: number;
  stats: Stats;
}

async function open(page: Page, url: string, query: string): Promise<Info> {
  await page.setViewportSize({ width: 960, height: 600 });
  await page.goto(`${url}?loop=manual${query}`);
  await waitForHook(page);
  return step(page, 0);
}

const step = (page: Page, ticks: number): Promise<Info> => stepHook<Info>(page, ticks);

/** Draws frames with no ticks until `done` holds: assets and generated models arrive between frames. */
async function drawUntil(page: Page, done: (info: Info) => boolean, ms = 30_000): Promise<Info> {
  const end = Date.now() + ms;
  let info = await step(page, 0);
  while (!done(info) && Date.now() < end) {
    await page.waitForTimeout(100);
    info = await step(page, 0);
  }
  return info;
}

/** Steps `ticks` a frame until `done(info)` holds or `limit` ticks pass, in batches inside the page. */
async function stepUntil(page: Page, ticks: number, limit: number, field: string): Promise<Info> {
  let info = await step(page, 0);
  const start = info.tick;
  while (info.tick - start < limit && (info as unknown as Record<string, unknown>)[field] !== true) {
    info = await page.evaluate(([t, f]) => {
      const hook = (globalThis as unknown as { __engineTest: { step(t: number): void; info: Record<string, unknown> } })
        .__engineTest;
      for (let i = 0; i < 50 && hook.info[f as string] !== true; i++) hook.step(t as number);
      // Wait for the drawing to finish: in CI's software drawing, frames queued and never waited for kept the
      // browser busy into the next check, which then timed out opening its page.
      const gl = document.querySelector('canvas')?.getContext('webgl2');
      gl?.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
      return hook.info;
    }, [ticks, field] as const) as unknown as Info;
  }
  return info;
}

test('a room of the seeded dungeon, drawn with the generated kit: no gaps between pieces (picture)', async ({ page, example }) => {
  test.setTimeout(120_000);
  let info = await open(page, example.url, '&level=seeded');
  expect(info.level).toBe('seeded');
  info = await drawUntil(page, (i) => i.kit?.fromModel === true);
  // The kit is generated once from its recipe and drawn instanced: a draw batch for each piece mesh, not each piece.
  expect(info.kit).toMatchObject({ fromModel: true });
  expect(info.kit!.batches).toBeLessThan(40);
  expect(info.art?.generated).toBe(1);
  expect(info.stats.calls).toBeLessThan(120);

  // From the entrance, looking down into the room and along its walls. With a magenta background and no fog, any
  // gap between floor tiles, walls and posts would show magenta in the lower half of the picture.
  const at = info.anchors['entrance']!;
  const look = (from: number[], to: number[]) => page.evaluate(([f, t]) => {
    (globalThis as unknown as { __engineTest: { look(f: number[], t: number[]): void } }).__engineTest.look(f!, t!);
  }, [from, to]);
  await look([at[0], 1.6, at[2]], [at[0] + 3, 0.2, at[2] + 2]);
  await expect(page.locator('#view')).toHaveScreenshot('depths-kit-room.png');

  await page.evaluate(() => {
    (globalThis as unknown as { __engineTest: { background(c: string): void } }).__engineTest.background('#ff00ff');
  });
  for (const [dx, dz] of [[3, 2], [-3, 2], [2, -3], [-2, -3]] as const) {
    await look([at[0], 1.6, at[2]], [at[0] + dx, 0, at[2] + dz]);
    const gaps = await page.evaluate(() => (globalThis as unknown as {
      __engineTest: { countPixels(c: string, box: number[]): number };
    }).__engineTest.countPixels('#ff00ff', [0, 0, 960, 300]));
    expect(gaps, `magenta pixels looking ${dx} ${dz}`).toBe(0);
  }
});

test('the scripted player crosses the dungeon file, the seeded dungeon and the hall; the recording replays', async ({ page, example }) => {
  // CI's software drawing took from 3 to over 5 minutes here with lamp shadows, so it draws every 8th tick.
  test.setTimeout(480_000);
  let info = await open(page, example.url, '&bot=1');
  expect(info.level).toBe('file');
  const player = info.player!.entity;
  info = await stepUntil(page, 8, 4000, 'escaped');
  expect(info.levels).toEqual(['file', 'seeded', 'hall']);
  expect(info.escaped).toBe(true);
  expect(info.died).toBe(false);
  // The player walked through every level as the same entity; the hall's door opened from its rule.
  expect(info.player!.entity).toBe(player);
  expect(info.hallDoor!.open).toBe(true);
  // Every sound was rendered before the level started, not on the page during play (E18).
  expect(info.audio.late).toEqual([]);

  // The page's recording replays to the same state: in a fresh sim in the page, and in Node.
  const recorded = await page.evaluate(() => (globalThis as unknown as {
    __engineTest: { recording(): { tick: number; hash: string; records: unknown } };
  }).__engineTest.recording());
  const inPage = await page.evaluate(() => (globalThis as unknown as {
    __engineTest: { replay(): Promise<string> };
  }).__engineTest.replay());
  expect(inPage).toBe(recorded.hash);
  expect(await replayHash(recorded.records as CommandRecord[], recorded.tick)).toBe(recorded.hash);
});

test('the hall from a glTF scene: its door opens when the player steps on the plate (picture)', async ({ page, example }) => {
  let info = await open(page, example.url, '&level=hall&bot=1');
  info = await drawUntil(page, () => true);
  expect(info.hallDoor).toMatchObject({ open: false });
  await expect(page.locator('#view')).toHaveScreenshot('depths-hall.png');
  info = await stepUntil(page, 4, 1500, 'escaped');
  expect(info.hallDoor!.open).toBe(true);
  expect(info.escaped).toBe(true);
});

test('the vale from a terrain map: ground from its tile grid, and units that cross it (picture)', async ({ page, example }) => {
  test.setTimeout(180_000);
  let info = await open(page, example.url, '&level=vale');
  info = await drawUntil(page, (i) => i.ground?.textured === true);
  expect(info.ground).toEqual({ textured: true });
  expect(info.walkers).toHaveLength(4);
  await expect(page.locator('#view')).toHaveScreenshot('depths-vale.png');
  for (let i = 0; i < 60 && !info.walkers.every((w) => w.arrived); i++) info = await step(page, 40);
  expect(info.walkers.every((w) => w.arrived && w.at[0] > 48)).toBe(true);
});

test('moving between levels releases what each level drew and loaded', async ({ page, example }) => {
  test.setTimeout(180_000);
  await open(page, example.url, '&level=seeded');
  const load = (id: string) => page.evaluate((l) => (globalThis as unknown as {
    __engineTest: { loadLevel(id: string): Promise<void> };
  }).__engineTest.loadLevel(l), id);
  // Twice round every level, ending in the seeded dungeon. The first round warms what a level keeps for the next
  // (the sun's shadow map); after that, a round adds nothing.
  const round = async (): Promise<Record<string, number>> => {
    for (const id of ['vale', 'hall', 'file', 'seeded']) {
      await load(id);
      await drawUntil(page, (i) => i.ground?.textured !== false && i.kit?.fromModel !== false && i.level === id);
    }
    const info = await drawUntil(page, (i) => i.kit?.fromModel === true);
    expect(info.level).toBe('seeded');
    const { views, assets, geometries, textures } = info.stats;
    return { views, assets, geometries, textures, bodies: info.bodies };
  };
  const first = await round();
  const second = await round();
  expect(second).toEqual(first);
});

test('the player switches to its second weapon with a key, and the HUD and the hand show it', async ({ page, example }) => {
  let info = await open(page, example.url, '&level=hall');
  info = await step(page, 2);
  expect(info.hud['weapon']).toBe('Wand');
  expect(info.hud['weapons']).toBe(2);
  await page.keyboard.press('Digit2');
  info = await step(page, 1);
  expect(info.hud['weapon']).toBe('Ember staff');
  expect(info.hud['ammo']).toBe(8);
  await page.keyboard.press('KeyQ');
  info = await step(page, 1);
  expect(info.hud['weapon']).toBe('Wand');
  expect(await page.locator('.de-layer-hud').textContent()).toContain('Wand: ∞');
});
