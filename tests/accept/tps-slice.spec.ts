// E6 acceptance for the third-person slice (docs/design/E6-greybox-slices.md section 3): Playwright runs the course
// with WASD relative to wherever the orbit camera looks, turns the camera with the mouse on the way, and jumps the
// hurdle with Space. The hook only steps ticks and reports state.

import { type Page } from '@playwright/test';
import { expect, test, waitForHook } from './fixtures.ts';

test.use({ exampleName: 'tps-slice' });

type V3 = [number, number, number];
interface Info {
  level: string;
  player: V3;
  grounded: boolean;
  yaw: number;
  camera: V3;
  arm: number | null;
  next: number;
  passed: number[];
  finished: number | null;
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

/** Mouse movement with no cursor, as under pointer lock (see fps-slice.spec.ts). */
const look = (page: Page, dx: number, dy: number): Promise<void> => page.evaluate(([x, y]) => {
  globalThis.dispatchEvent(new MouseEvent('mousemove', { movementX: x!, movementY: y! }));
}, [dx, dy]);

/** The same route as src/play.test.ts: [x, z, jump on the way]. */
const ROUTE: [number, number, boolean][] = [
  [-7, 10, false], [-7, 5, false], [0, 3, false],
  [-1.5, -3, false], [-4, -6.5, false], [-8, -8, false],
  [-1, -13.5, false], [1, -13.5, false], [8, -10, false],
  [8, 8, true],
];

/** Holds the WASD keys that point most nearly from the player to a ground point, seen from the camera. */
class Keys {
  readonly held = new Set<string>();
  constructor(readonly page: Page) {}
  async toward(info: Info, x: number, z: number): Promise<void> {
    const dx = x - info.player[0], dz = z - info.player[2];
    // Camera yaw 0 looks along -z: forward is (-sin, -cos), right is (cos, -sin).
    const s = Math.sin(info.yaw), c = Math.cos(info.yaw);
    const ahead = -dx * s - dz * c, right = dx * c - dz * s;
    const len = Math.hypot(ahead, right);
    const want = new Set<string>();
    if (ahead > 0.38 * len) want.add('KeyW');
    if (ahead < -0.38 * len) want.add('KeyS');
    if (right > 0.38 * len) want.add('KeyD');
    if (right < -0.38 * len) want.add('KeyA');
    await this.set(want);
  }
  async set(want: Set<string>): Promise<void> {
    for (const k of [...this.held]) if (!want.has(k)) { await this.page.keyboard.up(k); this.held.delete(k); }
    for (const k of want) if (!this.held.has(k)) { await this.page.keyboard.down(k); this.held.add(k); }
  }
}

test('the course from behind the runner (picture)', async ({ page, example }) => {
  await open(page, example.url);
  const info = await step(page, 10);
  expect(info.level).toBe('course');
  expect(info.grounded).toBe(true);
  // The back edge is behind the runner, so camera collision has pulled the camera in front of it.
  expect(info.camera[2]).toBeLessThan(15 - 0.25);
  await expect(page.locator('canvas')).toHaveScreenshot('tps-slice-start.png');
});

test('running round the obstacles crosses every pad in order (play to the goal)', async ({ page, example }) => {
  await open(page, example.url);
  const keys = new Keys(page);
  let info = await step(page, 5);
  for (const [i, [x, z, jump]] of ROUTE.entries()) {
    // Half way, swing the camera round; the keys follow wherever it looks.
    if (i === 5) {
      await look(page, 400, 0);
      info = await step(page, 0);
    }
    let jumped = false;
    for (let n = 0; n < 200 && Math.hypot(x - info.player[0], z - info.player[2]) >= 0.6; n++) {
      await keys.toward(info, x, z);
      if (jump && !jumped && info.player[2] > -1.4 && info.grounded) {
        await page.keyboard.down('Space');
        info = await step(page, 1);
        await page.keyboard.up('Space');
        jumped = true;
      }
      info = await step(page, 2);
    }
    expect(Math.hypot(x - info.player[0], z - info.player[2])).toBeLessThan(0.6);
  }
  await keys.set(new Set());
  info = await step(page, 10);
  expect(info.passed).toEqual([1, 2, 3, 4]);
  expect(info.finished).not.toBeNull();
  expect(info.beacon).toBe(true);
});
