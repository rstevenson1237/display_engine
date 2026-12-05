// `npm run art:sync` and `npm run art:check` (docs/design/E3-render-and-art.md section 8.2). Runs from the repo root.
//
//   sync    for every example whose content.config.ts has an `art` section: run artgen's export if the game has
//           artgen installed, then write the generated art layer (art.gen/art.kdl)
//   check   fail when a generated art layer differs from what sync would write
//
// `npm run art:sync` runs `content:build` afterwards, so the typed ids follow.

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { artLayerFile, runArtgenExport, type ArtConfig } from './node.ts';

const root = process.cwd();
const command = process.argv[2] ?? 'check';
if (command !== 'check' && command !== 'sync') {
  console.error(`Unknown command "${command}". Use sync or check.`);
  process.exit(2);
}

const games = existsSync(path.join(root, 'examples'))
  ? readdirSync(path.join(root, 'examples')).sort()
    .map((name) => path.join(root, 'examples', name))
    .filter((dir) => existsSync(path.join(dir, 'content.config.ts')))
  : [];

async function main(): Promise<number> {
  let problems = 0;
  let checked = 0;
  for (const dir of games) {
    const config = ((await import(pathToFileURL(path.join(dir, 'content.config.ts')).href)) as
      { default: { art?: ArtConfig } }).default;
    if (config.art === undefined) continue;
    checked++;
    const name = path.relative(root, dir);
    if (command === 'sync' && runArtgenExport(dir)) console.log(`${name}: ran artgen export --models`);
    const { file, text } = artLayerFile(dir, config.art, root);
    const current = existsSync(file) ? readFileSync(file, 'utf8') : undefined;
    if (current === text) {
      console.log(`${name}: art layer is current`);
    } else if (command === 'sync') {
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, text);
      console.log(`wrote ${path.relative(root, file)}`);
    } else {
      console.log(`${path.relative(root, file)} is out of date: run npm run art:sync`);
      problems++;
    }
  }
  if (problems > 0) {
    console.log(`Art: ${problems} problem(s).`);
    return 1;
  }
  console.log(`Art: ${checked} game(s) checked, no problems.`);
  return 0;
}

process.exitCode = await main();
