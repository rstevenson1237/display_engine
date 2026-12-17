// `npm run art:sync` and `npm run art:check` in the engine repo (docs/design/E3-render-and-art.md section 8.2). Runs
// from the repo root.
//
//   sync    for every example whose content.config.ts has an `art` section: run artgen's export if the game has
//           artgen installed, then write the generated art layer (art.gen/art.kdl)
//   check   fail when a generated art layer differs from what sync would write
//
// `npm run art:sync` runs `content:build` afterwards, so the typed ids follow. A game repo runs the same through
// `display-engine art` (content/dev/bin.ts).

import { artCommand } from '../../content/dev/commands.ts';
import { exampleGames } from '../../content/dev/games.ts';

const root = process.cwd();
const command = process.argv[2] ?? 'check';
if (command !== 'check' && command !== 'sync') {
  console.error(`Unknown command "${command}". Use sync or check.`);
  process.exit(2);
}
process.exitCode = await artCommand(command, { root, dirs: exampleGames(root) });
