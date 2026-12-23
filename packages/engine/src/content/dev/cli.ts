// `npm run content:check` and `npm run content:build` in the engine repo (data contract 5.6). Runs from the repo root.
//
//   check   compile every game's content (examples/*/content.config.ts), print each error as
//           `file:line:column CODE message`, and fail when the generated files or docs/content-reference.md are stale
//   build   compile and write content.gen.json, content.gen.ts, each game's content-reference.md, and
//           docs/content-reference.md
//   review <file>   save the answers copied from a listening page (`npm run audio:review -- <file>`, or - for standard input)
//
// Exits with 1 when there is any error. A game repo runs the same through `display-engine content` (bin.ts).

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { contentCommand, reviewCommand } from './commands.ts';
import { exampleGames } from './games.ts';

const root = process.cwd();
const command = process.argv[2] ?? 'check';
const reviewFile = process.argv[3];
if (command === 'review' && reviewFile !== undefined) {
  process.exit(await reviewCommand(readFileSync(reviewFile === '-' ? 0 : reviewFile, 'utf8'), { root, dirs: exampleGames(root) }));
}
if (command !== 'check' && command !== 'build') {
  console.error(`Unknown command "${command}". Use check, build or review <file>.`);
  process.exit(2);
}
process.exitCode = await contentCommand(command, {
  root,
  dirs: exampleGames(root),
  engineReference: path.join(root, 'docs/content-reference.md'),
});
