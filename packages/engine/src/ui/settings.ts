// The settings store (docs/design/E8-ui-and-flow.md section 1, decision 4). Values come from `setting` records; only
// those that differ from the default are saved, so a changed default reaches players who never touched it.

import { type DataOf } from '../core/index.ts';
import { type KeyValueStorage } from '../input/index.ts';
import { type SettingKind } from './kinds.ts';

export type SettingRecord = DataOf<typeof SettingKind.schema>;
/** A toggle (0 or 1) or range is a number; a choice is its option's id. */
export type SettingValue = number | string;

/** The key the browser store uses for a game. */
export const settingsKey = (title: string): string => `display-engine:${title}:settings`;

export class Settings {
  readonly #records: Readonly<Record<string, SettingRecord>>;
  readonly #storage: KeyValueStorage | undefined;
  readonly #key: string;
  readonly #warn: (message: string) => void;
  #values = new Map<string, SettingValue>();
  #listeners: ((id: string, value: SettingValue) => void)[] = [];

  constructor(records: Readonly<Record<string, SettingRecord>>, storage: KeyValueStorage | undefined, key: string,
    warn: (message: string) => void = () => {}) {
    this.#records = records;
    this.#storage = storage;
    this.#key = key;
    this.#warn = warn;
    this.#load();
  }

  /** The setting ids, sorted. */
  get ids(): string[] {
    return Object.keys(this.#records).sort();
  }

  record(id: string): SettingRecord {
    const r = this.#records[id];
    if (r === undefined) throw new Error(`no setting "${id}" in the content. Known: ${this.ids.join(', ') || '(none)'}`);
    return r;
  }

  /** The content's default. */
  defaultOf(id: string): SettingValue {
    const r = this.record(id);
    return r.type === 'choice' ? r.choice || (r.options[0]?.id ?? '') : r.value;
  }

  get(id: string): SettingValue {
    return this.#values.get(id) ?? this.defaultOf(id);
  }

  /** A toggle or range as a number; a choice reads as 0. */
  number(id: string): number {
    const v = this.get(id);
    return typeof v === 'number' ? v : 0;
  }

  /** Sets a value, made valid for its setting: a range is clamped and snapped to its step; a toggle is 0 or 1. */
  set(id: string, value: SettingValue): void {
    const clean = this.#clean(id, value);
    if (clean === undefined) throw new Error(`setting "${id}": ${JSON.stringify(value)} is not a value it takes`);
    if (clean === this.get(id)) return;
    if (clean === this.defaultOf(id)) this.#values.delete(id);
    else this.#values.set(id, clean);
    this.#save();
    for (const listener of this.#listeners) listener(id, clean);
  }

  /** Moves a range by `steps` steps, flips a toggle, or moves a choice by `steps` options, wrapping. */
  step(id: string, steps: number): void {
    const r = this.record(id);
    if (r.type === 'toggle') { this.set(id, this.number(id) > 0 ? 0 : 1); return; }
    if (r.type === 'range') { this.set(id, this.number(id) + steps * r.step); return; }
    const ids = r.options.map((o) => o.id);
    if (ids.length === 0) return;
    const at = Math.max(0, ids.indexOf(String(this.get(id))));
    this.set(id, ids[(((at + steps) % ids.length) + ids.length) % ids.length]!);
  }

  /** Back to every default. Listeners hear each setting that changes. */
  reset(): void {
    const changed = [...this.#values.keys()];
    this.#values.clear();
    this.#save();
    for (const id of changed) for (const listener of this.#listeners) listener(id, this.get(id));
  }

  /** Hears every change. Returns a function that stops listening. */
  onChange(listener: (id: string, value: SettingValue) => void): () => void {
    this.#listeners.push(listener);
    return () => { this.#listeners = this.#listeners.filter((l) => l !== listener); };
  }

  /** The values that differ from their defaults, as saved. */
  saved(): Record<string, SettingValue> {
    return Object.fromEntries([...this.#values].sort(([a], [b]) => (a < b ? -1 : 1)));
  }

  #clean(id: string, value: SettingValue): SettingValue | undefined {
    const r = this.record(id);
    switch (r.type) {
      case 'toggle':
        return typeof value === 'number' ? (value > 0 ? 1 : 0) : undefined;
      case 'range': {
        if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
        const clamped = Math.min(r.max, Math.max(r.min, value));
        const snapped = r.step > 0 ? r.min + Math.round((clamped - r.min) / r.step) * r.step : clamped;
        return Math.round(Math.min(r.max, snapped) * 1e6) / 1e6;
      }
      case 'choice':
        return typeof value === 'string' && r.options.some((o) => o.id === value) ? value : undefined;
    }
  }

  #load(): void {
    const text = this.#storage?.getItem(this.#key) ?? null;
    if (text === null) return;
    let data: unknown;
    try { data = JSON.parse(text); } catch { data = undefined; }
    if (data === null || typeof data !== 'object' || Array.isArray(data)) {
      this.#warn(`ui: the saved settings under "${this.#key}" are not readable; using the defaults`);
      return;
    }
    for (const [id, value] of Object.entries(data as Record<string, unknown>)) {
      if (this.#records[id] === undefined) {
        this.#warn(`ui: the saved settings name "${id}", which the content no longer has; dropped`);
        continue;
      }
      const clean = typeof value === 'number' || typeof value === 'string' ? this.#clean(id, value) : undefined;
      if (clean === undefined) {
        this.#warn(`ui: the saved value of "${id}" is not one it takes; using the default`);
        continue;
      }
      if (clean !== this.defaultOf(id)) this.#values.set(id, clean);
    }
  }

  #save(): void {
    if (this.#storage === undefined) return;
    if (this.#values.size === 0) this.#storage.removeItem(this.#key);
    else this.#storage.setItem(this.#key, JSON.stringify(this.saved()));
  }
}
