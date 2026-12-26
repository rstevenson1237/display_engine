// Reading content folders and writing the generated files, in Node. Shared by `npm run content:check` and
// `content:build` (cli.ts) and the Vite plugin (vite.ts). Not for the browser.

import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { type Plugin } from '../../core/index.ts';
import { compileContent, contentJson, contentTs, type CompileResult, type ContentLayer } from '../compile.ts';
import { type DataFiles } from '../scene.ts';
import { contentReference } from '../reference.ts';
import { type Picture, type Pixels } from '../../review/art.ts';
import { type Content } from '../store.ts';
import { makersPlugin, type Maker } from '../../makers/index.ts';

export type { Picture, Pixels };

/**
 * The engine's own content layer: render settings and other engine tuning numbers in KDL. A game that draws lists it
 * first: `layers: [ENGINE_CONTENT, 'content']`.
 */
export const ENGINE_CONTENT = fileURLToPath(new URL('../../../content', import.meta.url));

/**
 * The engine's starter sounds (docs/design/E9-audio.md section 4): generated cues a game plays or replaces by id. A
 * game that lists `audioContent` among its plugins may list this layer after `ENGINE_CONTENT`.
 */
export const AUDIO_CONTENT = fileURLToPath(new URL('../../../content-audio', import.meta.url));

/**
 * The prefab library (docs/design/E12-levels-from-maps.md section 2.3): `solid`, `trigger`, `door`, `door-locked`,
 * `kit-door`, `kit-door-locked`, `exit`, `marker` and `waves`. A game that lists `kitCommonContent` may list this layer after
 * `ENGINE_CONTENT`.
 */
export const KIT_COMMON_CONTENT = fileURLToPath(new URL('../../../content-kit-common', import.meta.url));

/**
 * The first-person kit's defaults (kit review, 2026-12-10): the `play` and `menu` input contexts, every action
 * `fpsControls` reads by its default name, the menu actions, and the `eyes` rig. Needs `inputContent`, `scenePlugin`
 * and `kitFpsContent`. A game lists it after `ENGINE_CONTENT` and replaces any record by id.
 */
export const KIT_FPS_CONTENT = fileURLToPath(new URL('../../../content-kit-fps', import.meta.url));

/** The third-person kit's defaults: as `KIT_FPS_CONTENT`, for `tpsControls`, with the `follow` rig. */
export const KIT_TPS_CONTENT = fileURLToPath(new URL('../../../content-kit-tps', import.meta.url));

/**
 * The strategy kit's defaults: as `KIT_FPS_CONTENT`, for `rtsControls`, with the `overview` rig and the "default"
 * `rts-settings`, `rts-controls` and `rts-view`.
 */
export const KIT_RTS_CONTENT = fileURLToPath(new URL('../../../content-kit-rts', import.meta.url));

/** A game's content set-up: its `content.config.ts` exports one of these as default. */
export interface ContentConfig {
  /** The game's name, for the generated reference. */
  title: string;
  /** Content folders in layer order, relative to the game folder: engine, kits, then the game's own. */
  layers: string[];
  /** The game's plugins: every component, kind, event, action, block and generator its content may name. */
  plugins: Plugin[];
  /** Where `content.gen.json` and `content.gen.ts` go, relative to the game folder. Default `src`. */
  out?: string;
  /**
   * For games with artgen art: where artgen's export is and where `npm run art:sync` writes the generated art layer
   * (docs/design/E3-render-and-art.md section 8.2). List that layer, `art.gen` by default, last in `layers`.
   */
  art?: { exportDir?: string; layer?: string };
  /**
   * The folder the page serves as its asset base, relative to the game folder (default `public/assets`). Data files
   * that content names, such as a glTF scene, are looked up here after the layer folders (E12 design note 2.1).
   */
  assets?: string;
  /**
   * The module that paints the game's pictures in code, relative to the game folder, such as `./src/pictures.ts`. Its default export is made with
   * `definePictures`. The review page shows them (docs/design/E26-review-page.md section 5).
   */
  pictures?: string;
  /**
   * What makes the game's models, sprites and pictures from their records (docs/design/E27-asset-contracts.md). Their kinds join
   * `plugins` by themselves. `npm run art:sync` and the development server write what they make into the asset folder, and its records into the art layer.
   */
  makers?: readonly Maker[];
  /**
   * Also build the review page (docs/design/E26-review-page.md) into the site, at `review/`, so that people can see, hear and approve the
   * game's assets with no development server. Default false.
   */
  review?: boolean;
  /** The name `review` had while the page covered only sound. It means the same. */
  listen?: boolean;
}

/** Paints every picture that a game makes in code. */
export type PaintPictures = (content: Content) => Picture[] | Promise<Picture[]>;

/**
 * Type help for the module that `pictures` names in `content.config.ts`. It runs in Node, so it can use no canvas and no other part of a page.
 *
 *   export default definePictures((content) => [{ id: 'items/key', views: { default: paintKey(content) } }]);
 */
export function definePictures(paint: PaintPictures): PaintPictures {
  return paint;
}

/** Type help for `content.config.ts`. */
export function defineContentConfig(config: ContentConfig): ContentConfig {
  return { ...config, plugins: pluginsOf(config) };
}

function kdlFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).sort().flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return kdlFiles(full);
    return name.endsWith('.kdl') ? [full] : [];
  });
}

/** Reads every `.kdl` file of each layer folder, naming files relative to `base`. */
export function readLayers(gameDir: string, layers: readonly string[], base = gameDir): ContentLayer[] {
  return layers.map((layer) => ({
    name: layer,
    files: kdlFiles(path.resolve(gameDir, layer)).map((full) => ({
      path: path.relative(base, full).split(path.sep).join('/'),
      text: readFileSync(full, 'utf8'),
    })),
  }));
}

/**
 * Data files for a game's content: each layer folder, last first, then the asset folder. Paths are relative to the
 * folder that holds them, and may not climb out of it.
 */
export function dataFiles(gameDir: string, config: Pick<ContentConfig, 'layers' | 'assets'>, base = gameDir): DataFiles {
  const dirs = [...config.layers].reverse().map((l) => path.resolve(gameDir, l));
  dirs.push(path.resolve(gameDir, config.assets ?? 'public/assets'));
  return {
    read(file) {
      if (path.isAbsolute(file) || file.split(/[\\/]/).includes('..')) return undefined;
      for (const dir of dirs) {
        const full = path.join(dir, file);
        if (existsSync(full) && statSync(full).isFile()) return new Uint8Array(readFileSync(full));
      }
      return undefined;
    },
    searched: dirs.map((d) => path.relative(base, d).split(path.sep).join('/') || '.'),
  };
}

/**
 * Where a game's content-reference.md links for the data contract: the relative path for an example in the engine
 * repo, the engine repo on GitHub for a game repo (E17).
 */
export function contractLinkOf(gameDir: string): string {
  const relative = '../../docs/design/E1-E2-data-contract.md';
  return existsSync(path.resolve(gameDir, relative))
    ? relative
    : 'https://github.com/rstevenson1237/display_engine/blob/main/docs/design/E1-E2-data-contract.md';
}

/** The files a successful compile produces, by path. */
export function outputsOf(gameDir: string, config: ContentConfig, result: CompileResult): Map<string, string> {
  const contractLink = contractLinkOf(gameDir);
  const out = new Map<string, string>();
  if (result.content === undefined) return out;
  const dir = path.resolve(gameDir, config.out ?? 'src');
  out.set(path.join(dir, 'content.gen.json'), contentJson(result.content));
  out.set(path.join(dir, 'content.gen.ts'), contentTs(result.content));
  out.set(path.join(gameDir, 'content-reference.md'),
    contentReference(result.registry, config.title).replace('(design/E1-E2-data-contract.md)', `(${contractLink})`));
  return out;
}

/** The game's plugins, and one with the makers' kinds that none of them registers. */
export function pluginsOf(config: ContentConfig): Plugin[] {
  const known = new Set(config.plugins.flatMap((p) => p.kinds ?? []));
  const { kinds = [], ...rest } = makersPlugin(config.makers ?? []);
  const missing = kinds.filter((k) => !known.has(k));
  return missing.length === 0 ? config.plugins : [...config.plugins, { ...rest, kinds: missing }];
}

/**
 * Compiles a game's content. `base` is where error paths start. A layer whose folder does not exist counts as empty, with a
 * warning.
 */
export function compileGame(gameDir: string, config: ContentConfig, base = gameDir): CompileResult {
  const result = compileContent(readLayers(gameDir, config.layers, base), pluginsOf(config), { files: dataFiles(gameDir, config, base) });
  const file = path.relative(base, path.join(gameDir, 'content.config.ts')).split(path.sep).join('/');
  const missing = config.layers.filter((l) => !existsSync(path.resolve(gameDir, l)))
    .map((l) => ({ file, line: 1, column: 1, message: `the layer "${l}" is not a folder, so nothing is read from it` }));
  return missing.length === 0 ? result : { ...result, warnings: [...missing, ...result.warnings] };
}

/** Writes the files that differ from what is on disk. Returns the paths written. */
export function writeChanged(files: ReadonlyMap<string, string>): string[] {
  const written: string[] = [];
  for (const [file, text] of files) {
    if (existsSync(file) && readFileSync(file, 'utf8') === text) continue;
    writeFileSync(file, text);
    written.push(file);
  }
  return written;
}

/** The files whose content on disk differs from `files`. */
export function staleFiles(files: ReadonlyMap<string, string>): string[] {
  return [...files].filter(([file, text]) => !existsSync(file) || readFileSync(file, 'utf8') !== text).map(([f]) => f);
}
