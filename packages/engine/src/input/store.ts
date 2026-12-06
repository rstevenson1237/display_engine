// Where rebinding is saved (docs/design/E4-input-and-cameras.md section 2.3). Only the bindings that differ from the
// content are kept, so a content change to an untouched binding reaches players who rebound something else.

import { type Overrides } from './bindings.ts';

export interface BindingStore {
  load(): Overrides | undefined;
  save(overrides: Overrides): void;
}

/** The key the browser store uses for a game. */
export const storageKey = (title: string): string => `display-engine:${title}:bindings`;

/** Something with `localStorage`'s three methods. */
export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** Saves bindings as JSON in a key-value storage, such as `localStorage`. Unreadable data counts as none. */
export function storageStore(storage: KeyValueStorage, key: string, warn: (m: string) => void = () => {}):
BindingStore {
  return {
    load() {
      const text = storage.getItem(key);
      if (text === null) return undefined;
      try {
        const value: unknown = JSON.parse(text);
        if (value !== null && typeof value === 'object' && !Array.isArray(value)) return value as Overrides;
      } catch { /* fall through */ }
      warn(`input: the saved bindings under "${key}" are not readable; using the content's bindings`);
      return undefined;
    },
    save(overrides) {
      if (Object.keys(overrides).length === 0) storage.removeItem(key);
      else storage.setItem(key, JSON.stringify(overrides));
    },
  };
}

/** A store in memory, for tests and for games that save nothing. */
export function memoryStore(): BindingStore & { readonly data: Map<string, string> } {
  const data = new Map<string, string>();
  const store = storageStore({
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => { data.set(k, v); },
    removeItem: (k) => { data.delete(k); },
  }, 'memory');
  return Object.assign(store, { data });
}
