// Builds the two release files (docs/design/E17-packaging.md section 2): the engine package, compiled to JavaScript
// with type declarations, and the create-display-game scaffold. Both are `.tgz` files that npm installs by URL from a
// GitHub release. Run with `npm run release:pack`; the files land in `.release/`.

import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { engineContracts } from '../../packages/engine/src/content/dev/contracts.ts';
import { exampleFiles } from './examples.ts';
import { publicExports } from './exports.ts';

export const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

/** Where the engine and the scaffold are released, and where game repos send feedback. */
export const REPOSITORY = 'rstevenson1237/display_engine';

/** The URL a game's package.json names for a released file. */
export function releaseUrl(version: string, file: string): string {
  return `https://github.com/${REPOSITORY}/releases/download/v${version}/${file}`;
}

type Json = Record<string, unknown>;

/** The engine's export map with every source path turned into its compiled file and declaration. */
export function compiledExports(exports: Record<string, string>): Record<string, { types: string; default: string }> {
  const out: Record<string, { types: string; default: string }> = {};
  for (const [key, source] of Object.entries(exports)) {
    if (!source.startsWith('./src/') || !source.endsWith('.ts')) throw new Error(`export ${key} does not name a .ts file under src: ${source}`);
    const base = `./dist/${source.slice('./src/'.length, -'.ts'.length)}`;
    out[key] = { types: `${base}.d.ts`, default: `${base}.js` };
  }
  return out;
}

/** The engine's package.json as released: compiled exports, the command-line tool, and no `private`. */
export function releasedEnginePackage(source: Json): Json {
  const { private: _private, exports, ...rest } = source;
  return {
    ...rest,
    exports: { ...compiledExports(publicExports(exports as Record<string, string>)), './package.json': './package.json' },
    bin: { 'display-engine': './dist/content/dev/bin.js' },
    // `content-*` alone would name the folders and pack nothing from them (issue 40).
    files: ['dist', 'content', 'content-*/**', 'contracts', 'docs', 'README.md', 'LICENSE', 'NOTICES.md', 'CHANGELOG.md'],
    repository: { type: 'git', url: `git+https://github.com/${REPOSITORY}.git` },
    bugs: { url: `https://github.com/${REPOSITORY}/issues` },
    homepage: `https://github.com/${REPOSITORY}#readme`,
    peerDependencies: { ...(source['peerDependencies'] as Json | undefined), vite: rootDevVersion('vite') },
    peerDependenciesMeta: { vite: { optional: true } },
  };
}

/** The scaffold's package.json as released. */
export function releasedCreatePackage(source: Json): Json {
  const { private: _private, devDependencies: _dev, scripts: _scripts, ...rest } = source;
  return {
    ...rest,
    bin: { 'create-display-game': './dist/cli.js' },
    files: ['dist', 'template'],
    repository: { type: 'git', url: `git+https://github.com/${REPOSITORY}.git` },
  };
}

function rootDevVersion(name: string): string {
  const root = readJson(path.join(repoRoot, 'package.json'));
  const version = (root['devDependencies'] as Record<string, string>)[name];
  if (version === undefined) throw new Error(`the root package.json has no devDependency ${name}`);
  return version;
}

function readJson(file: string): Json {
  return JSON.parse(readFileSync(file, 'utf8')) as Json;
}

function writeJson(file: string, value: unknown): void {
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? files(full) : [full];
  });
}

/**
 * A worker started with `new URL('./worker.ts', import.meta.url)` keeps its `.ts` name through `tsc`, which rewrites
 * only import specifiers. The released file names the compiled `.js`.
 */
export function rewriteWorkerUrls(code: string): string {
  return code.replace(/new URL\((['"])(\.{1,2}\/[^'"]+)\.ts\1/g, (_m, q: string, p: string) => `new URL(${q}${p}.js${q}`);
}

function tsc(project: string, outDir: string): void {
  execFileSync(process.execPath, [path.join(repoRoot, 'node_modules/typescript/bin/tsc'), '-p', project, '--outDir', outDir], { stdio: 'inherit' });
}

/** Packs a staged folder, and fails when npm left out a file that was staged. */
function npmPack(dir: string, out: string): string {
  const raw = execFileSync('npm', ['pack', '--json', '--pack-destination', out], { cwd: dir, encoding: 'utf8' });
  const [info] = JSON.parse(raw) as { filename: string; files: { path: string }[] }[];
  const packed = new Set(info!.files.map((f) => f.path));
  const missing = files(dir).map((f) => path.relative(dir, f).split(path.sep).join('/')).filter((f) => !packed.has(f));
  if (missing.length > 0) throw new Error(`${info!.filename} lacks ${missing.length} staged file(s): ${missing.join(', ')}`);
  return path.join(out, info!.filename);
}

/**
 * A shipped document with its paths to files that are not shipped turned into GitHub addresses at the release's tag
 * (issue 45). `doc` is the document's path in the engine repo, `shipped` holds the repo paths of every shipped file, and
 * `exists` says whether the repo has a path. A link that leads nowhere is an error.
 */
export function rewriteDocLinks(
  text: string, doc: string, version: string, shipped: ReadonlySet<string>, exists: (repoPath: string) => boolean,
): string {
  const address = (repoPath: string): string => `https://github.com/${REPOSITORY}/blob/v${version}/${repoPath}`;
  const linked = text.replace(/\]\(([^)\s]+)\)/g, (whole, target: string) => {
    if (/^([a-z]+:|#)/.test(target)) return whole;
    const [file, anchor] = target.split('#') as [string, string | undefined];
    const repoPath = path.posix.join(path.posix.dirname(doc), file);
    if (shipped.has(repoPath)) return whole;
    if (!exists(repoPath)) throw new Error(`${doc} links to ${target}, which does not exist`);
    return `](${address(repoPath)}${anchor === undefined ? '' : `#${anchor}`})`;
  });
  // The same files named in plain text, as in `docs/design/E9-audio.md section 4`, or `PLAN.md` for the plan.
  return linked.replace(/(?<![\w/.-])(?:docs\/[\w./-]+\.md|PLAN\.md)(?![\w/])/g, (name) => {
    const repoPath = name === 'PLAN.md' ? 'docs/PLAN.md' : name;
    return shipped.has(repoPath) || !exists(repoPath) ? name : address(repoPath);
  });
}

export interface PackResult {
  version: string;
  /** The engine's `.tgz`. */
  engine: string;
  /** The scaffold's `.tgz`. */
  create: string;
}

/** Builds both packages into `<out>/engine` and `<out>/create-game` and packs them into `<out>`. */
export function pack(out = path.join(repoRoot, '.release')): PackResult {
  const engineSrc = path.join(repoRoot, 'packages/engine');
  const createSrc = path.join(repoRoot, 'packages/create-game');
  const engineOut = path.join(out, 'engine');
  const createOut = path.join(out, 'create-game');
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });

  // The engine: compiled modules, the content layers, the contracts, the generated reference pages and the licence files.
  tsc(path.join(engineSrc, 'tsconfig.build.json'), path.join(engineOut, 'dist'));
  for (const file of files(path.join(engineOut, 'dist'))) {
    if (!file.endsWith('.js')) continue;
    const code = readFileSync(file, 'utf8');
    const next = rewriteWorkerUrls(code);
    if (next !== code) writeFileSync(file, next);
  }
  for (const name of readdirSync(engineSrc)) {
    if (name === 'contracts' || name === 'content' || name.startsWith('content-')) cpSync(path.join(engineSrc, name), path.join(engineOut, name), { recursive: true });
  }
  cpSync(path.join(repoRoot, 'docs/reference'), path.join(engineOut, 'docs/reference'), { recursive: true });
  cpSync(path.join(repoRoot, 'docs/content-reference.md'), path.join(engineOut, 'docs/content-reference.md'));
  cpSync(path.join(repoRoot, 'docs/contracts.md'), path.join(engineOut, 'docs/contracts.md'));
  cpSync(path.join(repoRoot, 'docs/feedback.md'), path.join(engineOut, 'docs/feedback.md'));
  cpSync(path.join(repoRoot, 'docs/artgen-updates.md'), path.join(engineOut, 'docs/artgen-updates.md'));
  cpSync(path.join(engineSrc, 'README.md'), path.join(engineOut, 'README.md'));
  for (const name of ['LICENSE', 'NOTICES.md', 'CHANGELOG.md']) cpSync(path.join(repoRoot, name), path.join(engineOut, name));
  const engineJson = readJson(path.join(engineSrc, 'package.json'));
  const version = engineJson['version'] as string;
  // Each contract's example module, which a game copies with `display-engine contract add <name> --example`.
  for (const contract of engineContracts().values()) {
    for (const [file, text] of exampleFiles(repoRoot, contract, publicExports(engineJson['exports'] as Record<string, string>))) {
      const full = path.join(engineOut, 'contracts', contract.name, 'example', file);
      mkdirSync(path.dirname(full), { recursive: true });
      writeFileSync(full, text);
    }
  }
  // The package's `docs/` and top-level files sit where they do in the repo, but for the README, which is the engine's.
  const documents = files(engineOut).map((f) => path.relative(engineOut, f).split(path.sep).join('/')).filter((f) => f.endsWith('.md'));
  const repoPathOf = (file: string): string => (file === 'README.md' || file.startsWith('contracts/') ? `packages/engine/${file}` : file);
  const shipped = new Set(documents.map(repoPathOf));
  for (const file of documents) {
    const full = path.join(engineOut, file);
    const text = readFileSync(full, 'utf8');
    writeFileSync(full, rewriteDocLinks(text, repoPathOf(file), version, shipped, (p) => existsSync(path.join(repoRoot, p))));
  }
  writeJson(path.join(engineOut, 'package.json'), releasedEnginePackage(engineJson));

  // The scaffold: its compiled command and the template folder.
  const createJson = readJson(path.join(createSrc, 'package.json'));
  if (createJson['version'] !== version) throw new Error(`create-game is ${String(createJson['version'])}, the engine ${version}: release them together`);
  tsc(path.join(createSrc, 'tsconfig.build.json'), path.join(createOut, 'dist'));
  cpSync(path.join(createSrc, 'template'), path.join(createOut, 'template'), { recursive: true });
  cpSync(path.join(createSrc, 'README.md'), path.join(createOut, 'README.md'));
  cpSync(path.join(repoRoot, 'LICENSE'), path.join(createOut, 'LICENSE'));
  writeJson(path.join(createOut, 'package.json'), releasedCreatePackage(createJson));

  return { version, engine: npmPack(engineOut, out), create: npmPack(createOut, out) };
}
