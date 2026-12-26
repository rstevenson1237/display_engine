// A game's models, sprites and painted pictures as things to approve (docs/design/E26-review-page.md): what each version is, its key, and what
// changed since an approval. No files and no page here, so Node and the browser read an approval the same way.

import { canonicalJson, type SaveValue } from '../core/index.ts';
import { hashBytes } from '../procgen/gen/codec.ts';

export const ART_TYPES = ['model', 'sprite', 'picture'] as const;
export type ArtType = (typeof ART_TYPES)[number];

/** Red, green, blue and alpha for each pixel, row by row from the top left. */
export interface Pixels {
  width: number;
  height: number;
  data: Uint8ClampedArray | Uint8Array;
}

/** A picture that a game paints in code. */
export interface Picture {
  /** `<group>/<name>`, each of lower-case letters, digits and hyphens. */
  id: string;
  /** The same picture in each style, or one view called `default`. */
  views: Record<string, Pixels>;
}

/** One view of a picture, or one state and facing of a sprite. Its PNG file has the frames side by side. */
export interface ArtView {
  /** A hash of its size and pixels. Its file is `<hash>.png`. */
  hash: string;
  /** The size of one frame. */
  width: number;
  height: number;
  frames: number;
  /** Milliseconds that each frame shows, for an animation. */
  durations?: number[];
  loop?: boolean;
}

/** What an approval of a sprite or a picture keeps. */
export interface KeptViews {
  views: Record<string, ArtView>;
  /** Hashes of what else a sprite is made of, by a name for a person, such as `the normal map`. */
  parts?: Record<string, string>;
}

/** What an approval of a model from a file keeps. */
export interface KeptFile { model: string }

/** What an approval of a model that a recipe makes keeps: enough to make it again. */
export interface KeptRecipe {
  recipe: {
    /** The recipe's entry in artgen's bundle, the art direction and its hash, and the generator's number. */
    entry: unknown;
    direction: unknown;
    directionHash: string;
    generation: number;
    /** artgen's key for variant 0. */
    key: string;
    /** How many variants it is approved for. */
    variants: number;
    /** The files that hold its code. */
    module: string;
    finish?: string;
  };
}

export type KeptArt = KeptViews | KeptFile | KeptRecipe;

/** A model, sprite or picture as it is now. */
export interface ArtItem {
  type: ArtType;
  id: string;
  key: string;
  kept: KeptArt;
  /** The states its record has. A picture has none. */
  states: string[];
  /** The states that go round, for a model. */
  loops?: string[];
  /** Its height in metres, when it is known. */
  height?: number;
}

const FILE_NAME = /^[0-9a-f]{16}\.(png|glb|js)$/;

/** The files in `approved-art/` that show a version, in no special order. */
export function filesOf(kept: KeptArt): string[] {
  if ('views' in kept) return [...new Set(Object.values(kept.views).map((v) => `${v.hash}.png`))];
  if ('model' in kept) return [kept.model];
  return [kept.recipe.module, ...(kept.recipe.finish === undefined ? [] : [kept.recipe.finish])];
}

/** Hashes text and numbers the same way on every machine. */
export const hashJson = (value: unknown): string =>
  hashBytes(new TextEncoder().encode(canonicalJson(value as SaveValue)).buffer as ArrayBuffer);

/** A copy of the pixels in which every fully transparent one is zero, since nobody can see its colour. */
export function clearHidden(p: Pixels): Pixels {
  const data = new Uint8ClampedArray(p.data);
  for (let i = 0; i < data.length; i += 4) if (data[i + 3] === 0) data[i] = data[i + 1] = data[i + 2] = 0;
  return { width: p.width, height: p.height, data };
}

/** The hash of a picture's size and visible pixels. */
export function hashPixels(p: Pixels): string {
  const { data } = clearHidden(p);
  const bytes = new Uint8Array(8 + data.length);
  const size = new DataView(bytes.buffer);
  size.setUint32(0, p.width);
  size.setUint32(4, p.height);
  bytes.set(data, 8);
  return hashBytes(bytes.buffer);
}

/** The key of a version: its type, and a hash of everything the approval keeps that a player can see. */
export function artKey(type: ArtType, kept: KeptArt): string {
  const seen = 'recipe' in kept ? { key: kept.recipe.key, variants: kept.recipe.variants } : kept;
  return `${type}-${hashJson(seen)}`;
}

/** What is different between an approved version and the asset as it is now, such as `idle s` or `the model`. */
export function artChanges(now: KeptArt, approved: KeptArt): string[] {
  const differs = (a: unknown, b: unknown): boolean => canonicalJson((a ?? null) as SaveValue) !== canonicalJson((b ?? null) as SaveValue);
  if ('views' in now && 'views' in approved) {
    const parts = (a: Record<string, unknown>, b: Record<string, unknown>): string[] =>
      [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((name) => differs(a[name], b[name]));
    return [...parts(now.views, approved.views), ...parts(now.parts ?? {}, approved.parts ?? {})];
  }
  if ('recipe' in now && 'recipe' in approved) {
    const a = now.recipe, b = approved.recipe;
    const changes: string[] = [];
    if (a.directionHash !== b.directionHash) changes.push('the art direction');
    if (a.generation !== b.generation) changes.push('the generator');
    if (a.variants !== b.variants) changes.push('the number of variants');
    // The key covers the three things above and the recipe itself.
    if (a.module !== b.module || a.finish !== b.finish || changes.length === 0) changes.unshift('the recipe');
    return changes;
  }
  return ['the model'];
}

/**
 * How many pixels differ between two pictures, and a picture that marks them. Two that differ in size are compared from the top left, and
 * what only one of them has counts as different.
 */
export function diffPixels(a: Pixels, b: Pixels): { count: number; marked: Pixels } {
  const width = Math.max(a.width, b.width), height = Math.max(a.height, b.height);
  const data = new Uint8ClampedArray(width * height * 4);
  const seen = [clearHidden(a), clearHidden(b)] as const;
  const at = (p: Pixels, x: number, y: number): number => {
    if (x >= p.width || y >= p.height) return -1;
    const i = (y * p.width + x) * 4;
    return ((p.data[i]! << 24) | (p.data[i + 1]! << 16) | (p.data[i + 2]! << 8) | p.data[i + 3]!) >>> 0;
  };
  let count = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (at(seen[0], x, y) === at(seen[1], x, y)) continue;
      count++;
      data.set([230, 0, 120, 255], (y * width + x) * 4);
    }
  }
  return { count, marked: { width, height, data } };
}

/** Throws, saying where, when an approval read from a file does not hold what `KeptArt` does. */
export function checkKeptArt(type: ArtType, kept: Record<string, unknown>, where: string): void {
  const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
  const need = (ok: boolean, name: string): void => { if (!ok) throw new Error(`${where}.${name} is missing or of the wrong type`); };
  if (type !== 'model') {
    need(isObject(kept['views']), 'views');
    for (const [name, view] of Object.entries(kept['views'] as Record<string, unknown>)) {
      need(isObject(view), `views.${name}`);
      const v = view as Record<string, unknown>;
      for (const f of ['width', 'height', 'frames']) need(typeof v[f] === 'number', `views.${name}.${f}`);
      need(typeof v['hash'] === 'string', `views.${name}.hash`);
    }
  } else if ('model' in kept) need(typeof kept['model'] === 'string', 'model');
  else {
    need(isObject(kept['recipe']), 'recipe');
    const r = kept['recipe'] as Record<string, unknown>;
    for (const f of ['directionHash', 'key', 'module']) need(typeof r[f] === 'string', `recipe.${f}`);
    for (const f of ['generation', 'variants']) need(typeof r[f] === 'number', `recipe.${f}`);
    for (const f of ['entry', 'direction']) need(isObject(r[f]), `recipe.${f}`);
  }
  // The names become paths, so nothing else may pass for one.
  for (const file of filesOf(kept as unknown as KeptArt)) need(FILE_NAME.test(file), `file ${file}`);
}
