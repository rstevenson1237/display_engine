// The asset store (docs/design/E3-render-and-art.md section 7). Every loaded thing has a key and a holder count. A view
// acquires what it draws and releases it when freed; a level's preload is one more holder. At zero holders the value is
// disposed. A failed or unknown asset never stops the game: the handle says `failed` and the store warns once.

/** What a loader gives back: the value, and how to free it. */
export interface Loaded<T> {
  value: T;
  dispose?(): void;
}

/** Turns the id part of a key (`warden` in `model:warden`) into a value. May be synchronous. */
export type Loader = (id: string, store: AssetStore) => Loaded<unknown> | Promise<Loaded<unknown>>;

/** One holder's grip on an asset. */
export interface Handle<T> {
  readonly key: string;
  /** The value once loaded; undefined while loading or after a failure. */
  readonly value: T | undefined;
  /** True once the load has failed. Draw a placeholder. */
  readonly failed: boolean;
  /** Resolves with the value, or rejects with the failure. */
  readonly ready: Promise<T>;
}

export interface AssetStats {
  /** Keys with at least one holder, loaded or loading. */
  live: number;
  loading: number;
  failed: number;
  /** Live keys by kind, the part of the key before the first colon. */
  byKind: Record<string, number>;
}

export interface AssetStoreOptions {
  /** A loader per kind: `{ model: loadModel }`. More can be added with `register`. */
  loaders?: Record<string, Loader>;
  /** Where warnings go. Default `console.warn`. */
  warn?: (message: string) => void;
}

interface Entry {
  key: string;
  holders: number;
  value: unknown;
  dispose: (() => void) | undefined;
  state: 'loading' | 'ready' | 'failed';
  ready: Promise<unknown>;
}

class EntryHandle<T> implements Handle<T> {
  readonly key: string;
  readonly #entry: Entry;
  released = false;
  constructor(entry: Entry) {
    this.key = entry.key;
    this.#entry = entry;
  }
  get value(): T | undefined {
    return this.#entry.state === 'ready' ? this.#entry.value as T : undefined;
  }
  get failed(): boolean {
    return this.#entry.state === 'failed';
  }
  get ready(): Promise<T> {
    return this.#entry.ready as Promise<T>;
  }
}

/** A named set of holders: a level's assets, loaded together and released together. */
export class AssetGroup {
  readonly name: string;
  readonly #store: AssetStore;
  readonly #handles: Handle<unknown>[] = [];
  constructor(name: string, store: AssetStore) {
    this.name = name;
    this.#store = store;
  }

  /** Acquires each key and resolves when every one has loaded or failed. Failures do not reject. */
  async preload(keys: Iterable<string>, onProgress?: (done: number, total: number) => void): Promise<void> {
    const handles = [...new Set(keys)].map((key) => this.#store.acquire(key));
    this.#handles.push(...handles);
    let done = 0;
    onProgress?.(0, handles.length);
    await Promise.all(handles.map((h) => h.ready.then(() => {}, () => {}).then(() => {
      done += 1;
      onProgress?.(done, handles.length);
    })));
  }

  /** How many holders the group has. */
  get size(): number {
    return this.#handles.length;
  }

  /** Releases everything this group acquired. */
  release(): void {
    for (const h of this.#handles.splice(0)) this.#store.release(h);
  }
}

export class AssetStore {
  readonly #loaders = new Map<string, Loader>();
  readonly #entries = new Map<string, Entry>();
  readonly #warned = new Set<string>();
  readonly #warn: (message: string) => void;

  constructor(options: AssetStoreOptions = {}) {
    for (const [kind, loader] of Object.entries(options.loaders ?? {})) this.register(kind, loader);
    this.#warn = options.warn ?? ((m) => console.warn(m));
  }

  /** Adds the loader for a kind. A kind has one loader. */
  register(kind: string, loader: Loader): void {
    if (this.#loaders.has(kind)) throw new Error(`asset kind "${kind}" already has a loader`);
    this.#loaders.set(kind, loader);
  }

  /** Warns once per key. Views call it for problems they find themselves, such as a missing clip. */
  warnOnce(key: string, message: string): void {
    if (this.#warned.has(key)) return;
    this.#warned.add(key);
    this.#warn(message);
  }

  /** Adds a holder for `key`, starting its load if it is not loaded or loading. */
  acquire<T>(key: string): Handle<T> {
    let entry = this.#entries.get(key);
    if (entry === undefined) {
      entry = { key, holders: 0, value: undefined, dispose: undefined, state: 'loading', ready: Promise.resolve() };
      this.#entries.set(key, entry);
      this.#load(entry);
    }
    entry.holders += 1;
    return new EntryHandle<T>(entry);
  }

  /** Removes a holder. At zero holders the value is disposed; a load still running is disposed when it ends. */
  release(handle: Handle<unknown>): void {
    const h = handle as EntryHandle<unknown>;
    if (h.released) return;
    h.released = true;
    const entry = this.#entries.get(h.key);
    if (entry === undefined) return;
    entry.holders -= 1;
    if (entry.holders > 0) return;
    this.#entries.delete(h.key);
    if (entry.state !== 'loading') entry.dispose?.();
  }

  /** A new group of holders. */
  group(name: string): AssetGroup {
    return new AssetGroup(name, this);
  }

  /** The holder count of a key, 0 when it is not held. */
  holders(key: string): number {
    return this.#entries.get(key)?.holders ?? 0;
  }

  stats(): AssetStats {
    const stats: AssetStats = { live: 0, loading: 0, failed: 0, byKind: {} };
    for (const entry of this.#entries.values()) {
      stats.live += 1;
      if (entry.state === 'loading') stats.loading += 1;
      if (entry.state === 'failed') stats.failed += 1;
      const kind = kindOf(entry.key);
      stats.byKind[kind] = (stats.byKind[kind] ?? 0) + 1;
    }
    return stats;
  }

  /** Disposes everything, whatever its holders. The store is not used after this. */
  dispose(): void {
    for (const entry of this.#entries.values()) if (entry.state === 'ready') entry.dispose?.();
    this.#entries.clear();
  }

  #load(entry: Entry): void {
    const key = entry.key;
    const kind = kindOf(key);
    const loader = this.#loaders.get(kind);
    const fail = (reason: string): Promise<never> => {
      entry.state = 'failed';
      this.warnOnce(key, `asset ${key} is missing: ${reason}. Drawing a placeholder`);
      return Promise.reject(new Error(`asset ${key}: ${reason}`));
    };
    const succeed = (loaded: Loaded<unknown>): unknown => {
      entry.value = loaded.value;
      entry.dispose = loaded.dispose;
      entry.state = 'ready';
      // Released while loading: nobody holds it now, so free it at once.
      if (this.#entries.get(key) !== entry) loaded.dispose?.();
      return loaded.value;
    };
    if (loader === undefined) {
      entry.ready = fail(`no loader for asset kind "${kind}"`);
    } else {
      try {
        const result = loader(key.slice(kind.length + 1), this);
        if (result instanceof Promise) {
          entry.ready = result.then(succeed, (err: unknown) => fail(err instanceof Error ? err.message : String(err)));
        } else {
          entry.ready = Promise.resolve(succeed(result));
        }
      } catch (err) {
        entry.ready = fail(err instanceof Error ? err.message : String(err));
      }
    }
    entry.ready.catch(() => {}); // a failure is reported by the handle and the warning, never as an unhandled rejection
  }
}

function kindOf(key: string): string {
  const colon = key.indexOf(':');
  return colon < 0 ? key : key.slice(0, colon);
}

/** Makes an asset store. */
export function createAssetStore(options: AssetStoreOptions = {}): AssetStore {
  return new AssetStore(options);
}
