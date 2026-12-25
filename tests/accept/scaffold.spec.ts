// The E17 acceptance check (docs/design/E17-packaging.md section 7): pack the engine and the scaffold, make a new game
// repo with the packed scaffold in an empty folder (installing from npm), run its checks, then open `npm run dev`'s
// page, start from the main menu and walk the placeholder character.

import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test, expect, type Page } from '@playwright/test';
import { pack } from '../../tools/release/pack.ts';
import { waitForHook } from '../../tools/harness/hook.ts';
import { stepHook } from './fixtures.ts';

interface Info {
  level: string;
  tick: number;
  paused: boolean;
  ui: { state: string };
  player: { at: number[]; grounded: boolean | null; walked: number } | null;
  stats: { calls: number };
}

const work = mkdtempSync(path.join(tmpdir(), 'scaffold-'));
const game = path.join(work, 'moon-base');
let dev: ChildProcess | undefined;
let url = '';

function run(cwd: string, command: string, args: string[]): string {
  try {
    const out = execFileSync(command, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, CI: '1' } });
    // CI forces colour into the tools' output; read it without.
    return out.replace(/\x1b\[[0-9;]*m/g, '');
  } catch (err) {
    const e = err as { stdout?: string; stderr?: string };
    throw new Error(`${command} ${args.join(' ')} failed in ${cwd}:\n${e.stdout ?? ''}\n${e.stderr ?? ''}`);
  }
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as { port: number };
      server.close(() => resolve(port));
    });
    server.on('error', reject);
  });
}

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  test.setTimeout(600_000);
  const files = pack(path.join(work, 'release'));
  const out = run(work, 'npx', ['-y', '--package', files.create, 'create-display-game', game, '--engine', `file:${files.engine}`]);
  expect(out).toContain('Moon Base is ready');

  const port = await freePort();
  dev = spawn('npm', ['run', 'dev', '--', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], { cwd: game, stdio: 'pipe', detached: true });
  let log = '';
  dev.stdout!.on('data', (d: Buffer) => { log += d.toString(); });
  dev.stderr!.on('data', (d: Buffer) => { log += d.toString(); });
  const deadline = Date.now() + 60_000;
  // Vite colours its output; read the address with the colours taken out.
  while (!/Local:\s+http/.test(log.replace(/\x1b\[[0-9;]*m/g, ''))) {
    if (Date.now() > deadline) throw new Error(`npm run dev did not start:\n${log}`);
    await new Promise((r) => setTimeout(r, 200));
  }
  url = `http://127.0.0.1:${port}/`;
});

test.afterAll(() => {
  // npm starts Vite as a child: stop the whole group.
  if (dev?.pid !== undefined) process.kill(-dev.pid, 'SIGTERM');
  rmSync(work, { recursive: true, force: true, maxRetries: 3 });
});

test('the new repo has the starter game, its docs and workflows, a first commit and generated content', () => {
  for (const file of ['CLAUDE.md', '.claude/skills/game-development/SKILL.md', '.github/workflows/ci.yml', '.github/workflows/deploy.yml',
    '.gitignore', '.npmrc', 'package-lock.json', 'src/content.gen.ts', 'art.gen/art.kdl', 'feedback/README.md']) {
    expect(existsSync(path.join(game, file)), file).toBe(true);
  }
  const pkg = JSON.parse(readFileSync(path.join(game, 'package.json'), 'utf8')) as { name: string; dependencies: Record<string, string> };
  expect(pkg.name).toBe('moon-base');
  expect(pkg.dependencies['display-engine']).toMatch(/^file:.*display-engine-\d+\.\d+\.\d+\.tgz$/);
  expect(existsSync(path.join(game, '.git'))).toBe(true);
  expect(run(game, 'git', ['status', '--porcelain', '--untracked-files=all']).split('\n').filter((l) => l.startsWith('??'))).toEqual([]);
  expect(readFileSync(path.join(game, 'node_modules/display-engine/docs/reference/README.md'), 'utf8')).toContain('display-engine/core');
});

test('content:check passes, art:sync runs, and the types, tests and build pass', () => {
  test.setTimeout(300_000);
  expect(run(game, 'npm', ['run', 'content:check'])).toContain('Content: 1 game(s) checked, no problems.');
  expect(run(game, 'npm', ['run', 'art:sync'])).toContain('Art: 1 game(s) checked, no problems.');
  run(game, 'npm', ['run', 'check']);
  expect(run(game, 'npm', ['test'])).toMatch(/Tests\s+2 passed/);
  run(game, 'npm', ['run', 'build']);
  expect(existsSync(path.join(game, 'dist/index.html'))).toBe(true);
  expect(run(game, 'npx', ['display-engine', 'version']).trim()).toMatch(/^\d+\.\d+\.\d+$/);
});

async function open(page: Page): Promise<Info> {
  await page.goto(`${url}?loop=manual&menus=1`);
  await waitForHook(page, 90_000);
  return stepHook<Info>(page, 1);
}

test('npm run dev shows the main menu, and Play walks the placeholder character with W', async ({ page }) => {
  test.setTimeout(240_000);
  const warnings: string[] = [];
  page.on('console', (m) => { if (m.type() === 'warning' && !m.text().includes('GL Driver')) warnings.push(m.text()); });
  let info = await open(page);
  expect(info.ui.state).toBe('menu');
  await expect(page.getByRole('button', { name: 'Play' })).toBeVisible();
  await page.keyboard.press('Enter');
  info = await stepHook<Info>(page, 10);
  expect(info.ui.state).toBe('play');
  expect(info.level).toBe('start');
  const from = info.player!.at;
  expect(info.player!.grounded).toBe(true);

  await page.keyboard.down('KeyW');
  info = await stepHook<Info>(page, 60);
  await page.keyboard.up('KeyW');
  info = await stepHook<Info>(page, 5);
  // The camera starts behind the walker, who faces -z: W walks a second at 4.5 m/s.
  expect(from[2]! - info.player!.at[2]!).toBeGreaterThan(3.5);
  expect(info.player!.walked).toBeGreaterThan(3.5);
  await expect(page.getByText(/Walked \d+ m/)).toBeVisible();
  expect(info.stats.calls).toBeGreaterThan(5);

  const tick = info.tick;
  await page.keyboard.press('Escape');
  info = await stepHook<Info>(page, 10);
  expect(info.ui.state).toBe('pause');
  expect(info.tick).toBe(tick);
  expect(warnings).toEqual([]);
});

test('npm run dev serves the review page, which says that the starter game has no assets to review yet', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto(`${url}review/`);
  await expect(page.getByRole('heading', { name: 'Review: Moon Base' })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText(/nothing to approve/)).toBeVisible();
});
