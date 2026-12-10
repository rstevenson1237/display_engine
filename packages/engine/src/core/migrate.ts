// Bringing an old snapshot up to today's format and schema versions (docs/design/E15-save-load-replay.md section 2.2).
// Migration works on saved JSON, before anything is loaded into a world.

import { type Registry } from './plugin.ts';
import { type Migration, type SaveValue } from './schema.ts';
import { SNAPSHOT_FORMAT, type Snapshot } from './snapshot.ts';

/** What to do with a saved component, resource, command or plugin save that no plugin defines today. */
export type UnknownNames = 'error' | 'drop';

/** What migration did, in a form the page can log. */
export interface MigrationNotes {
  /** `component:Health 1→2`, one line for each name that ran steps. */
  migrated: string[];
  /** `component:OldThing`, one line for each name dropped because nothing defines it. */
  dropped: string[];
}

type SaveObject = { [key: string]: SaveValue };

/** The versions a registry saves today, above 1 only, keyed as in `Snapshot.versions`. */
export function currentVersions(registry: Registry): Record<string, number> {
  const out: Record<string, number> = {};
  for (const c of registry.components) if (c.saved && c.version > 1) out[`component:${c.name}`] = c.version;
  for (const r of registry.resources) if (r.schema !== undefined && r.version > 1) out[`resource:${r.name}`] = r.version;
  for (const c of registry.commands.values()) if (c.version > 1) out[`command:${c.name}`] = c.version;
  for (const p of registry.plugins) if (p.save !== undefined && (p.saveVersion ?? 1) > 1) out[`plugin:${p.name}`] = p.saveVersion!;
  return out;
}

/**
 * Returns `snapshot` in today's snapshot format with every part at today's version, and notes on what changed. The
 * snapshot given is not changed. Throws on a format or version newer than this build reads, on a missing step, and on
 * an unknown name when `unknown` is `'error'`.
 */
export function migrateSnapshot(snapshot: Snapshot, registry: Registry, unknown: UnknownNames = 'error'):
{ snapshot: Snapshot; notes: MigrationNotes } {
  const notes: MigrationNotes = { migrated: [], dropped: [] };
  const format = (snapshot as { format?: unknown }).format;
  if (format !== 1 && format !== SNAPSHOT_FORMAT) {
    throw new Error(`cannot restore: snapshot format ${String(format)}, this engine reads 1 to ${SNAPSHOT_FORMAT}`);
  }
  // Format 1 had no versions: everything was version 1.
  const saved: Record<string, number> = format === 1 ? {} : { ...snapshot.versions };
  const out: Snapshot = {
    ...snapshot,
    format: SNAPSHOT_FORMAT,
    versions: currentVersions(registry),
    components: {},
    resources: {},
    commands: { ...snapshot.commands, pending: [] },
    plugins: {},
  };

  const steps = (key: string, now: number, migrate: Readonly<Record<number, Migration | ((d: unknown) => unknown)>>) => {
    const from = saved[key] ?? 1;
    if (from > now) {
      throw new Error(`cannot restore: the save holds ${key} version ${from}, but this build knows only up to version ${now}.`
        + ' It was saved by a newer build.');
    }
    if (from < now) notes.migrated.push(`${key} ${from}→${now}`);
    return (data: unknown): unknown => {
      let value = data;
      for (let v = from; v < now; v++) {
        const step = migrate[v];
        if (step === undefined) throw new Error(`cannot restore: ${key} has no migrate step from version ${v}`);
        value = (step as (d: unknown) => unknown)(value);
      }
      return value;
    };
  };
  const unknownName = (key: string): void => {
    if (unknown === 'error') {
      const [what, name] = key.split(':');
      throw new Error(`cannot restore: the save holds ${what} "${name}", which no plugin defines`);
    }
    notes.dropped.push(key);
  };

  const components = new Map(registry.components.map((c) => [c.name, c]));
  for (const [name, rows] of Object.entries(snapshot.components)) {
    const c = components.get(name);
    if (c === undefined) { unknownName(`component:${name}`); continue; }
    const run = steps(`component:${name}`, c.version, c.migrate);
    out.components[name] = rows.map(([id, data]) => [id, run(data) as SaveObject]);
  }

  const resources = new Map(registry.resources.filter((r) => r.schema !== undefined).map((r) => [r.name, r]));
  for (const [name, data] of Object.entries(snapshot.resources)) {
    const r = resources.get(name);
    if (r === undefined) { unknownName(`resource:${name}`); continue; }
    out.resources[name] = steps(`resource:${name}`, r.version, r.migrate)(data) as SaveValue;
  }

  const runs = new Map<string, (data: unknown) => unknown>();
  for (const row of snapshot.commands.pending) {
    const [tick, player, seq, name, data] = row;
    const c = registry.commands.get(name);
    if (c === undefined) {
      if (!notes.dropped.includes(`command:${name}`)) unknownName(`command:${name}`);
      continue;
    }
    let run = runs.get(name);
    if (run === undefined) runs.set(name, (run = steps(`command:${name}`, c.version, c.migrate)));
    out.commands.pending.push([tick, player, seq, name, run(data) as SaveValue]);
  }

  const plugins = new Map(registry.plugins.map((p) => [p.name, p]));
  for (const [name, data] of Object.entries(snapshot.plugins)) {
    const p = plugins.get(name);
    if (p === undefined || p.load === undefined) { unknownName(`plugin:${name}`); continue; }
    out.plugins[name] = steps(`plugin:${name}`, p.saveVersion ?? 1, p.migrateSave ?? {})(data);
  }
  return { snapshot: out, notes };
}
