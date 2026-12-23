import { describe, expect, expectTypeOf, it } from 'vitest';
import { type ArtgenOptions } from '../artgen/index.ts';
import { type AudioOptions } from '../audio/index.ts';
import { GenCache, type CacheLike, type StorageLike } from './cache.ts';
import { WorkerPool, type GenJob, type GenReply, type WorkerLike } from './pool.ts';
import { type ProcgenOptions } from './plugin.ts';
import { serveGenerators } from './serve.ts';
import { decodeResult, ENGINE_GENERATORS, type TerrainResult } from './gen/index.ts';

/** A worker that answers each job when the test says so, through `serveGenerators` or with an error. */
class FakeWorker implements WorkerLike {
  static all: FakeWorker[] = [];
  onmessage: ((event: { data: GenReply }) => void) | null = null;
  onerror: ((event: { message?: string }) => void) | null = null;
  jobs: GenJob[] = [];
  terminated = false;
  constructor() { FakeWorker.all.push(this); }
  postMessage(job: GenJob): void { this.jobs.push(job); }
  terminate(): void { this.terminated = true; }
  answer(): void {
    const job = this.jobs.shift()!;
    // Answer as a worker running the engine's entry would.
    const scope = { onmessage: null as ((e: { data: GenJob }) => void) | null, postMessage: (r: GenReply) => queueMicrotask(() => this.onmessage?.({ data: r })) };
    serveGenerators(ENGINE_GENERATORS, scope);
    scope.onmessage!({ data: job });
  }
}

const tick = () => new Promise((r) => setTimeout(r, 0));
const job = (key: string, generator = 'terrain', settings: Record<string, unknown> = { cells: 8, size: 8 }): GenJob =>
  ({ key, generator, settings: settings as never, seed: 1 });

describe('the worker pool', () => {
  // `npm run check` is what fails if this breaks.
  it('takes a browser Worker with no cast, in every plugin that has a `worker` option', () => {
    expectTypeOf<() => Worker>().toExtend<NonNullable<ProcgenOptions['worker']>>();
    expectTypeOf<() => Worker>().toExtend<NonNullable<AudioOptions['worker']>>();
    expectTypeOf<() => Worker>().toExtend<NonNullable<ArtgenOptions['worker']>>();
  });

  it('runs no more jobs at once than it has workers, and shares identical keys', async () => {
    FakeWorker.all = [];
    const pool = new WorkerPool(() => new FakeWorker(), 2);
    const runs = [pool.run(job('a')), pool.run(job('b')), pool.run(job('c')), pool.run(job('a'))];
    expect(FakeWorker.all.length).toBe(2);
    expect(FakeWorker.all.flatMap((w) => w.jobs.map((j) => j.key))).toEqual(['a', 'b']);
    while (FakeWorker.all.some((w) => w.jobs.length > 0)) {
      for (const w of FakeWorker.all) if (w.jobs.length > 0) w.answer();
      await tick();
    }
    const results = await Promise.all(runs);
    expect(pool.peak).toBe(2);
    expect(results[0]).toBe(results[3]);
    const terrain = decodeResult(results[2]!.bytes) as TerrainResult;
    expect(terrain.heights.length).toBe(81);
  });

  it('fails a job its generator throws on, and every job once every worker has failed', async () => {
    FakeWorker.all = [];
    const pool = new WorkerPool(() => new FakeWorker(), 1);
    const bad = pool.run(job('x', 'nope'));
    FakeWorker.all[0]!.answer();
    await expect(bad).rejects.toThrow('this worker has no generator "nope"');
    const lost = pool.run(job('y'));
    const waiting = pool.run(job('z'));
    FakeWorker.all[0]!.onerror!({ message: 'script failed' });
    await expect(lost).rejects.toThrow('script failed');
    await expect(waiting).rejects.toThrow('every generation worker failed');
  });
});

class FakeCache implements CacheLike {
  readonly entries = new Map<string, ArrayBuffer>();
  async match(request: string) {
    const b = this.entries.get(request);
    return b === undefined ? undefined : { arrayBuffer: async () => b.slice(0) };
  }
  async put(request: string, response: Response) { this.entries.set(request, await response.arrayBuffer()); }
  async delete(request: string) { return this.entries.delete(request); }
}

const storage = (cache: FakeCache): StorageLike => ({ open: async () => cache });
const bytes = (n: number, fill: number) => new Uint8Array(n).fill(fill).buffer;

describe('the results cache', () => {
  it('reads from memory, then from storage in a new page', async () => {
    const store = new FakeCache();
    const first = new GenCache({ storage: storage(store) });
    expect(await first.get('k')).toBeUndefined();
    await first.put('k', bytes(10, 7));
    expect((await first.get('k'))!.from).toBe('memory');
    const second = new GenCache({ storage: storage(store) });
    const hit = await second.get('k');
    expect(hit!.from).toBe('storage');
    expect(new Uint8Array(hit!.bytes)[9]).toBe(7);
    expect((await second.stats()).stored).toBe(1);
  });

  it('removes the oldest used entries once the stored bytes pass the limit', async () => {
    const store = new FakeCache();
    const cache = new GenCache({ storage: storage(store), limit: 300 });
    await cache.put('a', bytes(100, 1));
    await cache.put('b', bytes(100, 2));
    await cache.put('c', bytes(100, 3));
    cache.clearMemory();
    await cache.get('a');
    await cache.put('d', bytes(100, 4));
    const later = new GenCache({ storage: storage(store), limit: 300 });
    expect(await later.get('b')).toBeUndefined();
    for (const k of ['a', 'c', 'd']) expect((await later.get(k))!.from).toBe('storage');
    expect((await later.stats()).storedBytes).toBe(300);
  });

  it('keeps results in memory when there is no Cache Storage', async () => {
    const cache = new GenCache({ storage: undefined });
    await cache.put('k', bytes(4, 1));
    expect((await cache.get('k'))!.from).toBe('memory');
  });
});
