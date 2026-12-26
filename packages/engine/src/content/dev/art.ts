// A game's models, sprites and painted pictures, read in Node for the review page and `content:check` (docs/design/E26-review-page.md): what
// each is now, and the files that show it.

import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { exportDirOf } from '../../artgen/dev/node.ts';
import { loadData, type SaveValue } from '../../core/index.ts';
import { hashBytes } from '../../procgen/gen/codec.ts';
import { type RecipeBundle } from '../../artgen/generated.ts';
import {
  artKey, clearHidden, hashJson, hashPixels, type ArtItem, type ArtView, type KeptArt, type KeptRecipe, type Picture, type Pixels,
} from '../../review/art.ts';
import { assetSources, pictureProblems, type PictureMaker } from '../../makers/index.ts';
import { ModelKind, SpriteKind } from '../../scene/index.ts';
import { type PackAsset, type PackManifest } from '../../sprites/types.ts';
import { type CompiledContent } from '../kinds.ts';
import { loadContent } from '../plugin.ts';
import { type ContentConfig, type PaintPictures } from './node.ts';
import { decodePng, encodePng } from './png.ts';

/** A game's art as it is now. */
export interface GameArt {
  items: ArtItem[];
  /** Records with nothing to review behind them yet, and why. */
  absent: { type: 'model' | 'sprite'; id: string; why: string }[];
  /** Makes each file that the items name. PNG files are written only when somebody asks. */
  files: Map<string, () => Uint8Array>;
}

/** Imports the module that a config names, given its absolute path. The development server passes its own, which follows edits. */
export type ImportModule = (file: string) => Promise<Record<string, unknown>>;

const message = (err: unknown): string => (err instanceof Error ? err.message : String(err));
const hashFile = (bytes: Uint8Array): string => hashBytes(new Uint8Array(bytes).buffer);

/** Every model, sprite and painted picture of a game. Throws, naming the picture, when the game's painter fails. */
export async function readArt(gameDir: string, config: ContentConfig, content: CompiledContent, importModule: ImportModule): Promise<GameArt> {
  const art: GameArt = { items: [], absent: [], files: new Map() };
  const dir = config.art !== undefined ? exportDirOf(gameDir, config.art) : path.resolve(gameDir, config.assets ?? 'public/assets');
  await readModels(dir, content, art);
  readSprites(dir, content, art);
  const pictures = paintMade(config, content);
  if (config.pictures !== undefined) pictures.push(...await paintPictures(path.resolve(gameDir, config.pictures), content, importModule));
  addPictures(pictures, art);
  return art;
}

function add(art: GameArt, item: Omit<ArtItem, 'key'>): void {
  art.items.push({ ...item, key: artKey(item.type, item.kept) });
}

/** Every record of a kind, in id order. */
function records(content: CompiledContent, kind: string): [string, Record<string, SaveValue>][] {
  return Object.entries(content.kinds[kind] ?? {}).sort(([a], [b]) => (a < b ? -1 : 1)) as [string, Record<string, SaveValue>][];
}

async function readModels(dir: string, content: CompiledContent, art: GameArt): Promise<void> {
  const recipes = path.join(dir, 'recipes');
  const bundleFile = path.join(recipes, 'recipes.json');
  const bundle = existsSync(bundleFile) ? JSON.parse(readFileSync(bundleFile, 'utf8')) as RecipeBundle : undefined;
  for (const [id, json] of records(content, ModelKind.name)) {
    const record = loadData(ModelKind.schema, json, `model ${id}`);
    const shared = { type: 'model' as const, id, states: record.clips.map((c) => c.state), loops: record.clips.filter((c) => c.loop).map((c) => c.state), height: record.height };
    try {
      let kept: KeptArt;
      if (record.file !== '') {
        const file = path.join(dir, 'models', record.file);
        if (!existsSync(file)) throw new Error('its file is not there');
        const bytes = readFileSync(file);
        const name = `${hashFile(bytes)}.glb`;
        art.files.set(name, () => bytes);
        kept = { model: name };
      } else if (bundle?.recipes[id] !== undefined) kept = await recipeOf(recipes, bundle, id, art);
      else throw new Error('it has no file and no recipe');
      add(art, { ...shared, kept });
    } catch (err) {
      art.absent.push({ type: 'model', id, why: message(err) });
    }
  }
}

async function recipeOf(dir: string, bundle: RecipeBundle, id: string, art: GameArt): Promise<KeptRecipe> {
  const lib = await import('artgen-generate/models');
  const entry = bundle.recipes[id]!;
  const keep = (file: string): string => {
    const bytes = readFileSync(path.join(dir, file));
    const name = `${hashFile(bytes)}.js`;
    art.files.set(name, () => bytes);
    return name;
  };
  const key = lib.requestKey(entry as unknown as Parameters<typeof lib.requestKey>[0], bundle.directionHash, 'model');
  return {
    recipe: {
      entry, direction: bundle.direction, directionHash: bundle.directionHash, generation: lib.GENERATION, key,
      variants: (entry['vary'] as { variants?: number } | undefined)?.variants ?? 0,
      module: keep(entry.module), ...(entry.finish === undefined ? {} : { finish: keep(entry.finish) }),
    },
  };
}

/** The part of an atlas that one frame covers, clear where it reaches past the atlas's edge. */
function copyInto(to: Pixels, toX: number, from: Pixels, x: number, y: number, w: number, h: number): void {
  for (let row = 0; row < h && y + row < from.height; row++) {
    const start = ((y + row) * from.width + x) * 4;
    to.data.set(from.data.subarray(start, start + Math.min(w, from.width - x) * 4), (row * to.width + toX) * 4);
  }
}

/** Frames as one picture, side by side. */
function strip(atlases: readonly Pixels[], frames: PackAsset['frames']): { pixels: Pixels; width: number; height: number } {
  const width = Math.max(...frames.map((f) => f[3])), height = Math.max(...frames.map((f) => f[4]));
  const pixels: Pixels = { width: width * frames.length, height, data: new Uint8ClampedArray(width * frames.length * height * 4) };
  frames.forEach(([atlas, x, y, w, h], i) => copyInto(pixels, i * width, atlases[atlas]!, x, y, w, h));
  return { pixels, width, height };
}

function keepPixels(art: GameArt, pixels: Pixels): string {
  const hash = hashPixels(pixels);
  art.files.set(`${hash}.png`, () => encodePng(clearHidden(pixels)));
  return hash;
}

function readSprites(dir: string, content: CompiledContent, art: GameArt): void {
  const packs = new Map<string, { manifest: PackManifest; atlases: Pixels[]; normals: Pixels[] } | string>();
  const packOf = (id: string): Exclude<ReturnType<typeof packs.get>, undefined> => {
    let pack = packs.get(id);
    if (pack !== undefined) return pack;
    try {
      const file = path.join(dir, id, 'pack.json');
      if (!existsSync(file)) throw new Error(`its pack "${id}" is not there`);
      const manifest = JSON.parse(readFileSync(file, 'utf8')) as PackManifest;
      const read = (names: readonly string[]): Pixels[] => names.map((n) => decodePng(readFileSync(path.join(dir, id, n))));
      pack = { manifest, atlases: read(manifest.atlases), normals: read(manifest.normals ?? []) };
    } catch (err) {
      pack = message(err);
    }
    packs.set(id, pack);
    return pack;
  };
  for (const [id, json] of records(content, SpriteKind.name)) {
    const record = loadData(SpriteKind.schema, json, `sprite ${id}`);
    const pack = packOf(record.pack);
    const asset = typeof pack === 'string' ? undefined : pack.manifest.assets[id];
    if (typeof pack === 'string' || asset === undefined || asset.placeholder === true) {
      const why = typeof pack === 'string' ? pack : asset === undefined ? `its pack "${record.pack}" does not have it` : 'its pack has only a placeholder';
      art.absent.push({ type: 'sprite', id, why });
      continue;
    }
    const views: Record<string, ArtView> = {};
    const normals: string[] = [];
    // A frame's last three numbers are its state, its place in the state and its variant; before them is its facing.
    const variants = [...new Set(asset.frames.map((f) => f[8]))];
    for (const variant of variants) {
      for (const [state, def] of Object.entries(asset.states)) {
        asset.facings.forEach((facing, n) => {
          const frames = asset.frames.filter((f) => f[8] === variant && f[6] === state && f[5] === n).sort((a, b) => a[7] - b[7]);
          if (frames.length === 0) return;
          const { pixels, width, height } = strip(pack.atlases, frames);
          const sub = def.sub ?? 1;
          const durations = frames.map((_, i) => (def.durations?.[Math.floor(i / sub)] ?? 1000 / def.fps) / sub);
          const name = [state, ...(asset.facings.length > 1 ? [facing] : []), ...(variant > 0 ? [asset.variants[variant] ?? `variant ${variant}`] : [])].join(' ');
          views[name] = { hash: keepPixels(art, pixels), width, height, frames: frames.length, ...(frames.length > 1 ? { durations, loop: def.loop } : {}) };
          if (asset.normals === true && pack.normals.length > 0) normals.push(`${name} ${hashPixels(strip(pack.normals, frames).pixels)}`);
        });
      }
    }
    const parts = {
      ...(normals.length > 0 ? { 'the normal map': hashJson(normals) } : {}),
      ...(asset.swaps === undefined ? {} : { 'the colour variants': hashJson(asset.swaps) }),
    };
    add(art, { type: 'sprite', id, states: Object.keys(asset.states), kept: { views, ...(Object.keys(parts).length > 0 ? { parts } : {}) } });
  }
}

const PICTURE_ID = /^[a-z0-9-]+\/[a-z0-9-]+$/;

/** What is wrong with a painted picture, or undefined. The game's own code made it, so nothing about it is sure. */
function pictureProblem(p: Picture): string | undefined {
  if (!PICTURE_ID.test(p.id)) return 'its id is not `<group>/<name>` in lower-case letters, digits and hyphens';
  return pictureProblems(p)[0];
}

/** What the game's picture makers paint, one picture for each of their records. */
function paintMade(config: ContentConfig, content: CompiledContent): Picture[] {
  const makers = (config.makers ?? []).filter((m): m is PictureMaker => m.type === 'picture');
  return assetSources(makers, loadContent(content)).map(({ maker, id, data, look }) => {
    try {
      return { id, views: { ...maker.make(data, look).views } };
    } catch (err) {
      throw new Error(`picture "${id}" could not be painted: ${message(err)}`);
    }
  });
}

async function paintPictures(file: string, content: CompiledContent, importModule: ImportModule): Promise<Picture[]> {
  const paint = (await importModule(file))['default'] as PaintPictures | undefined;
  if (typeof paint !== 'function') throw new Error(`${path.basename(file)} has no default export made with definePictures`);
  try {
    return await paint(loadContent(content));
  } catch (err) {
    throw new Error(`${path.basename(file)} could not paint: ${message(err)}`);
  }
}

function addPictures(pictures: readonly Picture[], art: GameArt): void {
  const seen = new Set<string>();
  for (const p of [...pictures].sort((a, b) => (a.id < b.id ? -1 : 1))) {
    const problem = seen.has(p.id) ? 'another picture has the same id' : pictureProblem(p);
    if (problem !== undefined) throw new Error(`picture "${p.id}": ${problem}`);
    seen.add(p.id);
    const views = Object.fromEntries(Object.entries(p.views).map(([name, v]): [string, ArtView] =>
      [name, { hash: keepPixels(art, v), width: v.width, height: v.height, frames: 1 }]));
    add(art, { type: 'picture', id: p.id, states: Object.keys(p.views), kept: { views } });
  }
}
