// Commands (data contract 4.6). A command is the only way a player changes the game. A command is delivered in the
// first tick that starts after it is sent, so one sent during tick N arrives in tick N + 1. Commands for a tick are
// ordered by player, then by the order they were sent, and are readable for that one tick.

import { createData, loadData, saveData, type CommandType, type DataOf, type SaveValue, type Schema } from './schema.ts';

/** A command as a system reads it. */
export interface Delivered<D> {
  readonly player: number;
  readonly data: D;
}

/** One line of a session recording: `[tick, player, command name, data]`. */
export type CommandRecord = [tick: number, player: number, name: string, data: SaveValue];

interface Pending {
  readonly tick: number;
  readonly player: number;
  readonly seq: number;
  readonly type: CommandType;
  readonly data: unknown;
}

export interface CommandsSave {
  seq: number;
  /** `[tick, player, seq, name, data]` for every command not yet delivered. */
  pending: [number, number, number, string, SaveValue][];
}

export class CommandQueue {
  #seq = 0;
  #pending: Pending[] = [];
  #current = new Map<string, Delivered<unknown>[]>();
  #recording: CommandRecord[] = [];
  /** Replayed commands not yet sent, in record order. Sent at the start of their tick, so a snapshot or hash taken
   * during a replay matches the original run's, where they had not been sent yet either (E15). Not saved. */
  #scheduled: { tick: number; player: number; type: CommandType; data: unknown }[] = [];

  /** Queues a command for delivery in tick `tick`, and adds it to the recording. */
  send<S extends Schema>(type: CommandType<S>, data: Partial<DataOf<S>>, player: number, tick: number): void {
    if (!Number.isInteger(player) || player < 0) throw new Error(`command ${type.name}: player must be a whole number`);
    const full = createData(type.schema, data);
    const saved = saveData(type.schema, full, `command ${type.name}`);
    this.#pending.push({ tick, player, seq: ++this.#seq, type: type as CommandType, data: full });
    this.#recording.push([tick, player, type.name, saved]);
  }

  /** Holds a replayed command until its tick starts, then sends it as `send` would. */
  schedule<S extends Schema>(type: CommandType<S>, data: Partial<DataOf<S>>, player: number, tick: number): void {
    this.#scheduled.push({ tick, player, type: type as CommandType, data });
  }

  /** Replayed commands still waiting for their tick. */
  get scheduled(): number {
    return this.#scheduled.length;
  }

  /** Makes the commands for `tick` readable, ordered by player then send order. */
  deliver(tick: number): void {
    this.#current.clear();
    if (this.#scheduled.length > 0) {
      const due = this.#scheduled.filter((c) => c.tick <= tick);
      if (due.length > 0) {
        this.#scheduled = this.#scheduled.filter((c) => c.tick > tick);
        for (const c of due) this.send(c.type, c.data as Partial<DataOf<Schema>>, c.player, c.tick);
      }
    }
    const due = this.#pending.filter((c) => c.tick === tick);
    if (due.length === 0) return;
    this.#pending = this.#pending.filter((c) => c.tick !== tick);
    due.sort((a, b) => a.player - b.player || a.seq - b.seq);
    for (const c of due) {
      let list = this.#current.get(c.type.name);
      if (list === undefined) this.#current.set(c.type.name, (list = []));
      list.push({ player: c.player, data: c.data });
    }
  }

  /** This tick's commands of one type. */
  read<S extends Schema>(type: CommandType<S>): readonly Delivered<DataOf<S>>[] {
    return (this.#current.get(type.name) ?? []) as Delivered<DataOf<S>>[];
  }

  /** Ends the tick: its commands are no longer readable. */
  clear(): void {
    this.#current.clear();
  }

  /** Every command sent so far, with the tick it was delivered in. */
  recording(): readonly CommandRecord[] {
    return this.#recording;
  }

  save(): CommandsSave {
    const pending = this.#pending.slice().sort((a, b) => a.tick - b.tick || a.player - b.player || a.seq - b.seq);
    return {
      seq: this.#seq,
      pending: pending.map((c) => [c.tick, c.player, c.seq, c.type.name,
        saveData(c.type.schema, c.data as DataOf<Schema>, `command ${c.type.name}`)]),
    };
  }

  load(save: CommandsSave, types: ReadonlyMap<string, CommandType>): void {
    this.#seq = save.seq;
    this.#scheduled = [];
    this.#current.clear();
    this.#pending = save.pending.map(([tick, player, seq, name, json]) => {
      const type = types.get(name);
      if (type === undefined) throw new Error(`cannot restore: the save holds command "${name}", which no plugin defines`);
      return { tick, player, seq, type, data: loadData(type.schema, json, `command ${name}`) };
    });
  }
}
