// E14 acceptance for the skirmish (docs/design/E14-strategy-kit.md section 6): on the `drill` level, with the mouse and
// keys only, a scripted player drags a box round its soldiers, stores and recalls a control group, orders them across
// the field, has a worker place a barracks with its key and a click, trains a soldier there, moves the camera with the
// minimap and attack-moves into the red outpost until blue wins. The hook only steps ticks and reports state. The
// page's recording replays to the same state in the page and in Node.

import { type Page } from '@playwright/test';
import { type CommandRecord } from 'display-engine/core';
import { replayHash } from '../../examples/skirmish/src/headless.ts';
import { expect, stepHook, test, waitForHook } from './fixtures.ts';

test.use({ exampleName: 'skirmish' });

type V2 = [number, number];
interface Unit { entity: number; type: string; team: string; at: V2; screen: V2 | null; hp: number; busy: string; orders: number; shown: boolean }
interface Building { entity: number; type: string; team: string; at: V2; screen: V2 | null; done: boolean; queue: string[]; shown: boolean }
interface Info {
  audio: { played: number; late: string[] };
  level: string;
  tick: number;
  team: string;
  stock: number;
  selection: number[];
  groups: Record<string, number[]>;
  mode: { kind: string; type?: string };
  ghost: { type: string; x: number; z: number; ok: boolean } | null;
  hover?: unknown;
  units: Unit[];
  buildings: Building[];
  match: { over: boolean; winner: string };
  matchOver: string | null;
  camera: { focus: V2 | null };
  overlay: { discs: number; bars: number; barCalls: number; calls: number; tracers: number };
  fog: { updates: number; visible: number; explored: number; hidden: number };
  minimap: { draws: number };
  card: { type: string; text: string; enabled: boolean }[];
  hud: Record<string, string | number>;
  hudText: string;
  stats: { calls: number };
}

const W = 960, H = 600;

async function open(page: Page, level: string): Promise<void> {
  await page.setViewportSize({ width: W, height: H });
  const url = (page as unknown as { exampleUrl: string }).exampleUrl;
  await page.goto(`${url}?loop=manual&level=${level}`);
  await waitForHook(page);
}

const step = (page: Page, ticks: number): Promise<Info> => stepHook<Info>(page, ticks);
const screenOf = (page: Page, x: number, z: number) => page.evaluate(([px, pz]) =>
  (globalThis as unknown as { __engineTest: { screenOf(x: number, z: number): { x: number; y: number } | null } })
    .__engineTest.screenOf(px!, pz!), [x, z]);

async function click(page: Page, x: number, y: number, button: 'left' | 'right' = 'left'): Promise<Info> {
  await page.mouse.move(x, y);
  await step(page, 1);
  await page.mouse.down({ button });
  await step(page, 1);
  await page.mouse.up({ button });
  return step(page, 1);
}

async function drag(page: Page, from: V2, to: V2): Promise<Info> {
  await page.mouse.move(from[0], from[1]);
  await step(page, 1);
  await page.mouse.down();
  await step(page, 1);
  await page.mouse.move((from[0] + to[0]) / 2, (from[1] + to[1]) / 2, { steps: 4 });
  await step(page, 1);
  await page.mouse.move(to[0], to[1], { steps: 4 });
  await step(page, 1);
  await page.mouse.up();
  return step(page, 1);
}

async function press(page: Page, key: string): Promise<Info> {
  await page.keyboard.down(key);
  await step(page, 1);
  await page.keyboard.up(key);
  return step(page, 1);
}

async function until(page: Page, done: (i: Info) => boolean, limit: number, chunk = 30): Promise<Info> {
  let info = await step(page, 1);
  for (let t = 0; t < limit && !done(info); t += chunk) info = await step(page, chunk);
  return info;
}

const blue = (i: Info, type: string) => i.units.filter((u) => u.team === 'blue' && u.type === type);

test.beforeEach(async ({ page, example }) => {
  (page as unknown as { exampleUrl: string }).exampleUrl = example.url;
});

test('the drill at the start (picture): blue in view, red hidden in the fog', async ({ page }) => {
  await open(page, 'drill');
  await step(page, 1);
  const info = await step(page, 1);
  expect(info.level).toBe('drill');
  expect(info.team).toBe('blue');
  expect(blue(info, 'soldier')).toHaveLength(6);
  expect(blue(info, 'worker')).toHaveLength(3);
  // Red's guards stand outside blue's sight: hidden, and its outpost unexplored.
  const red = info.units.filter((u) => u.team === 'red');
  expect(red).toHaveLength(3);
  expect(red.every((u) => !u.shown)).toBe(true);
  expect(info.buildings.find((b) => b.team === 'red')!.shown).toBe(false);
  expect(info.fog.updates).toBeGreaterThan(0);
  expect(info.fog.visible).toBeGreaterThan(0);
  expect(info.fog.visible).toBeLessThan(0.3);
  expect(info.minimap.draws).toBeGreaterThan(0);
  expect(info.hudText).toContain('Crystal 400');
  await expect(page.locator('canvas').first()).toHaveScreenshot('skirmish-drill-start.png');
});

test('select, group, order, build, train, attack-move and win the drill with the mouse and keys; the recording replays', async ({ page }) => {
  test.setTimeout(240_000);
  await open(page, 'drill');
  let info = await step(page, 2);

  // Drag a box round the six soldiers.
  const soldiers = blue(info, 'soldier');
  const xs = soldiers.map((u) => u.screen![0]), ys = soldiers.map((u) => u.screen![1]);
  info = await drag(page, [Math.min(...xs) - 25, Math.min(...ys) - 30], [Math.max(...xs) + 25, Math.max(...ys) + 25]);
  expect([...info.selection].sort()).toEqual(soldiers.map((u) => u.entity).sort());
  expect(info.hud['selected']).toBe(6);
  expect(info.overlay.bars).toBe(6);
  expect(info.overlay.barCalls).toBe(1);

  // G with 1 stores them; a click on empty ground clears the selection; 1 brings them back.
  await page.keyboard.down('KeyG');
  await press(page, 'Digit1');
  await page.keyboard.up('KeyG');
  info = await step(page, 1);
  expect(info.groups['0']).toHaveLength(6);
  const empty = (await screenOf(page, -30, -30))!;
  info = await click(page, empty.x, empty.y);
  expect(info.selection).toEqual([]);
  info = await press(page, 'Digit1');
  expect(info.selection).toHaveLength(6);

  // Right-click the ground: they walk there in formation.
  const there = (await screenOf(page, -10, -25))!;
  expect(there.x < W - 200 || there.y < H - 200).toBe(true);
  info = await click(page, there.x, there.y, 'right');
  info = await until(page, (i) => blue(i, 'soldier').every((u) => u.orders === 0 && u.busy === 'idle'), 900);
  const moved = blue(info, 'soldier');
  for (const u of moved) expect(Math.hypot(u.at[0] + 10, u.at[1] + 25)).toBeLessThan(4);
  const spread = Math.max(...moved.map((u) => u.at[0])) - Math.min(...moved.map((u) => u.at[0]));
  expect(spread).toBeGreaterThan(1.5);

  // A worker: click it, press B, click a free spot: a barracks site, paid for and then built.
  const worker = blue(info, 'worker')[0]!;
  info = await click(page, worker.screen![0], worker.screen![1]);
  expect(info.selection).toEqual([worker.entity]);
  expect(info.card.map((c) => c.type)).toContain('barracks');
  info = await press(page, 'KeyB');
  expect(info.mode).toEqual({ kind: 'place', type: 'barracks' });
  const spot = (await page.evaluate(() => (globalThis as unknown as {
    __engineTest: { placeNear(t: string, x: number, z: number): { x: number; z: number } | null };
  }).__engineTest.placeNear('barracks', -12, -31)))!;
  const spotScreen = (await screenOf(page, spot.x, spot.z))!;
  await page.mouse.move(spotScreen.x, spotScreen.y);
  info = await step(page, 1);
  expect(info.ghost?.ok).toBe(true);
  info = await click(page, spotScreen.x, spotScreen.y);
  const site = info.buildings.find((b) => b.team === 'blue' && b.type === 'barracks')!;
  expect(site.done).toBe(false);
  expect(info.stock).toBe(250);
  info = await until(page, (i) => i.buildings.find((b) => b.entity === site.entity)?.done === true, 1200, 60);
  expect(info.buildings.find((b) => b.entity === site.entity)!.done).toBe(true);
  // The drill's objective skips to its last step once a barracks stands, even with no worker sent to the crystal.
  expect(info.hud['objective']).toContain('Step 3 of 3');

  // Click the barracks, press R: a soldier is trained.
  const barracks = info.buildings.find((b) => b.entity === site.entity)!;
  info = await click(page, barracks.screen![0], barracks.screen![1]);
  expect(info.selection).toEqual([barracks.entity]);
  info = await press(page, 'KeyR');
  expect(info.buildings.find((b) => b.entity === site.entity)!.queue).toEqual(['soldier']);
  info = await until(page, (i) => blue(i, 'soldier').length === 7, 600, 60);
  expect(blue(info, 'soldier')).toHaveLength(7);
  const recruit = blue(info, 'soldier').find((u) => !moved.some((m) => m.entity === u.entity))!;

  // Recall the group and Shift-click the recruit into it.
  info = await press(page, 'Digit1');
  await page.keyboard.down('ShiftLeft');
  info = await click(page, recruit.screen![0], recruit.screen![1]);
  await page.keyboard.up('ShiftLeft');
  info = await step(page, 1);
  expect(info.selection).toHaveLength(7);

  // The minimap moves the camera toward the outpost.
  const before = info.camera.focus!;
  const mini = (await page.evaluate(() => (globalThis as unknown as {
    __engineTest: { minimapOf(x: number, z: number): { x: number; y: number } | null };
  }).__engineTest.minimapOf(8, 6)))!;
  info = await click(page, mini.x, mini.y);
  expect(info.camera.focus![0]).toBeGreaterThan(before[0] + 10);
  expect(info.selection).toHaveLength(7);

  // A, then a click by the outpost: they attack-move in, fight the guards and pull the barracks down.
  const outpost = info.buildings.find((b) => b.team === 'red')!;
  info = await press(page, 'KeyA');
  expect(info.mode.kind).toBe('attack-move');
  const target = (await screenOf(page, outpost.at[0] - 3, outpost.at[1] - 5))!;
  info = await click(page, target.x, target.y);
  let sawRed = false, sawBars = 0;
  for (let t = 0; t < 3600 && info.matchOver === null; t += 60) {
    info = await step(page, 60);
    if (info.units.some((u) => u.team === 'red' && u.shown)) sawRed = true;
    sawBars = Math.max(sawBars, info.overlay.bars);
    expect(info.overlay.barCalls).toBeLessThanOrEqual(1);
  }
  expect(sawRed).toBe(true);
  expect(sawBars).toBeGreaterThan(0);
  expect(info.matchOver).toBe('blue');
  expect(info.match).toEqual({ over: true, winner: 'blue' });
  // Every sound was rendered before the level started, not on the page during play (E18).
  expect(info.audio.late).toEqual([]);

  // The page's recording replays to the same state: in a fresh sim in the page, and in Node.
  const recorded = await page.evaluate(() => (globalThis as unknown as {
    __engineTest: { recording(): { tick: number; hash: string; records: unknown } };
  }).__engineTest.recording());
  expect(await page.evaluate(() => (globalThis as unknown as { __engineTest: { replay(): Promise<string> } }).__engineTest.replay()))
    .toBe(recorded.hash);
  expect(await replayHash(recorded.records as CommandRecord[], recorded.tick, 'drill')).toBe(recorded.hash);
});

test('the fifty-a-side battle draws every health bar in one call', async ({ page }) => {
  await open(page, 'battle');
  let info = await step(page, 2);
  expect(info.units.filter((u) => u.team === 'blue')).toHaveLength(50);
  info = await until(page, (i) => i.overlay.bars >= 10, 1800, 60);
  expect(info.overlay.bars).toBeGreaterThanOrEqual(10);
  expect(info.overlay.barCalls).toBe(1);
});

// The kit review (2026-12-10): played from the main menu as a person plays it, the HUD's command card and minimap must
// survive the HUD being drawn again when play starts, and a worker must reach a site even when another worker stands
// in its way (idle units step aside).
test('from the main menu: the command card and minimap show, and a worker beside the others builds a barracks', async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: W, height: H });
  const url = (page as unknown as { exampleUrl: string }).exampleUrl;
  await page.goto(`${url}?loop=manual&menus=1`);
  await waitForHook(page);
  // The main menu's first scenario is the skirmish; Enter opens its briefing, Enter again starts it.
  await press(page, 'Enter');
  await expect(page.getByRole('heading', { name: 'Skirmish', exact: true })).toBeVisible();
  await press(page, 'Enter');
  let info = await until(page, (i) => (i as unknown as { ui: { state: string } }).ui.state === 'play' && i.team === 'blue', 600, 5);
  expect(info.level).toBe('skirmish');
  expect(info.hud['objective']).toBe('Destroy every red building');
  await expect(page.locator('.de-rts-minimap')).toBeVisible();

  // The worker at the back of the group, with another worker between it and the site.
  const worker = info.units.filter((u) => u.team === 'blue' && u.type === 'worker').sort((a, b) => a.at[0] + a.at[1] - b.at[0] - b.at[1])[0]!;
  info = await click(page, worker.screen![0], worker.screen![1]);
  expect(info.selection).toEqual([worker.entity]);
  const buttons = page.locator('.de-rts-card button');
  await expect(buttons).toHaveCount(3);
  await expect(buttons.first()).toBeVisible();
  expect(info.card[0]!.text).toContain('[B]');
  expect(info.card.map((c) => c.text).join(' ')).toContain('[N]');
  await expectCardLaidOut(page);

  const spot = (await page.evaluate(() => (globalThis as unknown as {
    __engineTest: { placeNear(t: string, x: number, z: number): { x: number; z: number } | null };
  }).__engineTest.placeNear('barracks', -40.5, -42.5)))!;
  info = await press(page, 'KeyB');
  expect(info.mode.kind).toBe('place');
  const at = (await screenOf(page, spot.x, spot.z))!;
  info = await click(page, at.x, at.y);
  const site = info.buildings.find((b) => b.type === 'barracks' && b.team === 'blue');
  expect(site).toBeDefined();
  info = await until(page, (i) => i.buildings.find((b) => b.entity === site!.entity)?.done === true, 1500, 30);
  expect(info.buildings.find((b) => b.entity === site!.entity)?.done).toBe(true);
});

/** The command card's buttons sit side by side, one line each, clear of each other, the minimap and the HUD cells. */
async function expectCardLaidOut(page: Page): Promise<void> {
  type Box = { left: number; top: number; right: number; bottom: number; lines: number };
  const boxes = (selector: string) => page.$$eval(selector, (els) => els.map((e) => {
    const r = e.getBoundingClientRect();
    const line = parseFloat(getComputedStyle(e).lineHeight) || 20;
    return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, lines: Math.round((e as HTMLElement).clientHeight / line) };
  }));
  const meet = (a: Box, b: Box) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;
  const buttons: Box[] = await boxes('.de-rts-card button');
  const others: Box[] = await boxes('.de-rts-minimap, .de-layer-hud > .de-hud-item');
  expect(buttons.length).toBeGreaterThan(1);
  for (const [i, a] of buttons.entries()) {
    expect(a.right - a.left).toBeGreaterThan(60);
    for (const b of buttons.slice(i + 1)) expect(meet(a, b), 'two card buttons overlap').toBe(false);
    for (const b of others) expect(meet(a, b), 'a card button overlaps the minimap or a HUD cell').toBe(false);
  }
}

// Robert (2026-12-11): the drill felt the same as the skirmish, because the menu offered only the skirmish's story.
// The main menu now picks a scenario and `?level=` opens its briefing; the drill's objective moves on with the player.
test('the drill from its briefing: its own story, and an objective that moves on with the player', async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: W, height: H });
  const url = (page as unknown as { exampleUrl: string }).exampleUrl;
  await page.goto(`${url}?loop=manual&menus=1&level=drill`);
  await waitForHook(page);
  await expect(page.getByRole('heading', { name: 'Drill', exact: true })).toBeVisible();
  await expect(page.getByText('no opponent that thinks')).toBeVisible();
  await press(page, 'Enter');
  let info = await until(page, (i) => (i as unknown as { ui: { state: string } }).ui.state === 'play' && i.team === 'blue', 600, 5);
  expect(info.level).toBe('drill');
  expect(info.hud['objective']).toContain('Step 1 of 3');
  info = await step(page, 5);

  // A worker on the crystal: step 2.
  const worker = blue(info, 'worker')[0]!;
  info = await click(page, worker.screen![0], worker.screen![1]);
  expect(info.selection).toEqual([worker.entity]);
  await expectCardLaidOut(page);
  // The drill's crystals stand west of the hall (levels/drill.kdl); the left-most is clear of the command card.
  const crystals = await Promise.all([[-31, -12], [-29, -10], [-32, -9]].map(([x, z]) => screenOf(page, x!, z!)));
  const crystal = crystals.filter((c) => c !== null).sort((a, b) => a.x - b.x)[0]!;
  info = await click(page, crystal.x, crystal.y, 'right');
  info = await until(page, (i) => String(i.hud['objective']).includes('Step 2'), 300, 10);
  expect(info.hud['objective']).toContain('Step 2 of 3');
});

test('the pointer resting at the top of the view pans the camera north, and leaving the view stops it', async ({ page }) => {
  await open(page, 'drill');
  let info = await step(page, 1);
  const start = info.camera.focus!;
  await page.mouse.move(W / 2, H / 2);
  info = await step(page, 10);
  expect(info.camera.focus).toEqual(start);
  await page.mouse.move(W / 2, 2);
  for (let i = 0; i < 20; i++) info = await step(page, 1);
  const moved = info.camera.focus!;
  expect(Math.hypot(moved[0] - start[0], moved[1] - start[1])).toBeGreaterThan(1);
  await page.mouse.move(W / 2, H / 2);
  info = await step(page, 5);
  const settled = info.camera.focus!;
  for (let i = 0; i < 10; i++) info = await step(page, 1);
  expect(Math.hypot(info.camera.focus![0] - settled[0], info.camera.focus![1] - settled[1])).toBeLessThan(0.05);
});
