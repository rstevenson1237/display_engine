#!/usr/bin/env node
// create-display-game (docs/design/E17-packaging.md section 4): makes a new game repo on display-engine from the
// template folder beside this package's dist/, then installs it, builds its content and starts its git history.
//
//   create-display-game <folder> [--title "<title>"] [--engine <npm spec>] [--contract <name>]... [--example] [--artgen]
//                                [--no-install] [--no-git]
//
// Runs from the release file with npx, so it uses only Node's own modules.

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
/** This package's folder: one up from src/ in the repo and from dist/ in the release. */
const packageDir = path.resolve(here, '..');

/** The engine repo, whose releases hold both packages. */
export const REPOSITORY = 'rstevenson1237/display_engine';
/** The artgen release a new game installs with `--artgen`: the committed install, its tag fixed. */
export const ARTGEN_DIST = 'github:rstevenson1237/image_tools#artgen-dist-v0.17.0';

export interface Options {
  /** The new repo's folder. */
  dir: string;
  /** The package name: the folder's name, lower case. */
  name: string;
  /** The game's title in game.kdl, the page title and the README. */
  title: string;
  /** What the game's package.json depends on for display-engine: the release file's URL by default. */
  engine: string;
  install: boolean;
  git: boolean;
  artgen: boolean;
  /** The engine's contracts the game takes (docs/design/E30-contracts-in-games.md), each with its example module or without. */
  contracts: string[];
  example: boolean;
}

/** This package's version, which is the engine version it makes games for. */
export function ownVersion(): string {
  return (JSON.parse(readFileSync(path.join(packageDir, 'package.json'), 'utf8')) as { version: string }).version;
}

/** The release file's URL for the engine at `version`. */
export function engineUrl(version: string): string {
  return `https://github.com/${REPOSITORY}/releases/download/v${version}/display-engine-${version}.tgz`;
}

/** A package name from a folder name. */
export function packageName(dir: string): string {
  return path.basename(path.resolve(dir)).toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^[-._]+|[-._]+$/g, '') || 'game';
}

/** A title from a folder name: words with capitals. */
export function titleOf(dir: string): string {
  return path.basename(path.resolve(dir)).split(/[^A-Za-z0-9]+/).filter((w) => w !== '')
    .map((w) => w[0]!.toUpperCase() + w.slice(1)).join(' ') || 'Game';
}

const USAGE = `create-display-game <folder> [--title "<title>"] [--engine <npm spec>] [--contract <name>]... [--example] [--artgen]
                             [--no-install] [--no-git]

  --title       the game's title (default: from the folder name)
  --engine      what package.json names for display-engine (default: the release file for this version)
  --contract    take one of the engine's contracts, such as third-person; may be repeated
  --example     with --contract: start from the engine's example module, not from an empty place
  --artgen      also run artgen's committed install (${ARTGEN_DIST})
  --no-install  skip npm install and the first content build
  --no-git      skip git init and the first commit`;

/** Reads the command line. Returns a message instead when it is wrong. */
export function parseArgs(args: readonly string[]): Options | string {
  let dir: string | undefined;
  let title: string | undefined;
  let engine: string | undefined;
  let install = true, git = true, artgen = false, example = false;
  const contracts: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (a === '--title' || a === '--engine' || a === '--contract') {
      const value = args[++i];
      if (value === undefined) return `${a} needs a value.\n\n${USAGE}`;
      if (a === '--title') title = value;
      else if (a === '--engine') engine = value;
      else contracts.push(value);
    } else if (a === '--no-install') install = false;
    else if (a === '--no-git') git = false;
    else if (a === '--artgen') artgen = true;
    else if (a === '--example') example = true;
    else if (a === '--help' || a === '-h') return USAGE;
    else if (a.startsWith('-')) return `Unknown option ${a}.\n\n${USAGE}`;
    else if (dir === undefined) dir = a;
    else return `Only one folder, please: got ${dir} and ${a}.\n\n${USAGE}`;
  }
  if (dir === undefined) return USAGE;
  if (contracts.length > 0 && !install) return `--contract needs the engine installed, so it does not go with --no-install.\n\n${USAGE}`;
  if (example && contracts.length === 0) return `--example needs --contract <name>.\n\n${USAGE}`;
  return { dir: path.resolve(dir), name: packageName(dir), title: title ?? titleOf(dir), engine: engine ?? engineUrl(ownVersion()), install, git, artgen, contracts, example };
}

/** Template files that are text, and so get their placeholders filled. Anything else is copied as it is. */
const TEXT = /\.(ts|json|kdl|md|html|yml|yaml|txt)$|^_?(gitignore|npmrc)$/;

/**
 * The template's path for a file in the new repo. A top-level entry named `_x` becomes `.x`, because npm leaves
 * `.gitignore` and `.npmrc` out of packages and the engine repo should not run the template's workflows or skills.
 */
export function targetPath(relative: string): string {
  const [first, ...rest] = relative.split('/');
  return [first!.startsWith('_') ? `.${first!.slice(1)}` : first!, ...rest].join('/');
}

/** Fills `{{name}}`, `{{title}}`, `{{engine}}` and `{{version}}`. Unknown placeholders are an error. */
export function fill(text: string, values: Record<string, string>): string {
  return text.replace(/\{\{(\w+)\}\}/g, (match, key: string) => {
    const value = values[key];
    if (value === undefined) throw new Error(`the template names an unknown placeholder ${match}`);
    return value;
  });
}

function walk(dir: string, base = dir): string[] {
  return readdirSync(dir).sort().flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? walk(full, base) : [path.relative(base, full).split(path.sep).join('/')];
  });
}

/** Writes the template into `opts.dir`, which must be missing or empty. Returns the files written, relative. */
export function writeTemplate(opts: Options, template = path.join(packageDir, 'template')): string[] {
  if (existsSync(opts.dir) && readdirSync(opts.dir).length > 0) throw new Error(`${opts.dir} is not empty`);
  const values = { name: opts.name, title: opts.title, engine: opts.engine, version: ownVersion() };
  const written: string[] = [];
  for (const file of walk(template)) {
    const target = targetPath(file);
    const full = path.join(opts.dir, target);
    mkdirSync(path.dirname(full), { recursive: true });
    const bytes = readFileSync(path.join(template, file));
    writeFileSync(full, TEXT.test(path.basename(file)) ? fill(bytes.toString('utf8'), values) : bytes);
    written.push(target);
  }
  return written;
}

function run(cwd: string, command: string, args: string[]): boolean {
  console.log(`> ${command} ${args.join(' ')}`);
  // Started with `npx --package <file>`, the environment says which package npx runs; an inner npx would read it too.
  const env = { ...process.env };
  delete env['npm_config_package'];
  const result = spawnSync(command, args, { cwd, env, stdio: 'inherit', shell: process.platform === 'win32' });
  return result.status === 0;
}

/** Makes the repo: template, then npm install and the first content build, artgen, and git. Returns the exit code. */
export function create(opts: Options): number {
  const files = writeTemplate(opts);
  console.log(`Wrote ${files.length} files to ${opts.dir}.`);
  if (opts.install) {
    // npm 10 (Node 22's) fails on this dependency tree with "Cannot read properties of null (reading 'edgesOut')";
    // npm 11 writes a lockfile that `npm ci` with npm 10 then installs.
    if (!run(opts.dir, 'npx', ['-y', 'npm@11', 'install'])) return 1;
    if (!run(opts.dir, 'npm', ['run', 'art:sync'])) return 1;
    for (const name of opts.contracts) {
      if (!run(opts.dir, 'npm', ['run', 'contract', '--', 'add', name, ...(opts.example ? ['--example'] : [])])) return 1;
    }
    if (opts.contracts.length === 0) {
      console.log('\nContracts this game can take, for a genre or another large part:');
      if (!run(opts.dir, 'npm', ['run', '--silent', 'contract', '--', 'list'])) return 1;
    }
  }
  if (opts.artgen && !run(opts.dir, 'npx', ['-y', ARTGEN_DIST, 'init'])) return 1;
  if (opts.git) {
    if (!run(opts.dir, 'git', ['init', '-q', '-b', 'main']) || !run(opts.dir, 'git', ['add', '-A'])) return 1;
    // A machine with no git identity gets the files staged, not committed.
    if (!run(opts.dir, 'git', ['commit', '-q', '-m', `Start ${opts.title} on display-engine ${ownVersion()}`])) {
      console.log('git could not commit (no user.name or user.email?): the files are staged.');
    }
  }
  const rel = path.relative(process.cwd(), opts.dir) || '.';
  console.log(`\n${opts.title} is ready. Next:\n\n  cd ${rel}\n${opts.install ? '' : '  npx npm@11 install && npm run art:sync\n'}  npm run dev\n`);
  return 0;
}

function isMain(): boolean {
  const entry = process.argv[1];
  // npx starts the command through a link in node_modules/.bin.
  return entry !== undefined && existsSync(entry) && realpathSync(fileURLToPath(import.meta.url)) === realpathSync(entry);
}

if (isMain()) {
  const parsed = parseArgs(process.argv.slice(2));
  if (typeof parsed === 'string') {
    console.log(parsed);
    process.exitCode = parsed.startsWith('create-display-game') ? 0 : 2;
  } else {
    try {
      process.exitCode = create(parsed);
    } catch (err) {
      console.error(err instanceof Error ? err.message : err);
      process.exitCode = 1;
    }
  }
}
