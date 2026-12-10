// Saving, restoring and the state hash (data contract 4.9).

import { indexOf, type EntitiesSave } from './entity.ts';
import { type EventsSave } from './events.ts';
import { type CommandsSave } from './commands.ts';
import { type RandomState } from './random.ts';
import { loadData, saveData, type DataOf, type SaveValue, type Schema } from './schema.ts';
import { type Registry } from './plugin.ts';
import { currentVersions } from './migrate.ts';
import { type Store, type World } from './world.ts';

/** The snapshot format number. A change to the shape below adds 1. */
export const SNAPSHOT_FORMAT = 2;

/** A whole game as plain data that `JSON.stringify` can write. */
export interface Snapshot {
  format: number;
  /** The hash of the content the game was running. */
  content: string;
  /**
   * Schema versions above 1, keyed `component:<name>`, `resource:<name>`, `command:<name>` and `plugin:<name>`. Missing
   * means version 1. Added in format 2 (E15).
   */
  versions: Record<string, number>;
  tick: number;
  random: Record<string, RandomState>;
  entities: EntitiesSave;
  /** Component name, then `[entity id, data]` rows in ascending entity order. Components are in name order. */
  components: Record<string, [number, SaveValue][]>;
  resources: Record<string, SaveValue>;
  events: EventsSave;
  commands: CommandsSave;
  /** What each plugin's `save` returned, by plugin name. */
  plugins: Record<string, unknown>;
}

/** Reads the world into a snapshot. Plugin saves are added by the caller. */
export function saveWorld(world: World, registry: Registry, content: string): Snapshot {
  const components: Record<string, [number, SaveValue][]> = {};
  const stores = world.stores.filter((s) => s.component.saved).slice().sort((a, b) => compare(a.component.name, b.component.name));
  const end = world.entitiesAlloc.end;
  for (const store of stores) {
    const rows: [number, SaveValue][] = [];
    const schema = store.component.schema;
    for (let i = 1; i < end; i++) {
      const data = store.data[i];
      if (data === undefined) continue;
      const id = world.entityAt(i);
      rows.push([id, saveData(schema, data as DataOf<Schema>, `entity ${id} ${store.component.name}`)]);
    }
    components[store.component.name] = rows;
  }

  const resources: Record<string, SaveValue> = {};
  for (const r of registry.resources.slice().sort((a, b) => compare(a.name, b.name))) {
    if (r.schema === undefined) continue;
    resources[r.name] = saveData(r.schema, world.resource(r) as DataOf<Schema>, `resource ${r.name}`);
  }

  return {
    format: SNAPSHOT_FORMAT,
    content,
    versions: currentVersions(registry),
    tick: world.tick,
    random: world.streams.save(),
    entities: world.entitiesAlloc.save(),
    components,
    resources,
    events: world.eventLog.save(),
    commands: world.commandQueue.save(),
    plugins: {},
  };
}

/**
 * Replaces everything in the world with the snapshot. Remove hooks run for everything removed; add hooks run for
 * every loaded component in ascending entity order. Saved resources are loaded into their existing objects.
 */
export function loadWorld(world: World, registry: Registry, snapshot: Snapshot): void {
  world.clearAll();
  world.tick = snapshot.tick;
  world.streams.load(snapshot.random);
  world.entitiesAlloc.load(snapshot.entities);

  const byName = new Map<string, Store>(world.stores.map((s) => [s.component.name, s]));
  const rows = new Map<number, { store: Store; data: unknown }[]>();
  for (const [name, list] of Object.entries(snapshot.components)) {
    const store = byName.get(name);
    if (store === undefined) throw new Error(`cannot restore: the save holds component "${name}", which no plugin defines`);
    for (const [id, json] of list) {
      if (!world.isAlive(id)) throw new Error(`cannot restore: component ${name} names entity ${id}, which is not alive`);
      const data = loadData(store.component.schema, json, `entity ${id} ${name}`);
      const index = indexOf(id);
      let row = rows.get(index);
      if (row === undefined) rows.set(index, (row = []));
      row.push({ store, data });
    }
  }

  for (const r of registry.resources) {
    if (r.schema === undefined) continue;
    const json = snapshot.resources[r.name];
    const loaded = json === undefined ? r.create() : loadData(r.schema, json, `resource ${r.name}`);
    Object.assign(world.resource(r) as object, loaded);
  }

  world.eventLog.load(snapshot.events, registry.events);
  world.commandQueue.load(snapshot.commands, registry.commands);
  world.attachLoaded(rows);
}

function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** JSON with object keys sorted and no spaces. Throws on a number that is not finite. Negative zero is written 0. */
export function canonicalJson(value: unknown): string {
  if (value === null) return 'null';
  switch (typeof value) {
    case 'number':
      if (!Number.isFinite(value)) throw new Error(`cannot write ${value} in a snapshot: it is not a finite number`);
      return value === 0 ? '0' : JSON.stringify(value);
    case 'boolean':
      return value ? 'true' : 'false';
    case 'string':
      return JSON.stringify(value);
    case 'object': {
      if (Array.isArray(value)) return `[${value.map((v) => (v === undefined ? 'null' : canonicalJson(v))).join(',')}]`;
      const obj = value as Record<string, unknown>;
      const keys = Object.keys(obj).filter((k) => obj[k] !== undefined).sort(compare);
      return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`).join(',')}}`;
    }
    default:
      throw new Error(`cannot write a ${typeof value} in a snapshot`);
  }
}

const ENCODER = new TextEncoder();

/** FNV-1a, 64 bits, over the UTF-8 bytes of `text`, as 16 hexadecimal digits. */
export function fnv64(text: string): string {
  const bytes = ENCODER.encode(text);
  // Four 16-bit limbs, lowest first. Offset basis 0xcbf29ce484222325; prime 0x100000001b3.
  let h0 = 0x2325, h1 = 0x8422, h2 = 0x9ce4, h3 = 0xcbf2;
  for (let i = 0; i < bytes.length; i++) {
    h0 ^= bytes[i]!;
    const r0 = h0 * 0x1b3;
    let r1 = h1 * 0x1b3;
    let r2 = h2 * 0x1b3 + h0 * 0x100;
    let r3 = h3 * 0x1b3 + h1 * 0x100;
    r1 += r0 >>> 16;
    r2 += r1 >>> 16;
    r3 += r2 >>> 16;
    h0 = r0 & 0xffff;
    h1 = r1 & 0xffff;
    h2 = r2 & 0xffff;
    h3 = r3 & 0xffff;
  }
  const hex = (n: number) => n.toString(16).padStart(4, '0');
  return hex(h3) + hex(h2) + hex(h1) + hex(h0);
}
