// E10 acceptance in the browser (docs/design/E10-navigation-and-ai.md section 6): the sandbox's crowd level brings
// 200 runners through a gap with the debug lines on, and the patrol level's guard climbs the stairs on its nav mesh.
// Manual mode: every position comes from fixed steps and no clock.

import { type Page } from '@playwright/test';
import { expect, stepHook, test, waitForHook } from './fixtures.ts';

test.use({ exampleName: 'sandbox' });

interface Info {
  level: string;
  nav: {
    agents: number; moving: number; arrived: number; plans: number; grids: number; meshes: number; meshErrors: string[];
    flows: number; lines: number; guard: { state: string; at: [number, number, number] | null } | null;
  } | null;
}

async function open(page: Page, url: string, level: string): Promise<void> {
  await page.setViewportSize({ width: 960, height: 600 });
  await page.goto(`${url}?loop=manual&level=${level}`);
  await waitForHook(page);
}

test('200 runners pass the gap and all arrive, with the flow field drawn (crowd)', async ({ page, example }) => {
  await open(page, example.url, 'crowd');
  const early = await stepHook<Info>(page, 240);
  expect(early.level).toBe('crowd');
  expect(early.nav!.agents).toBe(200);
  expect(early.nav!.grids).toBe(1);
  expect(early.nav!.lines).toBeGreaterThan(500);
  await expect(page.locator('canvas')).toHaveScreenshot('nav-crowd.png');
  let info = early;
  for (let i = 0; i < 30 && info.nav!.arrived < 200; i++) info = await stepHook<Info>(page, 60);
  expect(info.nav!.arrived).toBe(200);
  expect(info.nav!.moving).toBe(0);
});

test('the guard walks up the stairs on its mesh (patrol)', async ({ page, example }) => {
  await open(page, example.url, 'patrol');
  let info = await stepHook<Info>(page, 1);
  expect(info.nav!.meshes).toBe(1);
  expect(info.nav!.meshErrors).toEqual([]);
  let top = 0;
  for (let i = 0; i < 40 && top < 0.55; i++) {
    info = await stepHook<Info>(page, 15);
    top = Math.max(top, info.nav!.guard!.at![1]);
  }
  expect(top).toBeGreaterThan(0.55);
  expect(info.nav!.guard!.state).toBe('patrol');
  expect(info.nav!.lines).toBeGreaterThan(100);
});
