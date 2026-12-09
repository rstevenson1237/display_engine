// `npm run content:check` and `npm run content:build` (data contract 5.6). Runs from the repository root.
//
//   check   compile every game's content (examples/*/content.config.ts), print each error as
//           `file:line:column CODE message`, and fail when the generated files or docs/content-reference.md are stale
//   build   compile and write content.gen.json, content.gen.ts, each game's content-reference.md, and
//           docs/content-reference.md
//
// Exits with 1 when there is any error.

import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { compileRegistry } from '../compile.ts';
import { formatError, formatWarning } from '../errors.ts';
import { compileGame, outputsOf, staleFiles, writeChanged, type ContentConfig } from './node.ts';
import { contentReference } from '../reference.ts';
import { scenePlugin } from '../../scene/index.ts';
import { inputContent } from '../../input/kinds.ts';
import { physicsContent } from '../../physics/kinds.ts';
import { uiContent } from '../../ui/kinds.ts';
import { audioContent } from '../../audio/kinds.ts';

const root = process.cwd();
const command = process.argv[2] ?? 'check';
if (command !== 'check' && command !== 'build') {
  console.error(`Unknown command "${command}". Use check or build.`);
  process.exit(2);
}

const games = existsSync(path.join(root, 'examples'))
  ? readdirSync(path.join(root, 'examples')).sort()
    .map((name) => path.join(root, 'examples', name))
    .filter((dir) => existsSync(path.join(dir, 'content.config.ts')))
  : [];

async function main(): Promise<number> {
  let failed = 0;
  const files = new Map<string, string>();
  files.set(path.join(root, 'docs/content-reference.md'), contentReference(compileRegistry([scenePlugin, physicsContent, inputContent, uiContent, audioContent])));

  for (const dir of games) {
    const config = ((await import(pathToFileURL(path.join(dir, 'content.config.ts')).href)) as { default: ContentConfig }).default;
    const result = compileGame(dir, config, root);
    for (const w of result.warnings) console.log(formatWarning(w));
    for (const e of result.errors) console.log(formatError(e));
    if (result.content === undefined) {
      failed += result.errors.length;
      continue;
    }
    for (const [file, text] of outputsOf(dir, config, result)) files.set(file, text);
    console.log(`${path.relative(root, dir)}: content compiles (hash ${result.content.hash})`);
  }

  if (command === 'build') {
    for (const file of writeChanged(files)) console.log(`wrote ${path.relative(root, file)}`);
  } else {
    for (const file of staleFiles(files)) {
      console.log(`${path.relative(root, file)} is out of date: run npm run content:build`);
      failed++;
    }
  }
  if (failed > 0) {
    console.log(`Content: ${failed} problem(s).`);
    return 1;
  }
  console.log(`Content: ${games.length} game(s) checked, no problems.`);
  return 0;
}

process.exitCode = await main();
