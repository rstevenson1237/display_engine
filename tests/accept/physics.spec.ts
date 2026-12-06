// E5 acceptance (docs/design/E5-physics-and-character.md section 8): walking round a greybox room. The sandbox's room
// level runs in manual mode, so every picture and position comes from fixed steps and no clock.

import { type Page } from '@playwright/test';
import { expect, test, waitForHook } from './fixtures.ts';

test.use({ exampleName: 'sandbox' });

interface Info {
  level: string;
  player: [number, number, number] | null;
  camera: { active: string | null; at: [number, number, number] };
  room: {
    grounded: boolean | null; crates: ([number, number, number] | null)[]; triggers: number; bodies: number;
    arm: number | null; distance: number | null;
  } | null;
}

async function open(page: Page, url: string): Promise<void> {
  await page.setViewportSize({ width: 960, height: 600 });
  await page.goto(`${url}?loop=manual&level=room`);
  await waitForHook(page);
}

const step = (page: Page, ticks: number, alpha = 0): Promise<Info> => page.evaluate(([t, a]) => {
  const hook = (globalThis as unknown as { __engineTest: { step(t: number, a: number): void; info: unknown } }).__engineTest;
  hook.step(t!, a!);
  return hook.info;
}, [ticks, alpha]) as Promise<Info>;

/** Holds `code` for `seconds`, stepping a tick at a time, and returns every frame's info. */
async function hold(page: Page, code: string, seconds: number): Promise<Info[]> {
  const frames: Info[] = [];
  await page.keyboard.down(code);
  for (let i = 0; i < Math.round(seconds * 30); i++) frames.push(await step(page, 1));
  await page.keyboard.up(code);
  frames.push(await step(page, 1));
  return frames;
}

test('the room shows its crates settled (picture)', async ({ page, example }) => {
  await open(page, example.url);
  const settled = await step(page, 90);
  expect(settled.level).toBe('room');
  const room = settled.room!;
  expect(room.crates.every((c, i) => c !== null && Math.abs(c[1] - i * 0.5) < 0.03)).toBe(true);
  await expect(page.locator('canvas')).toHaveScreenshot('physics-room.png');
});

test('walking forward crosses the pad, climbs the stairs and stops at the far wall (walking round the room)', async ({ page, example }) => {
  await open(page, example.url);
  const start = await step(page, 10);
  expect(start.player![1]).toBeCloseTo(0, 2);
  expect(start.room!.grounded).toBe(true);
  const frames = await hold(page, 'KeyW', 4);
  const highest = Math.max(...frames.map((f) => f.player![1]));
  expect(highest).toBeCloseTo(0.6, 2);
  const end = frames[frames.length - 1]!;
  expect(end.player![2]).toBeCloseTo(-6 + 0.15 + 0.3, 1);
  expect(end.player![1]).toBeCloseTo(0, 2);
  expect(end.room!.triggers).toBe(1);
});

test('the high ledge stops the player and the gentle ramp does not', async ({ page, example }) => {
  await open(page, example.url);
  await step(page, 10);
  const left = await hold(page, 'KeyA', 2);
  const atLedge = left[left.length - 1]!;
  expect(atLedge.player![0]).toBeCloseTo(-2.5 + 0.3, 1);
  expect(atLedge.player![1]).toBeCloseTo(0, 2);

  const right = await hold(page, 'KeyD', 2);
  const onRamp = right[right.length - 1]!;
  expect(onRamp.player![0]).toBeGreaterThan(3);
  expect(onRamp.player![1]).toBeCloseTo((onRamp.player![0] - 2) * Math.tan((25 * Math.PI) / 180), 1);
  expect(onRamp.room!.grounded).toBe(true);
});

test('the steep ramp stops the player', async ({ page, example }) => {
  await open(page, example.url);
  await step(page, 10);
  const behind = await hold(page, 'KeyS', 2);
  const atSteep = behind[behind.length - 1]!;
  expect(atSteep.player![2]).toBeLessThan(4.5);
  expect(atSteep.player![2]).toBeGreaterThan(4);
  expect(atSteep.player![1]).toBeLessThan(0.15);
});

test('with the player\'s back to a wall the camera pulls in and stays in the room (camera collision)', async ({ page, example }) => {
  await open(page, example.url);
  const free = await step(page, 10);
  expect(free.room!.arm).toBeCloseTo(free.room!.distance!, 2);
  const frames = await hold(page, 'KeyS', 2);
  const end = frames[frames.length - 1]!;
  expect(end.room!.arm!).toBeLessThan(end.room!.distance! - 0.5);
  expect(end.camera.at[2]).toBeLessThan(6 - 0.15);
});
