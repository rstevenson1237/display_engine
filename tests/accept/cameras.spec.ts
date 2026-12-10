// E4 acceptance (docs/design/E4-input-and-cameras.md section 6): Playwright sends keys and mouse moves and the right
// actions fire; the sandbox's camera level switches rigs on a key; rebinding is saved. The page runs in manual mode,
// so every picture comes from fixed steps and no clock.

import { type Page } from '@playwright/test';
import { expect, mouseLook, test, waitForHook } from './fixtures.ts';

test.use({ exampleName: 'sandbox' });

interface Info {
  level: string;
  camera: {
    active: string | null; kind: string | null; yaw: number; pitch: number; blending: boolean; trauma: number;
    ortho: boolean; at: [number, number, number];
  };
  input: {
    fired: string[]; contexts: string[]; move: { x: number; y: number }; look: { dx: number; dy: number };
    nextCamera: { keys: string[]; pad: string[] };
  };
  player: [number, number, number] | null;
}

async function open(page: Page, url: string): Promise<void> {
  await page.setViewportSize({ width: 960, height: 600 });
  await page.goto(`${url}?loop=manual&level=cameras`);
  await waitForHook(page);
}

const step = (page: Page, ticks: number, alpha = 0): Promise<Info> => page.evaluate(([t, a]) => {
  const hook = (globalThis as unknown as { __engineTest: { step(t: number, a: number): void; info: unknown } }).__engineTest;
  hook.step(t!, a!);
  return hook.info;
}, [ticks, alpha]) as Promise<Info>;

const call = (page: Page, name: string, ...args: unknown[]): Promise<void> => page.evaluate(async ([n, rest]) => {
  const hook = (globalThis as unknown as { __engineTest: Record<string, (...a: unknown[]) => unknown> }).__engineTest;
  await hook[n as string]!(...(rest as unknown[]));
}, [name, args] as const);

/** Presses a key for one frame of `ticks` ticks, then releases it and runs one empty frame. */
async function tap(page: Page, code: string, ticks = 1): Promise<Info> {
  await page.keyboard.down(code);
  const held = await step(page, ticks);
  await page.keyboard.up(code);
  await step(page, 0);
  return held;
}

test('keys and mouse buttons fire their actions, and the player walks forward from the camera (actions)', async ({ page, example }) => {
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await open(page, example.url);
  const start = await step(page, 0);
  expect(start.level).toBe('cameras');
  expect(start.camera.active).toBe('follow');
  expect(start.input.contexts).toEqual(['play']);

  // The follow rig starts behind the player, who faces -z, so forward on screen is -z in the world.
  await page.keyboard.down('KeyW');
  const held = await step(page, 1);
  expect(held.input.move).toMatchObject({ x: 0, y: 1 });
  const walked = await step(page, 30);
  await page.keyboard.up('KeyW');
  const stopped = await step(page, 1);
  expect(stopped.input.move).toMatchObject({ x: 0, y: 0 });
  expect(walked.player![2]).toBeLessThan(start.player![2] - 1);
  expect(Math.abs(walked.player![0] - start.player![0])).toBeLessThan(0.01);
  const after = await step(page, 10);
  expect(after.player).toEqual(stopped.player);

  // A mouse button on the canvas fires its action.
  const box = (await page.locator('canvas').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  const fired = await step(page, 0);
  await page.mouse.up();
  expect(fired.input.fired).toContain('fire');
  expect(errors).toEqual([]);
});

test('a blocking context silences gameplay actions, and popping it restores them (contexts)', async ({ page, example }) => {
  await open(page, example.url);
  await call(page, 'push', 'menu');
  const blocked = await tap(page, 'KeyC');
  expect(blocked.input.contexts).toEqual(['play', 'menu']);
  expect(blocked.input.fired).toEqual([]);
  expect(blocked.camera.active).toBe('follow');
  const back = await tap(page, 'Escape');
  expect(back.input.fired).toEqual(['back']);
  await call(page, 'pop', 'menu');
  const restored = await tap(page, 'KeyC');
  expect(restored.input.fired).toEqual(['next-camera']);
  expect(restored.camera.active).toBe('eyes');
});

test('mouse movement turns the follow rig (mouse look)', async ({ page, example }) => {
  await open(page, example.url);
  const before = await step(page, 0);
  const box = (await page.locator('canvas').boundingBox())!;
  await page.mouse.move(box.x + 300, box.y + 300);
  await step(page, 0);
  await page.mouse.move(box.x + 400, box.y + 300);
  // The play context asks for pointer lock, and a real mouse that moves before the lock is taken turns nothing.
  const unlocked = await step(page, 1);
  expect(unlocked.input.look.dx).toBe(0);
  expect(unlocked.camera.yaw).toBe(before.camera.yaw);
  // Under the lock it would; a check cannot hold the lock headless, so it sends the move as a script does.
  await mouseLook(page, 100, 0);
  const turned = await step(page, 1);
  expect(turned.input.look.dx).toBeGreaterThan(0);
  // Mouse right turns right: the yaw goes down.
  expect(turned.camera.yaw).toBeLessThan(before.camera.yaw);
});

test('the camera key steps through all six rigs and each blend finishes (switching)', async ({ page, example }) => {
  await open(page, example.url);
  const seen: string[] = [];
  let last = (await step(page, 0)).camera;
  seen.push(last.active!);
  for (let i = 0; i < 5; i++) {
    const pressed = await tap(page, 'KeyC');
    expect(pressed.input.fired).toEqual(['next-camera']);
    const mid = await step(page, 3);
    expect(mid.camera.blending).toBe(true);
    // camera-settings.blend is 0.5 s: 15 ticks at the sandbox's 30 a second.
    const done = await step(page, 15);
    expect(done.camera.blending).toBe(false);
    expect(done.camera.at).not.toEqual(last.at);
    seen.push(done.camera.active!);
    last = done.camera;
    if (done.camera.active === 'iso') {
      expect(done.camera.ortho).toBe(true);
      await expect(page.locator('canvas')).toHaveScreenshot('cameras-iso.png');
    }
  }
  expect(seen).toEqual(['follow', 'eyes', 'overview', 'iso', 'above', 'fly']);
  const wrapped = await tap(page, 'KeyC');
  expect(wrapped.camera.active).toBe('follow');
});

test('the shake key shakes the camera and the shake dies away (shake)', async ({ page, example }) => {
  await open(page, example.url);
  const still = await step(page, 1);
  const shaken = await tap(page, 'KeyV');
  expect(shaken.camera.trauma).toBeGreaterThan(0);
  expect(shaken.camera.at).not.toEqual(still.camera.at);
  const calm = await step(page, 60);
  expect(calm.camera.trauma).toBe(0);
});

test('rebinding the camera key takes effect and survives a reload (rebinding)', async ({ page, example }) => {
  await open(page, example.url);
  await call(page, 'rebind', 'next-camera', 'keys', 0, 'KeyX');
  expect((await tap(page, 'KeyC')).camera.active).toBe('follow');
  expect((await tap(page, 'KeyX')).camera.active).toBe('eyes');
  await page.reload();
  await waitForHook(page);
  const reloaded = await step(page, 0);
  expect(reloaded.input.nextCamera.keys).toEqual(['KeyX']);
  expect((await tap(page, 'KeyX')).camera.active).toBe('eyes');
});
