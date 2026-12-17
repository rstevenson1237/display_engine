// Where games are: the engine repo's examples, or a game repo's root.

import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';

/** The engine repo's example games: every `examples/<name>/` with a content.config.ts. */
export function exampleGames(root: string): string[] {
  const dir = path.join(root, 'examples');
  if (!existsSync(dir)) return [];
  return readdirSync(dir).sort()
    .map((name) => path.join(dir, name))
    .filter((game) => existsSync(path.join(game, 'content.config.ts')));
}

/** A game repo's game: the folder itself, when it has a content.config.ts. */
export function rootGame(root: string): string[] {
  return existsSync(path.join(root, 'content.config.ts')) ? [root] : [];
}
