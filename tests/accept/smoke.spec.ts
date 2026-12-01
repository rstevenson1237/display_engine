// E0 acceptance: the section 3 scene draws in headless Chromium and matches the stored picture.

import { expect, test, waitForHook } from './fixtures.ts';

test.use({ exampleName: 'smoke' });

test('the smoke scene draws the ghoul and the warden and matches the stored picture', async ({ page, example }) => {
  const consoleErrors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  await page.setViewportSize({ width: 960, height: 600 });
  await page.goto(example.url);
  const hook = await waitForHook(page);

  expect(hook.info.webgl2, 'the page draws with WebGL 2').toBe(true);
  // What section 3 of the plan recorded: the warden has 4 clips, 12 bones and 3 levels of detail.
  expect(hook.info.warden).toEqual({ clips: ['attack', 'hurt', 'idle', 'walk'], bones: 12, lods: 3 });
  expect(hook.info.drawCalls as number).toBeGreaterThan(0);
  expect(consoleErrors).toEqual([]);

  await expect(page.locator('canvas')).toHaveScreenshot('smoke-scene.png');
});
