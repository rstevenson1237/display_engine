// The worker pool (E7 design note 3.4): generator requests run in background module workers, so the page stays
// responsive while a level's world is made. Identical keys run once; results come back as transferred bytes.

import { type SaveValue } from '../core/index.ts';
import { type SoundRequest } from '../audio/render.ts';

/** A job for a worker: which generator, its settings as saved data, the seed, and the key. */
export interface GeneratorJob {
  kind?: 'generator';
  key: string;
  generator: string;
  settings: SaveValue;
  seed: number;
}

/**
 * A model from an artgen recipe (E7 design note 9): the recipe's bundle entry and art direction, the absolute URLs of
 * its modules, and the request. The key is `artgen-generate`'s `requestKey`; the worker refuses a result whose key
 * differs. The reply's bytes are the `.glb`.
 */
export interface RecipeJob {
  kind: 'recipe';
  key: string;
  entry: unknown;
  direction: unknown;
  module: string;
  finish?: string;
  request: { variant: number; params?: Record<string, number> };
  options: Record<string, unknown>;
}

/** A cue or an echo to render to samples (E18). The reply's bytes are 32-bit floats, one channel after the other. */
export interface SoundJob {
  kind: 'sound';
  key: string;
  sound: SoundRequest;
}

/** The library's checks of a generated sound or tune (E20). The reply's bytes are the list as JSON in UTF-8. */
export interface SoundCheckJob {
  kind: 'sound-check';
  key: string;
  sound: SoundRequest;
}

export type GenJob = GeneratorJob | RecipeJob | SoundJob | SoundCheckJob;

/** What a worker sends back. `warnings` names failed checks of a generated model. */
export type GenReply =
  | { key: string; bytes: ArrayBuffer; ms: number; warnings?: string[] }
  | { key: string; error: string };

/** A job's answer. */
export interface GenOutput { bytes: ArrayBuffer; ms: number; warnings?: string[] }

/**
 * A handler that reads only the part `E` of its event. It is written as a method because TypeScript compares a method's
 * parameters loosely: a browser `Worker`'s handlers take a whole `MessageEvent` or `ErrorEvent`, and as a plain function
 * type this would reject them.
 */
type Handler<E> = { handle(event: E): void }['handle'];

/** The part of `Worker` the pool uses. A browser `Worker` is one, and tests can pass a fake. */
export interface WorkerLike {
  postMessage(message: GenJob): void;
  onmessage: Handler<{ data: GenReply }> | null;
  onerror: Handler<{ message?: string }> | null;
  terminate(): void;
}

interface Pending {
  job: GenJob;
  resolve(r: GenOutput): void;
  reject(e: Error): void;
}

interface Slot { worker: WorkerLike; job: Pending | undefined; broken: boolean }

/** The default pool size: one fewer than the processor's cores, at least 1 and at most 4. */
export function defaultWorkers(): number {
  const cores = (globalThis as { navigator?: { hardwareConcurrency?: number } }).navigator?.hardwareConcurrency ?? 2;
  return Math.max(1, Math.min(4, cores - 1));
}

export class WorkerPool {
  readonly size: number;
  readonly #create: () => WorkerLike;
  readonly #slots: Slot[] = [];
  readonly #queue: Pending[] = [];
  readonly #running = new Map<string, Promise<GenOutput>>();
  #disposed = false;
  /** The most jobs that ran at once, for checks. */
  peak = 0;

  constructor(create: () => WorkerLike, size = defaultWorkers()) {
    this.#create = create;
    this.size = Math.max(1, size);
  }

  /** Runs a job in a worker. A second job with the same key, while the first runs, shares its answer. */
  run(job: GenJob): Promise<GenOutput> {
    const running = this.#running.get(job.key);
    if (running !== undefined) return running;
    const promise = new Promise<GenOutput>((resolve, reject) => {
      this.#queue.push({ job, resolve, reject });
    }).finally(() => this.#running.delete(job.key));
    this.#running.set(job.key, promise);
    this.#pump();
    return promise;
  }

  /** Stops every worker. Jobs still waiting fail. */
  dispose(): void {
    this.#disposed = true;
    for (const s of this.#slots) {
      s.worker.terminate();
      s.job?.reject(new Error('the worker pool was disposed'));
    }
    for (const p of this.#queue.splice(0)) p.reject(new Error('the worker pool was disposed'));
    this.#slots.length = 0;
  }

  #pump(): void {
    while (this.#queue.length > 0 && !this.#disposed) {
      const slot = this.#freeSlot();
      if (slot === undefined) return;
      const pending = this.#queue.shift()!;
      slot.job = pending;
      slot.worker.postMessage(pending.job);
      this.peak = Math.max(this.peak, this.#slots.filter((s) => s.job !== undefined).length);
    }
  }

  #freeSlot(): Slot | undefined {
    const free = this.#slots.find((s) => !s.broken && s.job === undefined);
    if (free !== undefined) return free;
    if (this.#slots.filter((s) => !s.broken).length >= this.size) return undefined;
    let worker: WorkerLike;
    try {
      worker = this.#create();
    } catch (err) {
      for (const p of this.#queue.splice(0)) p.reject(new Error(`no worker could be made: ${String(err)}`));
      return undefined;
    }
    const slot: Slot = { worker, job: undefined, broken: false };
    worker.onmessage = (event) => {
      const reply = event.data;
      const pending = slot.job;
      slot.job = undefined;
      if (pending !== undefined && pending.job.key === reply.key) {
        if ('error' in reply) pending.reject(new Error(reply.error));
        else pending.resolve({ bytes: reply.bytes, ms: reply.ms, ...(reply.warnings ? { warnings: reply.warnings } : {}) });
      }
      this.#pump();
    };
    worker.onerror = (event) => {
      // A worker that fails outside a job, such as one whose script will not load, is not used again.
      slot.broken = true;
      worker.terminate();
      const pending = slot.job;
      slot.job = undefined;
      pending?.reject(new Error(`a generation worker failed: ${event.message ?? 'no message'}`));
      if (this.#slots.every((s) => s.broken)) {
        for (const p of this.#queue.splice(0)) p.reject(new Error('every generation worker failed'));
      }
      this.#pump();
    };
    this.#slots.push(slot);
    return slot;
  }
}
