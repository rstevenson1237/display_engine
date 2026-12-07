// E6 acceptance for the strategy slice (docs/design/E6-greybox-slices.md section 3): Playwright pans the camera with
// the keyboard until the soldiers are in view, drags a box round all twenty with the left button, and right-clicks the
// marker to order them there. The hook only steps ticks and reports state.

import { type Page } from '@playwright/test';
import { expect, test, waitForHook } from './fixtures.ts';

test.use({ exampleName: 'rts-slice' });

type V2 = [number, number];
interface Info {
  level: string;
  focus: V2;
  units: { at: V2; screen: V2 | null; selected: boolean; moving: boolean }[];
  marker: { at: V2; screen: V2 | null };
  order: { x: number; z: number; units: number; active: boolean; orders: number };
  arrived: number | null;
  rings: number;
}

const W = 960, H = 600;

async function open(page: Page, url: string): Promise<void> {
  await page.setViewportSize({ width: W, height: H });
  await page.goto(`${url}?loop=manual`);
  await waitForHook(page);
}

const step = (page: Page, ticks: number): Promise<Info> => page.evaluate((t) => {
  const hook = (globalThis as unknown as { __engineTest: { step(t: number): void; info: unknown } }).__engineTest;
  hook.step(t);
  return hook.info;
}, ticks) as Promise<Info>;

const inView = (p: V2 | null, margin: number): boolean =>
  p !== null && p[0] > margin && p[0] < W - margin && p[1] > margin && p[1] < H - margin;

test('the field at the start, soldiers out of view (picture)', async ({ page, example }) => {
  await open(page, example.url);
  const info = await step(page, 1);
  expect(info.level).toBe('field');
  expect(info.units).toHaveLength(20);
  expect(info.units.some((u) => inView(u.screen, 0))).toBe(false);
  await expect(page.locator('canvas')).toHaveScreenshot('rts-slice-start.png');
});

test('panning, box-selecting all twenty and right-clicking the marker brings them there (play to the goal)', async ({ page, example }) => {
  await open(page, example.url);
  let info = await step(page, 1);

  // Pan east until every soldier is well inside the view.
  await page.keyboard.down('KeyD');
  for (let i = 0; i < 60 && !info.units.every((u) => inView(u.screen, 60)); i++) info = await step(page, 2);
  await page.keyboard.up('KeyD');
  info = await step(page, 1);
  expect(info.focus[0]).toBeGreaterThan(5);
  expect(info.units.every((u) => inView(u.screen, 60))).toBe(true);
  expect(inView(info.marker.screen, 20)).toBe(true);

  // Drag a box round them all.
  const xs = info.units.map((u) => u.screen![0]), ys = info.units.map((u) => u.screen![1]);
  const left = Math.min(...xs) - 30, right = Math.max(...xs) + 30;
  const top = Math.min(...ys) - 40, bottom = Math.max(...ys) + 30;
  await page.mouse.move(left, top);
  await page.mouse.down();
  info = await step(page, 1);
  await page.mouse.move(right, bottom, { steps: 5 });
  info = await step(page, 1);
  await expect(page.locator('#box')).toBeVisible();
  await page.mouse.up();
  info = await step(page, 1);
  info = await step(page, 0);
  await expect(page.locator('#box')).toBeHidden();
  expect(info.units.filter((u) => u.selected)).toHaveLength(20);
  expect(info.rings).toBe(20);

  // Order them to the marker.
  await page.mouse.click(info.marker.screen![0], info.marker.screen![1], { button: 'right' });
  info = await step(page, 1);
  expect(info.order.units).toBe(20);
  expect(Math.hypot(info.order.x - info.marker.at[0], info.order.z - info.marker.at[1])).toBeLessThan(0.3);
  for (let i = 0; i < 30 && info.arrived === null; i++) info = await step(page, 10);
  expect(info.arrived).toBe(20);
  for (const u of info.units) {
    expect(Math.abs(u.at[0] - info.order.x)).toBeLessThan(2.5);
    expect(Math.abs(u.at[1] - info.order.z)).toBeLessThan(2);
  }

  // A click on empty ground selects nothing, and the rings go.
  await page.mouse.click(40, H - 40);
  info = await step(page, 1);
  info = await step(page, 0);
  expect(info.units.filter((u) => u.selected)).toHaveLength(0);
  expect(info.rings).toBe(0);
});
