import { describe, expect, it, vi } from 'vitest';
import { createAssetStore, type Loaded } from './store.ts';

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

describe('the asset store (test 4)', () => {
  it('loads each key once whatever the holder count, and disposes at zero holders', async () => {
    const dispose = vi.fn();
    const load = vi.fn((id: string): Loaded<string> => ({ value: `value of ${id}`, dispose }));
    const store = createAssetStore({ loaders: { thing: load } });
    const a = store.acquire<string>('thing:a');
    const b = store.acquire<string>('thing:a');
    expect(await a.ready).toBe('value of a');
    expect(b.value).toBe('value of a');
    expect(load).toHaveBeenCalledTimes(1);
    expect(store.holders('thing:a')).toBe(2);
    store.release(a);
    store.release(a); // a second release of one handle does nothing
    expect(dispose).not.toHaveBeenCalled();
    store.release(b);
    expect(dispose).toHaveBeenCalledTimes(1);
    expect(store.stats()).toEqual({ live: 0, loading: 0, failed: 0, byKind: {} });
  });

  it('disposes a key released while loading when its load ends', async () => {
    const d = deferred<Loaded<string>>();
    const dispose = vi.fn();
    const store = createAssetStore({ loaders: { slow: () => d.promise } });
    const h = store.acquire('slow:x');
    expect(store.stats().loading).toBe(1);
    store.release(h);
    expect(store.stats().live).toBe(0);
    d.resolve({ value: 'x', dispose });
    await h.ready;
    expect(dispose).toHaveBeenCalledTimes(1);
  });

  it('reports a failed or unknown asset, warns once per key, and never throws', async () => {
    const warn = vi.fn();
    const store = createAssetStore({ warn, loaders: { bad: async () => { throw new Error('404'); } } });
    const a = store.acquire('bad:x');
    const b = store.acquire('bad:x');
    await expect(a.ready).rejects.toThrow('404');
    expect(a.failed && b.failed).toBe(true);
    expect(a.value).toBeUndefined();
    const c = store.acquire('nokind:y');
    await expect(c.ready).rejects.toThrow('no loader');
    expect(warn).toHaveBeenCalledTimes(2);
    expect(warn.mock.calls[0]![0]).toContain('asset bad:x is missing: 404');
    expect(store.stats()).toMatchObject({ live: 2, failed: 2 });
    store.release(a);
    store.release(b);
    store.release(c);
    expect(store.stats().live).toBe(0);
  });

  it('releases exactly what a group preloaded, with progress', async () => {
    const live = new Set<string>();
    const store = createAssetStore({
      loaders: { k: async (id) => { live.add(id); return { value: id, dispose: () => live.delete(id) }; } },
    });
    const held = store.acquire('k:shared');
    const group = store.group('level:a');
    const progress: number[] = [];
    await group.preload(['k:shared', 'k:one', 'k:two', 'k:one'], (done) => progress.push(done));
    expect(progress).toEqual([0, 1, 2, 3]);
    expect(group.size).toBe(3);
    expect([...live].sort()).toEqual(['one', 'shared', 'two']);
    group.release();
    expect([...live]).toEqual(['shared']);
    store.release(held);
    expect(live.size).toBe(0);
  });

  it('works with a loader that answers at once', () => {
    const store = createAssetStore({ loaders: { now: (id) => ({ value: id.length }) } });
    const h = store.acquire<number>('now:abc');
    expect(h.value).toBe(3);
    expect(store.stats().byKind).toEqual({ now: 1 });
  });
});
