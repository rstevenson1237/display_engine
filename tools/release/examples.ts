// The example module of each contract, as a game copies it (docs/design/E30-contracts-in-games.md section 5). Its source is code that this
// repo tests: a kit, or a module of an example game.

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { EXAMPLE_CONTENT, type Contract } from '../../packages/engine/src/content/dev/contracts.ts';

const ENGINE_SRC = 'packages/engine/src';

/** The `display-engine/…` import that gives the names of an engine source file: its own entry point, or the nearest above it. */
export function entryOf(file: string, exports: Record<string, string>): string | undefined {
  const entries = new Map(Object.entries(exports).map(([key, source]) => [source, `display-engine/${key.slice('./'.length)}`]));
  const exact = entries.get(`./src/${file}`);
  if (exact !== undefined) return exact;
  for (let dir = path.posix.dirname(file); dir !== '.'; dir = path.posix.dirname(dir)) {
    const entry = entries.get(`./src/${dir}/index.ts`);
    if (entry !== undefined) return entry;
  }
  return undefined;
}

/**
 * One file of an example, with every relative import that leaves the example's folder turned into a `display-engine/…` one.
 * `file` and `source` are paths in the repo. Throws for an import that a game could not follow.
 */
export function rewriteImports(text: string, file: string, source: string, exports: Record<string, string>): string {
  return text.replace(/(\bfrom\s+|\bimport\s+|\bimport\()(['"])(\.{1,2}\/[^'"]+)\2/g, (whole, before: string, quote: string, target: string) => {
    const full = path.posix.join(path.posix.dirname(file), target);
    if (full.startsWith(`${source}/`)) return whole;
    const entry = full.startsWith(`${ENGINE_SRC}/`) ? entryOf(full.slice(ENGINE_SRC.length + 1), exports) : undefined;
    if (entry === undefined) throw new Error(`${file} imports ${target}, which a game cannot`);
    return `${before}${quote}${entry}${quote}`;
  });
}

function walk(dir: string): string[] {
  return readdirSync(dir).sort().flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? walk(full).map((f) => `${name}/${f}`) : [name];
  });
}

/** The files of a contract's example module without its tests, by path in its folder. Empty when it has no example. */
export function exampleFiles(root: string, contract: Contract, exports: Record<string, string>): Map<string, string> {
  const example = contract.manifest.example;
  if (example === undefined) return new Map();
  const dir = path.join(root, example.source);
  const files = new Map(walk(dir).filter((f) => !f.endsWith('.test.ts'))
    .map((f) => [f, rewriteImports(readFileSync(path.join(dir, f), 'utf8'), `${example.source}/${f}`, example.source, exports)]));
  if (example.content !== undefined) files.set(EXAMPLE_CONTENT, readFileSync(path.join(root, example.content), 'utf8'));
  for (const half of [example.module, example.view]) {
    if (half !== undefined && !existsSync(path.join(dir, half.file))) throw new Error(`the ${contract.name} example has no ${half.file}`);
  }
  return files;
}
