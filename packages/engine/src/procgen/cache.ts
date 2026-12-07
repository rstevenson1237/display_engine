// The results cache (E7 design note 3.4): encoded results by key, in memory and in the browser's Cache Storage, so a
// second visit generates nothing. Oldest-used entries leave first once the stored bytes pass the limit.

/** The part of the Cache API the cache uses, so tests can pass a fake. */
export interface CacheLike {
  match(request: string): Promise<{ arrayBuffer(): Promise<ArrayBuffer> } | undefined>;
  put(request: string, response: Response): Promise<void>;
  delete(request: string): Promise<boolean>;
}

export interface StorageLike {
  open(name: string): Promise<CacheLike>;
}

export interface GenCacheOptions {
  /** Cache Storage, or undefined for memory only. Default: the browser's `caches`, where there is one. */
  storage?: StorageLike | undefined;
  /** The Cache Storage cache's name. */
  name?: string;
  /** Bytes kept in Cache Storage. Default 200 MB. */
  limit?: number;
  /** Bytes kept in memory. Default 64 MB. */
  memoryLimit?: number;
}

interface IndexEntry { bytes: number; used: number }

const PREFIX = '__display-engine-gen/';
const INDEX = `${PREFIX}index.json`;
const MB = 1024 * 1024;

export class GenCache {
  readonly name: string;
  readonly limit: number;
  readonly memoryLimit: number;
  readonly #storage: StorageLike | undefined;
  #cache: Promise<CacheLike | undefined> | undefined;
  #index: Promise<Map<string, IndexEntry>> | undefined;
  #clock = 0;
  readonly #memory = new Map<string, ArrayBuffer>();
  #memoryBytes = 0;

  constructor(options: GenCacheOptions = {}) {
    this.name = options.name ?? 'display-engine-gen-1';
    this.limit = options.limit ?? 200 * MB;
    this.memoryLimit = options.memoryLimit ?? 64 * MB;
    this.#storage = 'storage' in options ? options.storage
      : (globalThis as { caches?: StorageLike }).caches;
  }

  /** The bytes of a key and where they were found, or undefined. The bytes are a copy the caller may keep. */
  async get(key: string): Promise<{ bytes: ArrayBuffer; from: 'memory' | 'storage' } | undefined> {
    const held = this.#memory.get(key);
    if (held !== undefined) {
      this.#memory.delete(key);
      this.#memory.set(key, held);
      return { bytes: held.slice(0), from: 'memory' };
    }
    const cache = await this.#open();
    if (cache === undefined) return undefined;
    const found = await cache.match(PREFIX + key).catch(() => undefined);
    if (found === undefined) return undefined;
    const bytes = await found.arrayBuffer();
    const index = await this.#loadIndex();
    const entry = index.get(key);
    if (entry !== undefined) entry.used = ++this.#clock;
    this.#remember(key, bytes);
    return { bytes: bytes.slice(0), from: 'storage' };
  }

  /** Stores a key's bytes. A copy is kept, so the caller may transfer or view `bytes` afterwards. */
  async put(key: string, bytes: ArrayBuffer): Promise<void> {
    this.#remember(key, bytes.slice(0));
    const cache = await this.#open();
    if (cache === undefined) return;
    try {
      await cache.put(PREFIX + key, new Response(bytes.slice(0)));
      const index = await this.#loadIndex();
      index.set(key, { bytes: bytes.byteLength, used: ++this.#clock });
      await this.#evict(cache, index);
      await cache.put(INDEX, new Response(JSON.stringify({ clock: this.#clock, entries: [...index] })));
    } catch (err) {
      console.warn(`generation cache: could not store ${key}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  /** Bytes in Cache Storage by the index, and keys held in memory. */
  async stats(): Promise<{ stored: number; storedBytes: number; inMemory: number }> {
    const index = await this.#loadIndex();
    let storedBytes = 0;
    for (const e of index.values()) storedBytes += e.bytes;
    return { stored: index.size, storedBytes, inMemory: this.#memory.size };
  }

  /** Forgets what is held in memory, as a new page would. */
  clearMemory(): void {
    this.#memory.clear();
    this.#memoryBytes = 0;
  }

  #remember(key: string, bytes: ArrayBuffer): void {
    if (bytes.byteLength > this.memoryLimit) return;
    const old = this.#memory.get(key);
    if (old !== undefined) this.#memoryBytes -= old.byteLength;
    this.#memory.delete(key);
    this.#memory.set(key, bytes);
    this.#memoryBytes += bytes.byteLength;
    for (const [k, v] of this.#memory) {
      if (this.#memoryBytes <= this.memoryLimit) break;
      this.#memory.delete(k);
      this.#memoryBytes -= v.byteLength;
    }
  }

  async #evict(cache: CacheLike, index: Map<string, IndexEntry>): Promise<void> {
    let total = 0;
    for (const e of index.values()) total += e.bytes;
    if (total <= this.limit) return;
    const oldest = [...index].sort((a, b) => a[1].used - b[1].used);
    for (const [key, e] of oldest) {
      if (total <= this.limit) break;
      await cache.delete(PREFIX + key);
      index.delete(key);
      total -= e.bytes;
    }
  }

  #open(): Promise<CacheLike | undefined> {
    this.#cache ??= this.#storage === undefined ? Promise.resolve(undefined)
      : this.#storage.open(this.name).catch((err: unknown) => {
        console.warn(`generation cache: Cache Storage is not available, so results stay in memory: ${String(err)}`);
        return undefined;
      });
    return this.#cache;
  }

  #loadIndex(): Promise<Map<string, IndexEntry>> {
    this.#index ??= (async () => {
      const cache = await this.#open();
      const found = await cache?.match(INDEX).catch(() => undefined);
      if (found === undefined) return new Map<string, IndexEntry>();
      try {
        const data = JSON.parse(new TextDecoder().decode(await found.arrayBuffer())) as {
          clock: number; entries: [string, IndexEntry][];
        };
        this.#clock = Math.max(this.#clock, data.clock);
        return new Map(data.entries);
      } catch {
        return new Map<string, IndexEntry>();
      }
    })();
    return this.#index;
  }
}
