// The session tool: commands that let a Claude session check the engine and its games without a person watching.
// docs/PLAN.md section 9.1 lists where it grows: content checks (E2, `content`), running a level for some ticks, replays (E15)
// and the benchmark (E16).
//
//   npm run session -- help

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { playBundle, readBundle, type HeadlessGame } from 'display-engine/core';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { CHROMIUM_ARGS } from '../harness/browser.ts';
import { waitForHook } from '../harness/hook.ts';
import { listExamples, repoRoot, serveExample } from '../harness/serve.ts';
import { parseCommand, USAGE, UsageError, type Command } from './args.ts';

async function run(cmd: Command): Promise<number> {
  switch (cmd.name) {
    case 'help':
      process.stdout.write(USAGE);
      return 0;
    case 'examples':
      for (const name of listExamples()) console.log(name);
      return 0;
    case 'screenshot':
      return screenshot(cmd);
    case 'checks':
      return checks(cmd.skipAccept);
    case 'replay':
      return replay(cmd);
    case 'bench':
      return bench(cmd);
    case 'content':
      return spawnSync('npm', ['run', '--silent', cmd.build ? 'content:build' : 'content:check'], { cwd: repoRoot, stdio: 'inherit' }).status ?? 1;
  }
}

async function screenshot(cmd: Extract<Command, { name: 'screenshot' }>): Promise<number> {
  const served = await serveExample(cmd.example, { build: cmd.build });
  const browser = await chromium.launch({ args: CHROMIUM_ARGS });
  try {
    const page = await browser.newPage({ viewport: { width: cmd.width, height: cmd.height }, deviceScaleFactor: 1 });
    await page.goto(served.url);
    const hook = await waitForHook(page);
    const out = path.resolve(repoRoot, cmd.out);
    mkdirSync(path.dirname(out), { recursive: true });
    await page.screenshot({ path: out });
    console.log(JSON.stringify({ example: cmd.example, picture: path.relative(repoRoot, out), info: hook.info }, null, 2));
    return 0;
  } finally {
    await browser.close();
    await served.close();
  }
}

/** Runs the benchmark page's whole run and prints its results (E16 design note 4). */
async function bench(cmd: Extract<Command, { name: 'bench' }>): Promise<number> {
  const served = await serveExample('bench', { build: cmd.build });
  const browser = await chromium.launch({ args: CHROMIUM_ARGS });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
    await page.goto(`${served.url}?auto=1${cmd.frames === undefined ? '' : `&frames=${cmd.frames}`}`);
    await waitForHook(page, 120_000);
    await page.waitForFunction(() => {
      const info = (globalThis as unknown as { __engineTest: { info: { bench?: { done: boolean } } } }).__engineTest.info;
      return info.bench?.done === true;
    }, undefined, { timeout: 60 * 60_000, polling: 1000 });
    const text = await page.evaluate(() =>
      (globalThis as unknown as { __engineTest: { info: { bench: { text: string } } } }).__engineTest.info.bench.text);
    console.log(text);
    return 0;
  } finally {
    await browser.close();
    await served.close();
  }
}

async function replay(cmd: Extract<Command, { name: 'replay' }>): Promise<number> {
  const bundle = readBundle(JSON.parse(readFileSync(path.resolve(process.cwd(), cmd.bundle), 'utf8')) as unknown);
  const example = cmd.example ?? bundle.game;
  if (!listExamples().includes(example)) throw new UsageError(`No example "${example}". Run "npm run session -- examples".`);
  const entry = path.join(repoRoot, 'examples', example, 'src', 'headless.ts');
  if (!existsSync(entry)) throw new UsageError(`The example "${example}" has no src/headless.ts, so it cannot replay.`);
  const { HEADLESS } = await import(pathToFileURL(entry).href) as { HEADLESS: HeadlessGame };
  const result = playBundle(await HEADLESS.create(), bundle);
  console.log(JSON.stringify({
    game: example, from: bundle.start.tick, ticks: result.tick - bundle.start.tick, hash: result.hash,
    expected: bundle.end.hash, matches: result.matches, firstMismatch: result.firstMismatch,
  }));
  return result.matches ? 0 : 1;
}

function checks(skipAccept: boolean): number {
  const scripts = ['check', 'test', 'content:check', 'lint:boundaries'];
  if (!skipAccept) {
    const specs = readdirSync(path.join(repoRoot, 'tests/accept')).filter((f) => f.endsWith('.spec.ts'));
    scripts.push(...specs.map((f) => `accept:${f.replace(/\.spec\.ts$/, '')}`));
  }
  let failed = 0;
  for (const script of scripts) {
    const started = Date.now();
    const result = spawnSync('npm', ['run', '--silent', script], { cwd: repoRoot, encoding: 'utf8' });
    const seconds = ((Date.now() - started) / 1000).toFixed(1);
    if (result.status === 0) {
      console.log(`pass  ${script}  (${seconds} s)`);
    } else {
      failed++;
      console.log(`FAIL  ${script}  (${seconds} s)`);
      const output = `${result.stdout ?? ''}${result.stderr ?? ''}`.trim().split('\n').slice(-40).join('\n');
      console.log(output.replace(/^/gm, '      '));
    }
  }
  console.log(failed === 0 ? `All ${scripts.length} checks passed.` : `${failed} of ${scripts.length} checks failed.`);
  return failed === 0 ? 0 : 1;
}

try {
  process.exitCode = await run(parseCommand(process.argv.slice(2)));
} catch (err) {
  if (err instanceof UsageError) {
    console.error(err.message);
    process.exitCode = 2;
  } else {
    throw err;
  }
}
