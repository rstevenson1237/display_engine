// Events (data contract 4.5). Each system sees each event exactly once, in the order raised. An event is kept for two
// ticks, the one it was raised in and the next, then dropped. Listeners outside the sim hear each tick's events after the tick.

import { createData, loadData, saveData, type DataOf, type EventType, type SaveValue, type Schema } from './schema.ts';

interface StoredEvent {
  readonly seq: number;
  readonly tick: number;
  readonly type: EventType;
  readonly data: unknown;
}

/** How the event log is saved: the kept events and each system's place in them. */
export interface EventsSave {
  seq: number;
  /** `[event name, seq, tick, data]`, in raise order. */
  kept: [string, number, number, SaveValue][];
  /** System name, then event name, then the seq of the last event that system read. */
  positions: Record<string, Record<string, number>>;
}

export class EventLog {
  #seq = 0;
  /** Kept events of each type, oldest first. */
  readonly #kept = new Map<string, StoredEvent[]>();
  /** Per reader, per event name: the seq of the last event it read. */
  readonly #positions = new Map<string, Map<string, number>>();
  /** Events raised since listeners last heard, in raise order. */
  #fresh: StoredEvent[] = [];

  emit<S extends Schema>(type: EventType<S>, data: Partial<DataOf<S>>, tick: number): void {
    const event: StoredEvent = { seq: ++this.#seq, tick, type: type as EventType, data: createData(type.schema, data) };
    let list = this.#kept.get(type.name);
    if (list === undefined) this.#kept.set(type.name, (list = []));
    list.push(event);
    this.#fresh.push(event);
  }

  /** The events of `type` that `reader` has not yet read, oldest first. Reading marks them read. */
  read<S extends Schema>(reader: string, type: EventType<S>): readonly DataOf<S>[] {
    const list = this.#kept.get(type.name);
    if (list === undefined || list.length === 0) return [];
    let seen = this.#positions.get(reader);
    if (seen === undefined) this.#positions.set(reader, (seen = new Map()));
    const after = seen.get(type.name) ?? 0;
    const last = list[list.length - 1]!.seq;
    if (after >= last) return [];
    seen.set(type.name, last);
    let start = list.length;
    while (start > 0 && list[start - 1]!.seq > after) start--;
    return list.slice(start).map((e) => e.data as DataOf<S>);
  }

  /** Ends tick `tick`: drops events raised before it, so each event is readable in its own tick and the next. */
  drop(tick: number): void {
    for (const [name, list] of this.#kept) {
      let n = 0;
      while (n < list.length && list[n]!.tick < tick) n++;
      if (n === list.length) this.#kept.delete(name);
      else if (n > 0) list.splice(0, n);
    }
  }

  /** The events raised since the last call, in raise order, for listeners. */
  takeFresh(): readonly { type: EventType; data: unknown }[] {
    const fresh = this.#fresh;
    this.#fresh = [];
    return fresh;
  }

  save(): EventsSave {
    const all: StoredEvent[] = [];
    for (const list of this.#kept.values()) all.push(...list);
    all.sort((a, b) => a.seq - b.seq);
    const positions: Record<string, Record<string, number>> = {};
    for (const reader of [...this.#positions.keys()].sort()) {
      const seen = this.#positions.get(reader)!;
      const row: Record<string, number> = {};
      for (const name of [...seen.keys()].sort()) row[name] = seen.get(name)!;
      positions[reader] = row;
    }
    return {
      seq: this.#seq,
      kept: all.map((e) => [e.type.name, e.seq, e.tick, saveData(e.type.schema, e.data as DataOf<Schema>, `event ${e.type.name}`)]),
      positions,
    };
  }

  load(save: EventsSave, types: ReadonlyMap<string, EventType>): void {
    this.#seq = save.seq;
    this.#kept.clear();
    this.#positions.clear();
    this.#fresh = [];
    for (const [name, seq, tick, json] of save.kept) {
      const type = types.get(name);
      if (type === undefined) throw new Error(`cannot restore: the save holds event "${name}", which no plugin defines`);
      let list = this.#kept.get(name);
      if (list === undefined) this.#kept.set(name, (list = []));
      list.push({ seq, tick, type, data: loadData(type.schema, json, `event ${name}`) });
    }
    for (const [reader, row] of Object.entries(save.positions)) {
      this.#positions.set(reader, new Map(Object.entries(row)));
    }
  }
}
