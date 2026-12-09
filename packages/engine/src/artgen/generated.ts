// Models generated from artgen recipes while a level loads (E7 design note 9, artgen generation design 7). A
// `bake="load"` model is an asset like any other, `model-gen:<recipe>/<variant>`, with `?<param>=<value>` for each
// override. Its loader works out artgen's request key, reads the cache, or sends the recipe to a background worker,
// then parses the `.glb` it gets back. The sim never sees any of it: the variant only changes what is drawn.

import { Texture, type SkinnedMesh } from 'three';
import { GLTFLoader, type GLTF, type GLTFParser } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { Origin, Parent, type Entity, type World } from '../core/index.ts';
import { type Content } from '../content/index.ts';
import { ArtModel, ModelKind } from '../scene/index.ts';
import { type AssetStore, type Loaded } from '../assets/index.ts';
import { GenCache, type StorageLike } from '../procgen/cache.ts';
import { hashBytes } from '../procgen/gen/codec.ts';
import { defaultWorkers, WorkerPool, type WorkerLike } from '../procgen/pool.ts';
import { defaultWorker } from '../procgen/plugin.ts';
import { disposeTree, type LoadedModel } from './loaders.ts';

/** The asset kind of a generated model. */
export const GENERATED_MODEL = 'model-gen';

/** What to generate: the recipe (the model's id), the variant and the overrides of `open` parameters. */
export interface ModelRequest {
  model: string;
  variant: number;
  params: Record<string, number>;
}

/** The asset key of a generated model. The same request always gives the same key. */
export function generatedModelKey(r: ModelRequest): string {
  const names = Object.keys(r.params).sort();
  const query = names.map((n) => `${encodeURIComponent(n)}=${r.params[n]}`).join('&');
  return `${GENERATED_MODEL}:${r.model}/${r.variant}${query === '' ? '' : `?${query}`}`;
}

/** The request in a generated model's asset id (the key without `model-gen:`). */
export function parseGeneratedId(id: string): ModelRequest {
  const q = id.indexOf('?');
  const path = q < 0 ? id : id.slice(0, q);
  const slash = path.lastIndexOf('/');
  const params: Record<string, number> = {};
  if (q >= 0) {
    for (const pair of id.slice(q + 1).split('&')) {
      const [name, value] = pair.split('=') as [string, string];
      params[decodeURIComponent(name)] = Number(value);
    }
  }
  return { model: path.slice(0, slash), variant: Number(path.slice(slash + 1)), params };
}

/**
 * The variant an entity draws (artgen generation design 7.1): `1 + (seed mod variants)` when the model varies and the
 * recipe is approved for variants, otherwise 0.
 */
export function variantOf(vary: boolean, variants: number, seed: number): number {
  return vary && variants > 0 ? 1 + ((seed >>> 0) % variants) : 0;
}

/** The entity's seed: its own `Origin`, or the nearest parent's, so a prefab's child varies with its root. */
export function seedOf(world: World, e: Entity): number {
  for (let at = e, depth = 0; at !== 0 && depth <= world.count; depth++) {
    const origin = world.get(at, Origin);
    if (origin !== undefined) return origin.seed >>> 0;
    at = world.get(at, Parent)?.entity ?? 0;
  }
  return 0;
}

function paramsOf(list: readonly { name: string; value: number }[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const p of list) out[p.name] = p.value;
  return out;
}

/** The request of an entity's `bake="load"` model, or undefined when it draws the exported file. */
export function modelRequestOf(world: World, e: Entity, content: Content): ModelRequest | undefined {
  const data = world.get(e, ArtModel);
  if (data === undefined || data.bake !== 'load') return undefined;
  const variants = content.has(ModelKind, data.model) ? content.get(ModelKind, data.model).variants : 0;
  return { model: data.model, variant: variantOf(data.vary, variants, seedOf(world, e)), params: paramsOf(data.params) };
}

/**
 * The request of a prefab's `bake="load"` model when it does not depend on the entity, which is when it does not vary.
 * The host preloads these with the level; a varied model is preloaded once the sim has made its entity.
 */
export function prefabModelRequest(
  data: { model: string; bake: string; vary: boolean; params: readonly { name: string; value: number }[] }, content: Content,
): ModelRequest | undefined {
  if (data.bake !== 'load') return undefined;
  const variants = content.has(ModelKind, data.model) ? content.get(ModelKind, data.model).variants : 0;
  if (data.vary && variants > 0) return undefined;
  return { model: data.model, variant: 0, params: paramsOf(data.params) };
}

/** artgen's recipe bundle, `<asset base>recipes/recipes.json`, as `artgen export --recipes` writes it. */
export interface RecipeBundle {
  format: number;
  generation: number;
  direction: unknown;
  directionHash: string;
  recipes: Record<string, { module: string; finish?: string; [field: string]: unknown }>;
}

/** Options for generating models at load time: `artgenPlugin({ ... })`. */
export interface GenerationOptions {
  /** A function giving the worker pool to share, such as the procgen plugin's. Default: a pool of the artgen plugin's own. */
  pool?: () => WorkerPool | undefined;
  /** Makes one worker for the artgen plugin's own pool. Default: the engine's worker, which serves recipes. */
  worker?: () => WorkerLike;
  /** How many workers in its own pool. Default: one fewer than the cores, 1 to 4. */
  workers?: number;
  /** The Cache Storage cache. Default `display-engine-art-<the bundle's generation>`. */
  cacheName?: string;
  /** Bytes kept in Cache Storage. Default 200 MB. */
  cacheLimit?: number;
  /** Cache Storage itself, or undefined to keep models in memory only. Default: the browser's. */
  storage?: StorageLike | undefined;
  /**
   * Development only (artgen handoff D4): a request beyond a recipe's approval warns instead of failing. A release build
   * must leave it off: pass `import.meta.env.DEV`.
   */
  unreviewed?: boolean;
}

/** What generation counted, for checks and the loading screen. */
export interface GenerationStats {
  /** Models a worker generated. */
  generated: number;
  /** Models read from the memory cache. */
  memoryHits: number;
  /** Models read from Cache Storage. */
  cacheHits: number;
  /** Requests that failed: refused by the library, or a worker that failed. Each draws a placeholder. */
  failed: number;
  /** Milliseconds workers spent generating, summed. */
  workerMs: number;
  /** Milliseconds the page spent parsing models, summed. */
  mainMs: number;
}

type ArtgenModels = typeof import('artgen-generate/models');

interface ParserInside {
  json: { images: { bufferView?: number; mimeType?: string }[] };
  sourceCache: Record<number, Promise<Texture> | undefined>;
  loadImageSource(sourceIndex: number, loader: unknown): Promise<Texture>;
}

/**
 * A GLTFLoader plugin that decodes a model's embedded images with `createImageBitmap` straight from their bytes. The
 * loader's own path makes a blob URL and fetches it for each image, and in Chromium those two calls cost the page more
 * than the rest of parsing a generated model. The texture is the same: an `ImageBitmap`, no premultiplied alpha and
 * no colour space conversion, as three.js's `ImageBitmapLoader` makes it.
 */
function decodeImagesDirectly(parser: GLTFParser): { name: string } {
  const p = parser as unknown as ParserInside;
  const original = p.loadImageSource.bind(p);
  p.loadImageSource = (index, loader) => {
    const image = p.json.images[index];
    if (image?.bufferView === undefined || p.sourceCache[index] !== undefined || typeof createImageBitmap === 'undefined') {
      return original(index, loader);
    }
    const promise = (parser.getDependency('bufferView', image.bufferView) as Promise<ArrayBuffer>)
      .then((view) => createImageBitmap(new Blob([view], { type: image.mimeType ?? 'image/png' }),
        { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }))
      .then((bitmap) => {
        const texture = new Texture(bitmap);
        texture.needsUpdate = true;
        texture.userData['mimeType'] = image.mimeType;
        return texture;
      });
    p.sourceCache[index] = promise;
    return promise;
  };
  return { name: 'display-engine-decode-images' };
}

/** Generates the `model-gen` assets of one engine. The artgen plugin makes one per engine. */
export class ModelGenerator {
  readonly #base: string;
  readonly #options: GenerationOptions;
  readonly #store: () => AssetStore | undefined;
  #bundle: Promise<RecipeBundle> | undefined;
  #lib: Promise<ArtgenModels> | undefined;
  #cache: GenCache | undefined;
  #ownPool: WorkerPool | undefined;
  #parsing: Promise<void> = Promise.resolve();
  readonly #failed = new Map<string, string>();
  readonly #results = new Map<string, { key: string; hash: string }>();
  readonly #counts: GenerationStats = { generated: 0, memoryHits: 0, cacheHits: 0, failed: 0, workerMs: 0, mainMs: 0 };

  constructor(base: string, options: GenerationOptions, store: () => AssetStore | undefined) {
    this.#base = base;
    this.#options = options;
    this.#store = store;
  }

  stats(): GenerationStats {
    return { ...this.#counts };
  }

  /** Each generated model's artgen key and the hash of its `.glb` bytes, by asset id. For checks. */
  results(): Record<string, { key: string; hash: string }> {
    return Object.fromEntries(this.#results);
  }

  /** The `model-gen` loader. A request that failed once fails again at once: there is no retry in a session. */
  async load(id: string): Promise<Loaded<LoadedModel>> {
    const known = this.#failed.get(id);
    if (known !== undefined) throw new Error(known);
    try {
      return await this.#load(id);
    } catch (err) {
      const why = err instanceof Error ? err.message : String(err);
      this.#failed.set(id, why);
      this.#counts.failed += 1;
      throw err;
    }
  }

  dispose(): void {
    this.#ownPool?.dispose();
    this.#ownPool = undefined;
  }

  async #load(id: string): Promise<Loaded<LoadedModel>> {
    const r = parseGeneratedId(id);
    const [bundle, lib] = await Promise.all([this.#readBundle(), this.#lib ??= import('artgen-generate/models')]);
    const entry = bundle.recipes[r.model];
    if (entry === undefined) throw new Error(`the recipe bundle has no recipe "${r.model}"`);
    if (bundle.generation !== lib.GENERATION) {
      this.#store()?.warnOnce('model-gen:generation', `the recipe bundle is from artgen generation ${bundle.generation}`
        + ` and the library is generation ${lib.GENERATION}: export the recipes again`);
    }
    const request = { variant: r.variant, ...(Object.keys(r.params).length > 0 ? { params: r.params } : {}) };
    const options = this.#options.unreviewed === true ? { unreviewed: true } : {};
    type Entry = Parameters<ArtgenModels['requestKey']>[0];
    const key = lib.requestKey(entry as unknown as Entry, bundle.directionHash, 'model', request, options);
    this.#cache ??= new GenCache({
      name: this.#options.cacheName ?? `display-engine-art-${bundle.generation}`,
      ...(this.#options.cacheLimit === undefined ? {} : { limit: this.#options.cacheLimit }),
      ...('storage' in this.#options ? { storage: this.#options.storage } : {}),
    });
    let bytes: ArrayBuffer;
    const cached = await this.#cache.get(key);
    if (cached !== undefined) {
      bytes = cached.bytes;
      if (cached.from === 'memory') this.#counts.memoryHits += 1;
      else this.#counts.cacheHits += 1;
    } else {
      const root = new URL(`${this.#base}recipes/`, (globalThis as { location?: { href: string } }).location?.href);
      const out = await this.#pool().run({
        kind: 'recipe', key, entry, direction: bundle.direction,
        module: new URL(entry.module, root).href,
        ...(entry.finish === undefined ? {} : { finish: new URL(entry.finish, root).href }),
        request, options,
      });
      for (const w of out.warnings ?? []) this.#store()?.warnOnce(`${id}:${w}`, `model ${r.model} variant ${r.variant}: ${w}`);
      bytes = out.bytes;
      this.#counts.generated += 1;
      this.#counts.workerMs += out.ms;
      await this.#cache.put(key, bytes);
    }
    this.#results.set(id, { key, hash: hashBytes(bytes) });
    const gltf = await this.#parse(bytes);
    let rigged = false;
    gltf.scene.traverse((o) => { if ((o as SkinnedMesh).isSkinnedMesh) rigged = true; });
    const value: LoadedModel = { scene: gltf.scene, animations: gltf.animations, userData: gltf.userData ?? {}, rigged };
    return { value, dispose: () => disposeTree(gltf.scene) };
  }

  /**
   * Parses one model at a time, each in a task of its own (artgen generation design 7.3 step 4): results that arrive
   * together would otherwise parse back to back in one task and hold up a frame.
   */
  #parse(bytes: ArrayBuffer): Promise<GLTF> {
    const next = this.#parsing.then(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
      const start = performance.now();
      try {
        return await new GLTFLoader().register(decodeImagesDirectly).parseAsync(bytes, '');
      } finally {
        this.#counts.mainMs += performance.now() - start;
      }
    });
    this.#parsing = next.then(() => {}, () => {});
    return next;
  }

  #readBundle(): Promise<RecipeBundle> {
    this.#bundle ??= (async () => {
      const url = `${this.#base}recipes/recipes.json`;
      const res = await fetch(url);
      if (!res.ok) throw new Error(`no recipe bundle at ${url} (${res.status}): run artgen export --recipes`);
      const bundle = await res.json() as RecipeBundle;
      if (bundle.format !== 1) throw new Error(`the recipe bundle at ${url} has format ${bundle.format}; this engine reads 1`);
      return bundle;
    })();
    return this.#bundle;
  }

  #pool(): WorkerPool {
    const shared = this.#options.pool?.();
    if (shared !== undefined) return shared;
    this.#ownPool ??= new WorkerPool(this.#options.worker ?? defaultWorker, this.#options.workers ?? defaultWorkers());
    return this.#ownPool;
  }
}
