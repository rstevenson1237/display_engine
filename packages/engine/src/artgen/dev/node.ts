// art:sync in Node (docs/design/E3-render-and-art.md section 8.2): run artgen's export when the game has artgen's
// committed install, read the export folder, and write the generated art layer.

import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { MADE_PACK } from '../../makers/pack.ts';
import { artKdl, type ModelsJson, type PackJson, type RecipesJson } from './sync.ts';

/** The `art` section of a game's `content.config.ts`. */
export interface ArtConfig {
  /** artgen's export folder, relative to the game: where `<pack>/pack.json` and `models/models.json` are. */
  exportDir?: string;
  /** The generated layer's folder, relative to the game. Default `art.gen`. List it last in `layers`. */
  layer?: string;
}

/** Where a game's export is: artgen's own config when the game has artgen installed, else the art config's folder. */
export function exportDirOf(gameDir: string, art: ArtConfig): string {
  const config = path.join(gameDir, 'art/artgen.config.json');
  if (existsSync(config)) {
    const packDir = (JSON.parse(readFileSync(config, 'utf8')) as { export?: { packDir?: string } }).export?.packDir;
    if (packDir !== undefined) return path.resolve(gameDir, packDir);
  }
  return path.resolve(gameDir, art.exportDir ?? 'public/assets');
}

/**
 * Whether a game has artgen's committed install (`tools/artgen/`, `art/`) and, if so, a locked art direction. A new
 * install has a draft direction, and artgen refuses to export until one is locked (E17 design note 3.2).
 */
export function artgenState(gameDir: string): 'none' | 'unlocked' | 'ready' {
  const cli = path.join(gameDir, 'tools/artgen/artgen.js');
  if (!existsSync(cli) || !existsSync(path.join(gameDir, 'art/artgen.config.json'))) return 'none';
  const file = path.join(gameDir, 'art/direction.json');
  if (!existsSync(file)) return 'unlocked';
  const direction = JSON.parse(readFileSync(file, 'utf8')) as { status?: string; palette?: unknown };
  // artgen's own test for a placeholder direction.
  return direction.status === 'draft' && direction.palette === undefined ? 'unlocked' : 'ready';
}

/**
 * Runs `artgen export --models` when the game has artgen's committed install with a locked direction. Returns false
 * when it has no install or no direction yet.
 */
export function runArtgenExport(gameDir: string): boolean {
  if (artgenState(gameDir) !== 'ready') return false;
  const cli = path.join(gameDir, 'tools/artgen/artgen.js');
  const run = spawnSync(process.execPath, [cli, 'export', '--models'], { cwd: gameDir, stdio: 'inherit' });
  if (run.status !== 0) throw new Error(`artgen export failed in ${gameDir} with status ${run.status}`);
  return true;
}

/**
 * Reads an export folder: every `<pack>/pack.json`, and `models/models.json` and the recipe bundle
 * `recipes/recipes.json` if there are.
 */
export function readExport(dir: string): {
  packs: PackJson[]; models: ModelsJson | undefined; recipes: RecipesJson | undefined;
} {
  if (!existsSync(dir)) throw new Error(`no artgen export at ${dir}`);
  const packs = readdirSync(dir).sort()
    .map((name) => path.join(dir, name, 'pack.json'))
    .filter((file) => existsSync(file))
    .map((file) => JSON.parse(readFileSync(file, 'utf8')) as PackJson & { generator?: string })
    // Those that the game's makers wrote have their records in made.kdl.
    .filter((pack) => pack.generator !== MADE_PACK);
  const modelsFile = path.join(dir, 'models/models.json');
  const models = existsSync(modelsFile) ? JSON.parse(readFileSync(modelsFile, 'utf8')) as ModelsJson : undefined;
  const recipesFile = path.join(dir, 'recipes/recipes.json');
  const recipes = existsSync(recipesFile) ? JSON.parse(readFileSync(recipesFile, 'utf8')) as RecipesJson : undefined;
  return { packs, models, recipes };
}

/** The generated layer's file and text for a game. `root` is where the source path in the header starts. */
export function artLayerFile(gameDir: string, art: ArtConfig, root: string): { file: string; text: string } {
  const dir = exportDirOf(gameDir, art);
  const { packs, models, recipes } = readExport(dir);
  const source = path.relative(root, dir).split(path.sep).join('/');
  return { file: path.join(gameDir, art.layer ?? 'art.gen', 'art.kdl'), text: artKdl(packs, models, source, recipes) };
}
