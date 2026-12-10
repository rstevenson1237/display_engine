// Save slots in browser storage (docs/design/E15-save-load-replay.md section 4.2). A client plugin: the sim never sees
// storage. Each slot is one JSON save file under `display-engine:<game>:slot:<slot>`.

import { makeSave, readSave, type RestoreReport, type SaveFile } from '../core/index.ts';
import { type ClientPart, type ClientPlugin, type Engine } from '../render/index.ts';

/** The part of the Web Storage interface slots use, so tests can pass a store in memory. */
export interface SlotStorage {
  readonly length: number;
  key(index: number): string | null;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** What a slot list shows. */
export interface SlotInfo {
  slot: string;
  label: string;
  level: string;
  tick: number;
  /** When it was saved, in milliseconds since 1970, from the page's clock. */
  savedAt: number;
  /** False when the game's content has changed since: it still loads, with today's tuning for new entities. */
  sameContent: boolean;
  /** True when the slot holds something that is not a readable save of this game. It is never loaded. */
  damaged: boolean;
}

export interface SaveSlotsOptions {
  /** The game's id, as in its saves: the example folder's name, such as `crypt`. */
  game: string;
  /** Default `localStorage`. */
  storage?: SlotStorage;
  /** Where warnings go. Default the engine's asset warnings. */
  warn?: (message: string) => void;
}

/** The method names are not `save` and `load`, which a plugin uses for state it keeps outside the world. */
export interface SaveSlots extends ClientPlugin {
  readonly game: string;
  /** Every slot of this game, by name. */
  list(): SlotInfo[];
  has(slot: string): boolean;
  /** The save file in a slot, or undefined when it is empty or damaged. */
  read(slot: string): SaveFile | undefined;
  /** Saves the game now, between ticks. Throws with a readable message when storage is full or missing. */
  saveGame(slot: string, label?: string): SlotInfo;
  /** Loads a slot through `engine.restore`. Throws on an empty or damaged slot. */
  loadGame(slot: string): Promise<RestoreReport>;
  remove(slot: string): void;
}

interface Stored {
  savedAt: number;
  save: SaveFile;
}

export function saveSlots(options: SaveSlotsOptions): SaveSlots {
  const prefix = `display-engine:${options.game}:slot:`;
  let engine: Engine | undefined;
  const storage = (): SlotStorage => {
    const s = options.storage ?? (globalThis as { localStorage?: SlotStorage }).localStorage;
    if (s === undefined) throw new Error('saving needs browser storage, and this page has none');
    return s;
  };
  const warn = (message: string): void => {
    if (options.warn !== undefined) options.warn(message);
    else if (engine !== undefined) engine.assets.warnOnce(`save:${message}`, message);
    else console.warn(message);
  };
  const need = (): Engine => {
    if (engine === undefined) throw new Error('save slots: the engine has not started yet');
    return engine;
  };

  const readStored = (slot: string): Stored | 'damaged' | undefined => {
    let text: string | null;
    try { text = storage().getItem(prefix + slot); } catch { return undefined; }
    if (text === null) return undefined;
    try {
      const stored = JSON.parse(text) as Stored;
      readSave(stored.save, options.game);
      return stored;
    } catch (err) {
      warn(`save slot "${slot}" could not be read, so it is left alone: ${err instanceof Error ? err.message : String(err)}`);
      return 'damaged';
    }
  };

  const info = (slot: string, stored: Stored | 'damaged'): SlotInfo => {
    if (stored === 'damaged') return { slot, label: '', level: '', tick: 0, savedAt: 0, sameContent: false, damaged: true };
    const s = stored.save;
    const hash = engine?.content.hash ?? s.snapshot.content;
    return {
      slot, label: s.label, level: s.level, tick: s.tick, savedAt: stored.savedAt, sameContent: s.snapshot.content === hash,
      damaged: false,
    };
  };

  const api: SaveSlots = {
    name: 'save-slots',
    game: options.game,
    client(e: Engine): ClientPart {
      engine = e;
      return { dispose() { engine = undefined; } };
    },

    list() {
      const s = storage();
      const slots: string[] = [];
      for (let i = 0; i < s.length; i++) {
        const key = s.key(i);
        if (key !== null && key.startsWith(prefix)) slots.push(key.slice(prefix.length));
      }
      return slots.sort().flatMap((slot) => {
        const stored = readStored(slot);
        return stored === undefined ? [] : [info(slot, stored)];
      });
    },

    has(slot) {
      const stored = readStored(slot);
      return stored !== undefined && stored !== 'damaged';
    },

    read(slot) {
      const stored = readStored(slot);
      return stored === undefined || stored === 'damaged' ? undefined : stored.save;
    },

    saveGame(slot, label) {
      const save = makeSave(need().sim, label === undefined ? { game: options.game } : { game: options.game, label });
      const stored: Stored = { savedAt: Date.now(), save };
      try {
        storage().setItem(prefix + slot, JSON.stringify(stored));
      } catch (err) {
        const full = err instanceof Error && (err.name === 'QuotaExceededError' || /quota/i.test(err.message));
        throw new Error(full ? 'the browser\'s storage is full, so the game was not saved'
          : `the game was not saved: ${err instanceof Error ? err.message : String(err)}`);
      }
      return info(slot, stored);
    },

    async loadGame(slot) {
      const stored = readStored(slot);
      if (stored === undefined) throw new Error(`save slot "${slot}" is empty`);
      if (stored === 'damaged') throw new Error(`save slot "${slot}" is damaged`);
      const report = await need().restore(stored.save.snapshot, { content: 'changed' });
      if (report.contentChanged) {
        warn(`save slot "${slot}" was made with other content: live entities keep their saved values`
          + (report.dropped.length > 0 ? `; dropped ${report.dropped.join(', ')}` : ''));
      }
      return report;
    },

    remove(slot) {
      storage().removeItem(prefix + slot);
    },
  };
  return api;
}

/** A store in memory with the Web Storage interface, for tests and pages with no storage. */
export function memoryStorage(): SlotStorage {
  const map = new Map<string, string>();
  return {
    get length() { return map.size; },
    key: (i) => [...map.keys()][i] ?? null,
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => { map.set(k, v); },
    removeItem: (k) => { map.delete(k); },
  };
}
