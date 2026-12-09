// E8 acceptance (docs/design/E8-ui-and-flow.md section 6): the sandbox's menus worked with the keyboard alone, pausing
// stops ticks, a rebound key survives a reload, a click on the 2D layer does not reach the game, switching language
// changes every visible string, and the theme passes the contrast check on the page. Manual mode, so no clock.

import { type Page } from '@playwright/test';
import { expect, test, waitForHook } from './fixtures.ts';

test.use({ exampleName: 'sandbox' });

interface UiInfo {
  state: string;
  screens: string[];
  paused: boolean;
  language: string;
  focused: string | null;
  focusedSetting: string | null;
  settings: Record<string, number | string>;
  quality: string;
  shakeScale: number;
  bindings: Record<string, { keys: string[]; pad: string[] }>;
  texts: { text: string; raw: boolean }[];
}
interface Info {
  stats: { tick: number };
  input: { fired: string[]; contexts: string[] };
  ui: UiInfo;
}

async function open(page: Page, url: string): Promise<void> {
  await page.setViewportSize({ width: 960, height: 600 });
  await page.goto(`${url}?loop=manual&ui=1`);
  await waitForHook(page);
}

const step = (page: Page, ticks = 0): Promise<Info> => page.evaluate((t) => {
  const hook = (globalThis as unknown as { __engineTest: { step(t: number): void; info: unknown } }).__engineTest;
  hook.step(t);
  return hook.info;
}, ticks) as Promise<Info>;

/** Presses a key for one frame, releases it, and returns the state after one more frame. */
async function tap(page: Page, code: string, times = 1): Promise<Info> {
  let info: Info | undefined;
  for (let i = 0; i < times; i++) {
    await page.keyboard.down(code);
    await step(page);
    await page.keyboard.up(code);
    info = await step(page);
  }
  return info!;
}

const words = (info: Info): string[] => info.ui.texts.filter((t) => !t.raw).map((t) => t.text);

test('the keyboard alone works the menus, and Play starts the game (keyboard)', async ({ page, example }) => {
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await open(page, example.url);
  let info = await step(page);
  expect(info.ui).toMatchObject({ state: 'menu', screens: ['main'], paused: true, focused: 'Play' });
  expect(info.input.contexts).toEqual(['play', 'menu']);

  info = await tap(page, 'ArrowDown', 2);
  expect(info.ui.focused).toBe('Settings');
  info = await tap(page, 'Enter');
  expect(info.ui.screens).toEqual(['main', 'settings']);
  expect(info.ui.focusedSetting).toBe('quality');
  info = await tap(page, 'ArrowRight');
  expect(info.ui.settings['quality']).toBe('high');
  expect(info.ui.quality).toBe('high');
  info = await tap(page, 'ArrowDown');
  expect(info.ui.focusedSetting).toBe('interface-scale');
  info = await tap(page, 'ArrowRight');
  expect(info.ui.settings['interface-scale']).toBe(1.25);
  info = await tap(page, 'ArrowDown', 4);
  expect(info.ui.focusedSetting).toBe('reduced-motion');
  info = await tap(page, 'Enter');
  expect(info.ui.settings['reduced-motion']).toBe(1);
  expect(info.ui.shakeScale).toBe(0);

  info = await tap(page, 'Escape');
  expect(info.ui.screens).toEqual(['main']);
  info = await tap(page, 'ArrowUp', 2);
  expect(info.ui.focused).toBe('Play');
  const before = info.stats.tick;
  info = await tap(page, 'Enter');
  expect(info.ui).toMatchObject({ state: 'play', screens: [], paused: false });
  expect(info.input.contexts).toEqual(['play']);
  info = await step(page, 5);
  expect(info.stats.tick).toBe(before + 5);
  expect(words(info)).toContain('Level: sandbox');
  expect(errors).toEqual([]);
});

test('pausing stops ticks, and resuming runs them again (pause)', async ({ page, example }) => {
  await open(page, example.url);
  await step(page);
  let info = await tap(page, 'Enter');
  expect(info.ui.state).toBe('play');
  info = await step(page, 3);
  info = await tap(page, 'Escape');
  expect(info.ui).toMatchObject({ state: 'pause', screens: ['pause'], paused: true, focused: 'Resume' });
  const held = info.stats.tick;
  info = await step(page, 30);
  expect(info.stats.tick).toBe(held);
  info = await tap(page, 'Enter');
  expect(info.ui.state).toBe('play');
  info = await step(page, 4);
  expect(info.stats.tick).toBe(held + 4);
  // Escape in the pause menu resumes too; the same press does not open it again.
  await tap(page, 'Escape');
  info = await tap(page, 'Escape');
  expect(info.ui.state).toBe('play');
  info = await step(page, 2);
  expect(info.ui.state).toBe('play');
});

test('a key rebound on the controls screen survives a reload (rebind)', async ({ page, example }) => {
  await open(page, example.url);
  await step(page);
  let info = await tap(page, 'ArrowDown', 3);
  expect(info.ui.focused).toBe('Controls');
  info = await tap(page, 'Enter');
  expect(info.ui.screens).toEqual(['main', 'controls']);
  // Walk's four keys come first, then Jump's.
  info = await tap(page, 'ArrowDown', 4);
  expect(info.ui.focused).toBe('Space');
  info = await tap(page, 'Enter');
  expect(info.ui.focused).toBe('Press a key');
  info = await tap(page, 'KeyJ');
  expect(info.ui.focused).toBe('J');
  expect(info.ui.screens).toEqual(['main', 'controls']);
  expect(info.ui.bindings['jump']!.keys).toEqual(['KeyJ']);

  // Escape while waiting cancels, and does not close the screen.
  await tap(page, 'Enter');
  info = await tap(page, 'Escape');
  expect(info.ui.focused).toBe('J');
  expect(info.ui.screens).toEqual(['main', 'controls']);

  await page.reload();
  await waitForHook(page);
  info = await step(page);
  expect(info.ui.bindings['jump']!.keys).toEqual(['KeyJ']);
  await tap(page, 'ArrowDown', 3);
  await tap(page, 'Enter');
  await expect(page.locator('[data-binding="jump:0"]')).toHaveText('J');
  await page.evaluate(() => localStorage.clear());
});

test('a click on the 2D layer does not reach the game (clicks)', async ({ page, example }) => {
  await open(page, example.url);
  await step(page);
  // The mouse is the other way in: a click on Play starts the game.
  await page.locator('.de-panel button', { hasText: 'Play' }).click();
  let info = await step(page);
  expect(info.ui.state).toBe('play');

  const hud = page.locator('.de-hud-item').first();
  await hud.click();
  info = await step(page);
  expect(info.input.fired).not.toContain('fire');

  // The canvas itself still hears a click, so the check above can fail.
  await page.mouse.click(480, 300);
  info = await step(page);
  expect(info.input.fired).toContain('fire');

  await tap(page, 'Escape');
  await page.locator('.de-panel h1').click();
  info = await step(page);
  expect(info.input.fired).toEqual([]);
  expect(info.ui.state).toBe('pause');
});

test('switching language changes every visible string (language)', async ({ page, example }) => {
  await open(page, example.url);
  await step(page);
  let info = await tap(page, 'Enter');
  const hudEn = words(await step(page, 1));
  info = await tap(page, 'Escape');
  info = await tap(page, 'ArrowDown');
  info = await tap(page, 'Enter');
  expect(info.ui.screens).toEqual(['pause', 'settings']);
  const settingsEn = words(info);
  info = await tap(page, 'ArrowDown', 7);
  expect(info.ui.focusedSetting).toBe('language');
  info = await tap(page, 'ArrowRight');
  expect(info.ui.language).toBe('fr');
  const settingsFr = words(info);
  expect(settingsFr).toHaveLength(settingsEn.length);
  settingsFr.forEach((text, i) => expect(text, `"${settingsEn[i]}" is unchanged`).not.toBe(settingsEn[i]));

  info = await tap(page, 'Escape', 2);
  expect(info.ui.state).toBe('play');
  const hudFr = words(await step(page, 1));
  expect(hudFr).toHaveLength(hudEn.length);
  hudFr.forEach((text, i) => expect(text, `"${hudEn[i]}" is unchanged`).not.toBe(hudEn[i]));
  await page.evaluate(() => localStorage.clear());
});

test('the theme passes the contrast check on the page (contrast)', async ({ page, example }) => {
  await open(page, example.url);
  await step(page);
  await tap(page, 'ArrowDown', 2);
  await tap(page, 'Enter');
  const ratios = await page.evaluate(() => {
    const rgb = (css: string): number[] => (css.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
    const lum = (css: string): number => {
      const [r, g, b] = rgb(css).map((v) => { const s = v / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    const ratio = (a: string, b: string): number => {
      const x = lum(a), y = lum(b);
      return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
    };
    const style = (sel: string): CSSStyleDeclaration => getComputedStyle(document.querySelector(sel)!);
    const panel = style('.de-panel').backgroundColor;
    const focused = getComputedStyle(document.activeElement!);
    const button = style('.de-panel button:not(:focus)');
    return {
      title: ratio(style('.de-panel h1').color, panel),
      heading: ratio(style('.de-panel h2').color, panel),
      label: ratio(style('.de-row > span').color, panel),
      button: ratio(button.color, button.backgroundColor),
      focus: ratio(focused.borderTopColor, panel),
    };
  });
  expect(ratios.title).toBeGreaterThanOrEqual(4.5);
  expect(ratios.heading).toBeGreaterThanOrEqual(4.5);
  expect(ratios.label).toBeGreaterThanOrEqual(4.5);
  expect(ratios.button).toBeGreaterThanOrEqual(4.5);
  expect(ratios.focus).toBeGreaterThanOrEqual(3);
});
