// E15 acceptance (docs/design/E15-save-load-replay.md section 5). For each game: play, save to a slot in browser
// storage, play on and note the hash; reload the page, load the slot, send the same later commands, and reach the same
// hash. For the crypt also: the replay bundle made in the page replays to the same hash from the command line, and the
// debug panel plays it back in the page to "matched"; and the pause menu saves and loads.

import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { type Page } from '@playwright/test';
import { type CommandRecord, type ReplayBundle } from 'display-engine/core';
import { serveExample } from '../../tools/harness/serve.ts';
import { expect, stepHook, test, waitForHook } from './fixtures.ts';

/** Builds and serves an example for one test. The file checks seven examples, so it cannot use one per worker. */
async function served<T>(name: string, fn: (url: string) => Promise<T>): Promise<T> {
  const example = await serveExample(name);
  try { return await fn(example.url); } finally { await example.close(); }
}

const W = 960, H = 600;

interface Hooks {
  step(ticks: number): void;
  info: Record<string, unknown>;
  saveSlot(slot: string): { slot: string; tick: number; level: string; sameContent: boolean };
  loadSlot(slot: string): Promise<{ contentChanged: boolean }>;
  stateHash(): string;
  tick(): number;
  recordingLength(): number;
  commandsFrom(index: number): CommandRecord[];
  queueCommands(records: CommandRecord[]): void;
  liveInput(on: boolean): void;
  replayBundle(note?: string): ReplayBundle;
  playReplay(bundle: unknown): Promise<void>;
  replayState(): { recording: { from: number; ticks: number; commands: number }; playback: null | { status: string; tick: number; end: number; firstMismatch: number | null; checked: number } };
}

/** Runs a function on the page's test hook. */
function call<R, A = undefined>(page: Page, fn: (hook: Hooks, arg: A) => R | Promise<R>, arg?: A): Promise<R> {
  return page.evaluate(([source, a]) => {
    const hook = (globalThis as unknown as { __engineTest: Hooks }).__engineTest;
    // eslint-disable-next-line no-new-func
    return (new Function('hook', 'arg', `return (${source as string})(hook, arg);`))(hook, a);
  }, [fn.toString(), arg] as const) as Promise<R>;
}

async function open(page: Page, url: string, query = ''): Promise<void> {
  await page.setViewportSize({ width: W, height: H });
  await page.goto(`${url}?loop=manual${query}`);
  await waitForHook(page);
}

/** Steps `ticks` ticks, `each` at a time, in one round trip. */
const run = (page: Page, ticks: number, each = 2): Promise<number> => call(page, (hook, [t, e]: [number, number]) => {
  const start = hook.tick();
  while (hook.tick() - start < t) hook.step(Math.min(e, t - (hook.tick() - start)));
  // Wait for the drawing to finish: in CI's software drawing, frames queued and never waited for kept the
  // browser busy into the next check, which then timed out opening its page.
  const gl = document.querySelector('canvas')?.getContext('webgl2');
  gl?.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
  return hook.tick();
}, [ticks, each] as [number, number]);

interface Game {
  name: string;
  /** Extra address options for the first page, such as the scripted player. */
  query: string;
  /** Plays the game before the save. */
  before(page: Page): Promise<void>;
  /** Ticks to play after the save. */
  after: number;
  /** Runs once during the ticks after the save, such as holding a key. */
  during?(page: Page): Promise<void>;
}

const holdKey = (key: string, ticks: number) => async (page: Page): Promise<void> => {
  await page.keyboard.down(key);
  await run(page, ticks);
  await page.keyboard.up(key);
};

interface RtsInfo { units: { at: [number, number]; screen: [number, number] | null }[]; marker: { screen: [number, number] | null } }
interface SkirmishInfo { units: { entity: number; type: string; team: string }[] }

const GAMES: Game[] = [
  { name: 'crypt', query: '&bot=1', before: async (page) => { await run(page, 400); }, after: 400 },
  { name: 'depths', query: '&bot=1', before: async (page) => { await run(page, 400); }, after: 400 },
  { name: 'arena', query: '&bot=1', before: async (page) => { await run(page, 400); }, after: 400 },
  {
    name: 'fps-slice', query: '',
    before: async (page) => { await holdKey('KeyW', 60)(page); await holdKey('KeyA', 30)(page); },
    after: 150, during: holdKey('KeyD', 40),
  },
  {
    name: 'tps-slice', query: '',
    before: async (page) => { await holdKey('KeyW', 80)(page); },
    after: 150, during: async (page) => { await holdKey('KeyW', 40)(page); await page.keyboard.press('Space'); },
  },
  {
    name: 'rts-slice', query: '',
    before: async (page) => {
      // Pan until the soldiers are in view, box them all and send them to the marker, as the slice's own check does.
      const inView = (p: [number, number] | null): boolean => p !== null && p[0] > 60 && p[0] < W - 60 && p[1] > 60 && p[1] < H - 60;
      let info = await stepHook<RtsInfo>(page, 1);
      await page.keyboard.down('KeyD');
      for (let i = 0; i < 60 && !info.units.every((u) => inView(u.screen)); i++) info = await stepHook<RtsInfo>(page, 2);
      await page.keyboard.up('KeyD');
      info = await stepHook<RtsInfo>(page, 1);
      const xs = info.units.map((u) => u.screen![0]), ys = info.units.map((u) => u.screen![1]);
      await page.mouse.move(Math.min(...xs) - 30, Math.min(...ys) - 40);
      await page.mouse.down();
      await stepHook(page, 1);
      await page.mouse.move(Math.max(...xs) + 30, Math.max(...ys) + 30, { steps: 5 });
      await stepHook(page, 1);
      await page.mouse.up();
      info = await stepHook<RtsInfo>(page, 1);
      await page.mouse.click(info.marker.screen![0], info.marker.screen![1], { button: 'right' });
      await run(page, 30);
    },
    after: 200,
    // A new order for the same soldiers after the save.
    during: async (page) => {
      await page.mouse.click(W / 2 - 120, H / 2 + 60, { button: 'right' });
      await run(page, 20);
    },
  },
  {
    name: 'skirmish', query: '',
    before: async (page) => {
      await run(page, 60);
      const info = await stepHook<SkirmishInfo>(page, 0);
      const units = info.units.filter((u) => u.team === 'blue' && u.type !== 'worker').map((u) => u.entity);
      const tick = await call(page, (hook) => hook.tick());
      await call(page, (hook, records: CommandRecord[]) => hook.queueCommands(records), [
        [tick + 1, 0, 'rts-order', { units, order: 'move', x: -6, z: -10, target: 0, queue: false }],
        [tick + 200, 0, 'rts-order', { units, order: 'attack-move', x: 10, z: 10, target: 0, queue: false }],
      ] as CommandRecord[]);
      await run(page, 120);
    },
    after: 300,
  },
];

for (const game of GAMES) {
  test(`${game.name}: a game saved to a slot, reloaded and loaded continues to the same state`, async ({ page }) => {
    // The depths draws lamp shadows, which take minutes in CI's software drawing.
    test.setTimeout(240_000);
    await served(game.name, async (url) => {
      await open(page, url, game.query);
      await game.before(page);
      const from = await call(page, (hook) => hook.recordingLength());
      const saved = await call(page, (hook) => hook.saveSlot('check'));
      expect(saved.sameContent).toBe(true);
      if (game.during !== undefined) await game.during(page);
      const end = saved.tick + game.after;
      await run(page, end - await call(page, (hook) => hook.tick()));
      const expected = await call(page, (hook) => hook.stateHash());
      const later = await call(page, (hook, i: number) => hook.commandsFrom(i), from);
      expect(later.length, 'commands were sent after the save').toBeGreaterThan(0);

      // A new page, without the scripted player: load the slot and send the same commands.
      await open(page, url);
      const report = await call(page, (hook) => hook.loadSlot('check'));
      expect(report.contentChanged).toBe(false);
      expect(await call(page, (hook) => hook.tick())).toBe(saved.tick);
      // The recorded commands only: controls may send the keys held now, which are none, once a save is loaded.
      await call(page, (hook) => hook.liveInput(false));
      await call(page, (hook, records: CommandRecord[]) => hook.queueCommands(records), later);
      await run(page, game.after);
      expect(await call(page, (hook) => hook.tick())).toBe(end);
      expect(await call(page, (hook) => hook.stateHash())).toBe(expected);
    });
  });
}

test.describe('crypt replays', () => {
  test('a bundle made in the page replays from the command line and in the debug panel to the same hash', async ({ page }) => {
    // It plays 900 ticks twice and boots twice: 55 to 90 seconds on most CI machines, and past two minutes on a slow one.
    test.setTimeout(240_000);
    await served('crypt', async (url) => {
    await open(page, url, '&bot=1&debug=1');
    await run(page, 900);
    await expect(page.locator('.de-replay-panel')).toContainText('recording: 900 ticks');
    const bundle = await call(page, (hook) => hook.replayBundle('saves.spec'));
    expect(bundle.start.tick).toBe(0);
    expect(bundle.end.tick).toBe(900);
    expect(bundle.checkpoints.length).toBeGreaterThanOrEqual(7);
    expect(bundle.commands.length).toBeGreaterThan(50);

    // The command line: the session tool plays it in the crypt's headless sim.
    const dir = path.resolve('test-results', 'saves');
    mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'crypt.replay.json');
    writeFileSync(file, JSON.stringify(bundle));
    const cli = spawnSync('node', ['tools/session/cli.ts', 'replay', file], { encoding: 'utf8' });
    expect(cli.status, cli.stderr).toBe(0);
    const line = JSON.parse(cli.stdout.trim().split('\n').at(-1)!) as { matches: boolean; hash: string; ticks: number };
    expect(line).toMatchObject({ matches: true, hash: bundle.end.hash, ticks: 900 });

    // The debug panel, in a fresh page with no scripted player: live input is shut out while it plays.
    await open(page, url, '&debug=1');
    await call(page, (hook, b: unknown) => hook.playReplay(b), bundle as unknown);
    await page.keyboard.down('KeyW');
    const state = await call(page, (hook) => {
      for (let i = 0; i < 2000 && hook.replayState().playback!.status === 'playing'; i++) hook.step(3);
      return hook.replayState().playback!;
    });
    await page.keyboard.up('KeyW');
    expect(state).toMatchObject({ status: 'matched', tick: 900, end: 900, firstMismatch: null });
    expect(state.checked).toBe(bundle.checkpoints.length + 1);
    expect(await call(page, (hook) => hook.stateHash())).toBe(bundle.end.hash);
    await stepHook(page, 0);
    await expect(page.locator('.de-replay-panel')).toContainText('replay matched at tick 900');
    });
  });

  test('the pause menu saves and loads', async ({ page }) => {
    await served('crypt', async (url) => {
    await open(page, url, '&menus=1');
    await page.keyboard.press('Enter');
    let info = await stepHook<{ tick: number; ui: { state: string; captions: string[] } }>(page, 30);
    expect(info.ui.state).toBe('play');
    await page.keyboard.press('Escape');
    info = await stepHook(page, 1);
    expect(info.ui.state).toBe('pause');
    // With nothing saved yet, the load button is disabled.
    await expect(page.locator('button', { hasText: 'Load game' })).toBeDisabled();
    await page.locator('button', { hasText: 'Save game' }).click();
    info = await stepHook(page, 0);
    expect(info.ui.state).toBe('play');
    expect(info.ui.captions).toContain('Game saved.');
    const savedTick = info.tick;
    await holdKey('KeyW', 60)(page);
    await page.keyboard.press('Escape');
    await stepHook(page, 1);
    await page.locator('button', { hasText: 'Load game' }).click();
    await expect.poll(async () => (await stepHook<{ tick: number; ui: { state: string } }>(page, 0)).ui.state).toBe('play');
    info = await stepHook(page, 0);
    expect(info.tick).toBe(savedTick);
    });
  });
});
