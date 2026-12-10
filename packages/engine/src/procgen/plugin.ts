// The procgen plugin for the page (E7 design note 3.4): the generators and their views, and a client part that makes
// a level's results before the sim loads it, from the cache or in background workers.

import { saveData } from '../core/index.ts';
import { Generated, levelRequests, type GenerateRequest } from '../content/index.ts';
import { type ClientPlugin, type Engine } from '../render/index.ts';
import { GenCache, type StorageLike } from './cache.ts';
import { decodeResult } from './gen/codec.ts';
import { procgenContent } from './gen/index.ts';
import { defaultWorkers, WorkerPool, type WorkerLike } from './pool.ts';
import { dungeonView, kitPieceView, terrainView } from './views.ts';

export interface ProcgenOptions {
  /** Makes one worker. Default: the engine's own entry, which serves the engine's generators. */
  worker?: () => WorkerLike;
  /** How many workers. Default: one fewer than the processor's cores, at least 1 and at most 4. */
  workers?: number;
  /** The Cache Storage cache. Default `display-engine-gen-1`. */
  cacheName?: string;
  /** Bytes kept in Cache Storage. Default 200 MB. */
  cacheLimit?: number;
  /** Cache Storage itself, or undefined to keep results in memory only. Default: the browser's. */
  storage?: StorageLike | undefined;
}

/** What the client part counts, for checks and the loading screen. */
export interface ProcgenStats {
  /** Requests a worker generated. */
  generated: number;
  /** Requests already in the store or in the memory cache. */
  memoryHits: number;
  /** Requests read from Cache Storage. */
  cacheHits: number;
  /** Requests a worker could not make; the sim makes them while loading. */
  failed: number;
  /** Milliseconds workers spent generating, summed. */
  workerMs: number;
  /** Milliseconds the page spent decoding results, summed. */
  mainMs: number;
}

export interface ProcgenClient {
  readonly cache: GenCache;
  readonly pool: WorkerPool;
  stats(): ProcgenStats;
  /** Makes a level's results and puts them in the sim's store. `engine.loadLevel` calls it. */
  prepare(level: string, progress?: (done: number, total: number) => void): Promise<void>;
}

export interface ProcgenPlugin extends ClientPlugin {
  /** The client part, once `createEngine` has made it. */
  readonly client: (engine: Engine) => ProcgenClient & { prepareLevel: ProcgenClient['prepare']; dispose(): void };
  /** The part made by the last engine, for checks. */
  readonly last: ProcgenClient | undefined;
}

/** Makes one of the engine's own workers, which serve the engine's generators and artgen recipes. */
export const defaultWorker = (): WorkerLike =>
  new Worker(new URL('./worker.ts', import.meta.url), { type: 'module', name: 'display-engine-gen' }) as unknown as WorkerLike;

/** The procgen plugin: list it in `createEngine`'s plugins. Content configs and Node tests list `procgenContent`. */
export function procgenPlugin(options: ProcgenOptions = {}): ProcgenPlugin {
  let last: ProcgenClient | undefined;
  const plugin: ProcgenPlugin = {
    ...procgenContent,
    views: [terrainView, dungeonView, kitPieceView],
    get last() { return last; },
    client(engine) {
      const cache = new GenCache({
        ...(options.cacheName === undefined ? {} : { name: options.cacheName }),
        ...(options.cacheLimit === undefined ? {} : { limit: options.cacheLimit }),
        ...('storage' in options ? { storage: options.storage } : {}),
      });
      const pool = new WorkerPool(options.worker ?? defaultWorker, options.workers ?? defaultWorkers());
      const counts: ProcgenStats = { generated: 0, memoryHits: 0, cacheHits: 0, failed: 0, workerMs: 0, mainMs: 0 };

      const one = async (r: GenerateRequest): Promise<void> => {
        const store = engine.world.resource(Generated);
        if (store.has(r.key)) { counts.memoryHits += 1; return; }
        let bytes: ArrayBuffer;
        const cached = await cache.get(r.key);
        if (cached !== undefined) {
          bytes = cached.bytes;
          if (cached.from === 'memory') counts.memoryHits += 1;
          else counts.cacheHits += 1;
        } else {
          try {
            const path = `level ${r.level}: generate "${r.generator.name}"`;
            const out = await pool.run({
              key: r.key, generator: r.generator.name, settings: saveData(r.generator.schema, r.settings, path), seed: r.seed,
            });
            bytes = out.bytes;
            counts.generated += 1;
            counts.workerMs += out.ms;
            await cache.put(r.key, bytes);
          } catch (err) {
            counts.failed += 1;
            console.warn(`level ${r.level}: generate "${r.generator.name}" (key ${r.key}) did not run in a worker, so the`
              + ` page makes it while the level loads: ${err instanceof Error ? err.message : String(err)}`);
            return;
          }
        }
        const start = performance.now();
        store.set(r.key, decodeResult(bytes));
        counts.mainMs += performance.now() - start;
      };

      const prepare = async (level: string, progress?: (done: number, total: number) => void): Promise<void> => {
        const requests = levelRequests(engine.content, engine.sim.registry, engine.world.seed, level);
        let done = 0;
        progress?.(0, requests.length);
        await Promise.all(requests.map(async (r) => {
          await one(r);
          done += 1;
          progress?.(done, requests.length);
        }));
      };

      const part = {
        cache, pool, prepare,
        prepareLevel: prepare,
        stats: () => ({ ...counts }),
        dispose: () => pool.dispose(),
      };
      last = part;
      return part;
    },
  };
  return plugin;
}
