// The rendered sounds the page holds (docs/design/E18-sound-playback.md section 3), by key. `prepare` renders them in a
// worker, or reads them from the cache, before they are needed; `get` hands one out at once, and renders it on the page
// if nobody prepared it. It owns no Web Audio: the plugin says how samples become a buffer.

import { type GenCache } from '../procgen/cache.ts';
import { type WorkerPool } from '../procgen/pool.ts';
import { channelsOf, renderSound, soundKey, type SoundRequest } from './render.ts';

/** How sounds were rendered so far, for checks. */
export interface BankStats {
  /** Sounds held now. */
  buffers: number;
  /** Sounds a worker rendered. */
  rendered: number;
  /** Sounds read from the cache. */
  cached: number;
  /** Sounds the page rendered while preparing, because a worker failed. */
  failed: number;
  /** Ids of sounds that were played before anything prepared them, so the page rendered them during play. */
  late: string[];
}

export interface BankOptions<B> {
  /** Makes what plays from samples: one array for each channel. */
  make(channels: Float32Array<ArrayBuffer>[], rate: number): B;
  pool(): WorkerPool;
  cache: GenCache;
  warn(key: string, message: string): void;
}

export class SoundBank<B> {
  readonly #options: BankOptions<B>;
  readonly #held = new Map<string, B>();
  /** Keys worth keeping: a sound that arrives after its level has gone is dropped. */
  #wanted = new Set<string>();
  #disposed = false;
  readonly #counts = { rendered: 0, cached: 0, failed: 0 };
  readonly #late: string[] = [];

  constructor(options: BankOptions<B>) { this.#options = options; }

  /** The sound, now. Renders it here when it is not held. */
  get(request: SoundRequest, key = soundKey(request)): B {
    const held = this.#held.get(key);
    if (held !== undefined) return held;
    this.#late.push(request.id);
    this.#wanted.add(key);
    return this.#hold(key, request, this.#render(request));
  }

  /** Renders every sound that is not held, or reads it from the cache. Never fails: at worst the page renders one. */
  async prepare(requests: readonly SoundRequest[], progress?: (done: number, total: number) => void): Promise<void> {
    let done = 0;
    progress?.(0, requests.length);
    await Promise.all(requests.map(async (r) => {
      await this.#prepareOne(r);
      done += 1;
      progress?.(done, requests.length);
    }));
  }

  /** Drops every sound but these. A voice that is still playing one keeps it until it ends. */
  keep(requests: readonly SoundRequest[]): void {
    this.#wanted = new Set(requests.map(soundKey));
    for (const key of [...this.#held.keys()]) if (!this.#wanted.has(key)) this.#held.delete(key);
  }

  stats(): BankStats {
    return { buffers: this.#held.size, ...this.#counts, late: [...this.#late] };
  }

  dispose(): void {
    this.#disposed = true;
    this.#held.clear();
    this.#wanted.clear();
  }

  async #prepareOne(request: SoundRequest): Promise<void> {
    const key = soundKey(request);
    if (this.#held.has(key)) return;
    this.#wanted.add(key);
    const { cache, pool, warn } = this.#options;
    const cached = await cache.get(key);
    if (cached !== undefined) {
      this.#counts.cached += 1;
      this.#arrive(key, request, new Float32Array(cached.bytes));
      return;
    }
    try {
      const { bytes } = await pool().run({ kind: 'sound', key, sound: request });
      this.#counts.rendered += 1;
      // The cache keeps copies, and nothing waits for it.
      void cache.put(key, bytes);
      this.#arrive(key, request, new Float32Array(bytes));
    } catch (err) {
      if (this.#disposed) return;
      this.#counts.failed += 1;
      warn('audio:worker', `audio: ${request.type} "${request.id}" did not render in a worker, so the page renders it:`
        + ` ${err instanceof Error ? err.message : String(err)}`);
      this.#arrive(key, request, this.#render(request));
    }
  }

  /** Renders on the page. A request that cannot be made becomes silence, and one warning names it. */
  #render(request: SoundRequest): Float32Array<ArrayBuffer> {
    try {
      return renderSound(request);
    } catch (err) {
      this.#options.warn(`audio:${request.type}:${request.id}`, `audio: ${request.type} "${request.id}" cannot be made, so it is`
        + ` silent: ${err instanceof Error ? err.message : String(err)}`);
      return new Float32Array(channelsOf(request));
    }
  }

  #arrive(key: string, request: SoundRequest, samples: Float32Array<ArrayBuffer>): void {
    if (this.#disposed || !this.#wanted.has(key) || this.#held.has(key)) return;
    this.#hold(key, request, samples);
  }

  #hold(key: string, request: SoundRequest, samples: Float32Array<ArrayBuffer>): B {
    const n = channelsOf(request);
    const length = samples.length / n;
    const channels = Array.from({ length: n }, (_, i) => samples.subarray(i * length, (i + 1) * length));
    const sound = this.#options.make(channels, request.rate);
    this.#held.set(key, sound);
    return sound;
  }
}
