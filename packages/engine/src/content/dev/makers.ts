// What a game's makers make, as files (docs/design/E27-asset-contracts.md section 3): the models, the packs, and the KDL records that name them.
// `art:sync` and the development server write them, and `art check` compares them.

import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { exportDirOf } from '../../artgen/dev/node.ts';
import { artKdl, type ModelsJson, type PackJson } from '../../artgen/dev/sync.ts';
import { assetSources, MADE_PACK, modelFacts, modelFile, packSprites, type SpriteInPack } from '../../makers/index.ts';
import { compileContent } from '../compile.ts';
import { loadContent } from '../plugin.ts';
import { decodePng, encodePng } from './png.ts';
import { pluginsOf, readLayers, type ContentConfig } from './node.ts';

/** The folder of made models, in the asset folder's `models/`. */
const MADE_MODELS = 'made';
const MADE_LAYER_FILE = 'made.kdl';

/** What the makers made last time, by asset key, so that saving a level does not make every model again. */
export type MadeCache = Map<string, unknown>;

/** Every file that a game's makers write, by its absolute path. `folders` hold nothing else. */
export interface MadeFiles {
  files: Map<string, Uint8Array | string>;
  folders: string[];
}

const assetDir = (gameDir: string, config: ContentConfig): string =>
  (config.art !== undefined ? exportDirOf(gameDir, config.art) : path.resolve(gameDir, config.assets ?? 'public/assets'));

/** The pack folders that makers wrote, now or before. */
function madePacks(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((name) => {
    const file = path.join(dir, name, 'pack.json');
    return existsSync(file) && (JSON.parse(readFileSync(file, 'utf8')) as { generator?: string }).generator === MADE_PACK;
  }).map((name) => path.join(dir, name));
}

/**
 * Makes every model and sprite of a game. Returns undefined when the makers' own records have errors, which the content's compile reports.
 * Throws, naming the asset, when a maker fails or gives something that is not whole.
 */
export function makeFiles(gameDir: string, config: ContentConfig, cache: MadeCache = new Map()): MadeFiles | undefined {
  const makers = config.makers ?? [];
  const dir = assetDir(gameDir, config);
  const layer = config.art?.layer ?? 'art.gen';
  const layerFile = path.join(gameDir, layer, MADE_LAYER_FILE);
  const models = path.join(dir, 'models', MADE_MODELS);
  const out: MadeFiles = { files: new Map(), folders: [...new Set([models, ...madePacks(dir)])] };
  // A game that never had makers has no such file, and gets none.
  if (makers.length === 0 && !existsSync(layerFile)) return out;

  const only = new Set(['theme', 'game', 'pack', ...makers.map((m) => m.kind.name)]);
  const { content } = compileContent(readLayers(gameDir, config.layers), pluginsOf(config), { only });
  if (content === undefined) return undefined;
  const sources = assetSources(makers, loadContent(content));
  const drawn = sources.filter((s) => s.maker.type !== 'picture');
  if (drawn.length > 0 && !config.layers.includes(layer)) throw new Error(`content.config.ts needs the layer "${layer}" last in its layers, for the records of what its makers make`);
  const seen = new Set<string>();
  const packs = new Map<string, SpriteInPack[]>();
  const records: ModelsJson = { models: [] };
  for (const s of drawn) {
    const { maker, id, key } = s;
    const name = `${maker.type} "${id}"`;
    if (seen.has(name)) throw new Error(`two makers make a ${name}: give one of the records another id`);
    seen.add(name);
    const made = <T>(make: () => T): T => {
      if (!cache.has(key)) {
        try {
          cache.set(key, make());
        } catch (err) {
          throw new Error(`the maker of ${maker.kind.name} "${s.record}" failed: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
      return cache.get(key) as T;
    };
    if (maker.type === 'model') {
      const { bytes, facts } = made(() => {
        const model = maker.make(s.data, s.look);
        return { bytes: modelFile(id, model), facts: modelFacts(model) };
      });
      out.files.set(path.join(models, `${id}.glb`), bytes);
      records.models.push({ id, file: `${MADE_MODELS}/${id}.glb`, ...facts, lods: [] });
    } else if (maker.type === 'sprite') {
      if (content.kinds['pack']?.[maker.pack] === undefined) {
        throw new Error(`${name} goes in the pack "${maker.pack}", which has no record: write pack "${maker.pack}" pixels-per-metre=32 in the game's content`);
      }
      const list = packs.get(maker.pack) ?? [];
      list.push({ id, kind: maker.kind.name, key, sprite: made(() => maker.make(s.data, s.look)) });
      packs.set(maker.pack, list);
    }
  }
  const manifests: PackJson[] = [];
  for (const [id, sprites] of packs) {
    const folder = path.join(dir, id);
    if (existsSync(path.join(folder, 'pack.json')) && !out.folders.includes(folder)) throw new Error(`the pack "${id}" is artgen's: makers need a pack of their own`);
    if (!out.folders.includes(folder)) out.folders.push(folder);
    const { manifest, atlases } = packSprites(id, sprites);
    out.files.set(path.join(folder, 'pack.json'), `${JSON.stringify(manifest)}\n`);
    atlases.forEach((a, i) => out.files.set(path.join(folder, `${id}-${i}.png`), encodePng(a)));
    manifests.push(manifest as PackJson);
  }
  const source = 'the makers in content.config.ts';
  out.files.set(layerFile, artKdl(manifests, records, source).replace('after an artgen export', 'after a change to a maker, its records or the theme'));
  return out;
}

/** Whether a file on disk holds the same. PNG files are compared by their pixels, since another version of Node may pack them otherwise. */
function same(file: string, wanted: Uint8Array | string): boolean {
  if (!existsSync(file)) return false;
  const now = readFileSync(file);
  if (now.equals(Buffer.from(wanted))) return true;
  if (!file.endsWith('.png')) return false;
  try {
    const a = decodePng(now), b = decodePng(wanted as Uint8Array);
    return a.width === b.width && Buffer.from(a.data).equals(Buffer.from(b.data));
  } catch {
    return false;
  }
}

/** The files that differ from what the makers make, and those that they make no more. */
export function madeStale({ files, folders }: MadeFiles): { changed: string[]; left: string[] } {
  return {
    changed: [...files].filter(([file, wanted]) => !same(file, wanted)).map(([file]) => file),
    left: folders.filter((f) => existsSync(f)).flatMap((f) => readdirSync(f).map((name) => path.join(f, name))).filter((file) => !files.has(file)),
  };
}

/** Writes what the makers make and deletes what they make no more. Returns the paths that changed. */
export function writeMade(made: MadeFiles): string[] {
  const { changed, left } = madeStale(made);
  for (const file of changed) {
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, made.files.get(file)!);
  }
  for (const file of left) rmSync(file, { recursive: true });
  for (const f of made.folders) if (existsSync(f) && readdirSync(f).length === 0) rmSync(f, { recursive: true });
  return [...changed, ...left];
}
