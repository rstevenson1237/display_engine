// E6 acceptance for the first-person slice (docs/design/E6-greybox-slices.md section 3): Playwright walks in with the
// keyboard, aims with the mouse and clicks until every target is down. The hook only steps ticks and reports state.

import { type Page } from '@playwright/test';
import { expect, test, waitForHook } from './fixtures.ts';

test.use({ exampleName: 'fps-slice' });

type V3 = [number, number, number];
interface Info {
  level: string;
  player: V3;
  eye: number;
  yaw: number;
  pitch: number;
  targets: { at: V3; down: boolean }[];
  shots: number;
  hits: number;
  cleared: number | null;
  beacon: boolean;
}

async function open(page: Page, url: string): Promise<void> {
  await page.setViewportSize({ width: 960, height: 600 });
  await page.goto(`${url}?loop=manual`);
  await waitForHook(page);
}

const step = (page: Page, ticks: number): Promise<Info> => page.evaluate((t) => {
  const hook = (globalThis as unknown as { __engineTest: { step(t: number): void; info: unknown } }).__engineTest;
  hook.step(t);
  return hook.info;
}, ticks) as Promise<Info>;

/**
 * Mouse movement as the browser reports it under pointer lock: `movementX` and `movementY` with no cursor, so a turn
 * is never cut short at the edge of the window. Playwright's own mouse moves a cursor, and Chromium pairs each locked
 * move with a jump back, so the check sends the move events itself; they reach the same listener as real ones.
 */
class Mouse {
  constructor(readonly page: Page) {}
  by(dx: number, dy: number): Promise<void> {
    return this.page.evaluate(([x, y]) => {
      globalThis.dispatchEvent(new MouseEvent('mousemove', { movementX: x!, movementY: y! }));
    }, [dx, dy]);
  }
}

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/** The yaw and pitch from the player's eye to the middle of a target. */
function aim(info: Info, at: V3): { yaw: number; pitch: number } {
  const eye: V3 = [info.player[0], info.player[1] + info.eye, info.player[2]];
  const d = [at[0] - eye[0], at[1] + 0.45 - eye[1], at[2] - eye[2]] as V3;
  return { yaw: Math.atan2(-d[0], -d[2]), pitch: Math.atan2(d[1], Math.hypot(d[0], d[2])) };
}

test('the range at the start (picture)', async ({ page, example }) => {
  await open(page, example.url);
  const info = await step(page, 1);
  expect(info.level).toBe('range');
  expect(info.targets).toHaveLength(6);
  await expect(page.locator('canvas')).toHaveScreenshot('fps-slice-start.png');
});

test('walking in and clicking on every target clears the range (play to the goal)', async ({ page, example }) => {
  await open(page, example.url);
  const mouse = new Mouse(page);
  // Clicks happen at the crosshair. Putting the cursor there turns the camera once; the check turns it back below.
  await page.mouse.move(480, 300);
  let info = await step(page, 1);

  // Learn how far a pixel of mouse turns the camera, each way.
  await mouse.by(40, 0);
  const turned = await step(page, 0);
  const perX = (turned.yaw - info.yaw) / 40;
  await mouse.by(-40, 30);
  const tilted = await step(page, 0);
  const perY = (tilted.pitch - turned.pitch) / 30;
  await mouse.by(0, -30);
  info = await step(page, 0);
  expect(Math.abs(perX)).toBeGreaterThan(0);
  expect(Math.abs(perY)).toBeGreaterThan(0);

  // Moving the mouse onto the canvas turned the camera, so face down the range (yaw 0, -z), then walk 4 seconds in.
  await mouse.by(Math.round(wrap(-info.yaw) / perX), 0);
  info = await step(page, 0);
  expect(Math.abs(wrap(info.yaw))).toBeLessThan(0.01);
  await page.keyboard.down('KeyW');
  for (let i = 0; i < 4; i++) info = await step(page, 30);
  await page.keyboard.up('KeyW');
  info = await step(page, 10);
  expect(info.player[2]).toBeLessThan(-2);

  for (let round = 0; round < 12 && info.cleared === null; round++) {
    const standing = info.targets.find((t) => !t.down);
    if (standing === undefined) break;
    for (let i = 0; i < 6; i++) {
      const want = aim(info, standing.at);
      const dx = Math.round(wrap(want.yaw - info.yaw) / perX);
      const dy = Math.round((want.pitch - info.pitch) / perY);
      if (dx === 0 && dy === 0) break;
      await mouse.by(dx, dy);
      info = await step(page, 0);
    }
    await page.mouse.down();
    info = await step(page, 1);
    await page.mouse.up();
    info = await step(page, 8);
  }
  info = await step(page, 2);
  expect(info.cleared).toBe(8);
  expect(info.hits).toBe(8);
  expect(info.targets).toHaveLength(0);
  expect(info.beacon).toBe(true);
});
