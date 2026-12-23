// Which sounds a level needs (docs/design/E18-sound-playback.md decision 1): every cue, tune and echo its content names, found
// by following reference fields from the level through the records they point to. It knows no kit: a new kind that names
// a cue in a `t.ref('cue')` field is followed like the engine's own.

import { type Field, type Registry, type Schema } from '../core/index.ts';
import {
  type ActionRecord, type ComponentsRecord, type Content, type PrefabRecord, type SpawnRecord,
} from '../content/index.ts';

export interface SoundNames {
  readonly cues: ReadonlySet<string>;
  readonly echoes: ReadonlySet<string>;
  readonly tunes: ReadonlySet<string>;
  /** Levels that a rule can move to from here. Their sounds are not in the sets above. */
  readonly next: ReadonlySet<string>;
}

type Data = Record<string, unknown>;

/**
 * Kinds that no reference field points to. Code finds their records by listing them, as the kits' `waves` finds each
 * `wave` of its set, so nothing in a level says which it uses.
 */
function listedKinds(registry: Registry): string[] {
  const pointed = new Set<string>(['game', 'level', 'prefab']);
  const visit = (schema: Schema): void => { for (const f of Object.values(schema)) visitField(f); };
  const visitField = (f: Field<unknown>): void => {
    if (f.info.refKind !== undefined) pointed.add(f.info.refKind);
    if (f.info.item !== undefined) visitField(f.info.item);
    if (f.info.fields !== undefined) visit(f.info.fields);
  };
  const owners = [
    registry.components, registry.kinds.values(), registry.events.values(), registry.actions.values(),
    registry.levelBlocks.values(), registry.generators.values(),
  ];
  for (const list of owners) for (const owner of list) visit(owner.schema);
  return [...registry.kinds.keys()].filter((k) => !pointed.has(k));
}

/** The sounds a level's content names, and the levels it can lead to. An unknown level names none. */
export function levelSounds(content: Content, registry: Registry, level: string): SoundNames {
  const cues = new Set<string>();
  const echoes = new Set<string>();
  const tunes = new Set<string>();
  const next = new Set<string>();
  const seen = new Set<string>();
  const components = new Map(registry.components.map((c) => [c.name, c.schema]));

  const follow = (kind: string, id: string): void => {
    if (id === '' || seen.has(`${kind}:${id}`)) return;
    seen.add(`${kind}:${id}`);
    if (kind === 'level') { next.add(id); return; }
    if (kind === 'prefab') { visitPrefab(content.prefab(id)); return; }
    const record = content.data.kinds[kind]?.[id];
    const schema = registry.kinds.get(kind)?.schema;
    if (record === undefined || schema === undefined) return;
    if (kind === 'cue') cues.add(id);
    if (kind === 'echo') echoes.add(id);
    if (kind === 'tune') tunes.add(id);
    visitData(schema, record as Data, true);
  };
  const visitField = (field: Field<unknown>, value: unknown, defaults: boolean): void => {
    if (value === null || value === undefined) return;
    if (field.kind === 'ref') follow(field.info.refKind!, value as string);
    else if (field.kind === 'maybe') visitField(field.info.item!, value, defaults);
    else if (field.kind === 'list') for (const item of value as unknown[]) visitField(field.info.item!, item, defaults);
    else if (field.kind === 'struct') visitData(field.info.fields!, value as Data, defaults);
  };
  /** Compiled data leaves out fields that keep their default. `defaults` follows those too. */
  const visitData = (schema: Schema, data: Data, defaults: boolean): void => {
    for (const [name, field] of Object.entries(schema)) {
      const value = data[name];
      if (value !== undefined || defaults) visitField(field, value ?? field.create(), defaults);
    }
  };
  const visitComponents = (record: ComponentsRecord, defaults: boolean): void => {
    for (const [name, data] of Object.entries(record)) {
      const schema = components.get(name);
      if (schema !== undefined) visitData(schema, data as Data, defaults);
    }
  };
  const visitPrefab = (prefab: PrefabRecord | undefined): void => {
    if (prefab === undefined) return;
    visitComponents(prefab.components, true);
    prefab.children.forEach(visitPrefab);
  };
  const visitSpawn = (spawn: SpawnRecord): void => {
    follow('prefab', spawn.prefab);
    visitComponents(spawn.components, false);
  };
  const visitAction = (a: ActionRecord): void => {
    // The core actions with bodies of their own compile to shapes their schemas do not describe (content/rules.ts).
    if (a.data['spawn'] !== undefined && a.action === 'spawn') { visitSpawn(a.data['spawn'] as SpawnRecord); return; }
    if (a.action === 'set' || a.action === 'add') { visitComponents(a.data['components'] as ComponentsRecord, a.action === 'add'); return; }
    if (a.action === 'after') { (a.data['actions'] as ActionRecord[]).forEach(visitAction); return; }
    if (a.action === 'emit') {
      const event = registry.events.get(a.data['event'] as string);
      if (event !== undefined) visitData(event.schema, a.data['fields'] as Data, true);
      return;
    }
    const action = registry.actions.get(a.action);
    if (action !== undefined) visitData(action.schema, a.data, true);
  };

  const record = content.level(level);
  if (record !== undefined) {
    for (const [name, data] of Object.entries(record.blocks)) {
      const block = registry.levelBlocks.get(name);
      if (block !== undefined) visitData(block.schema, data as Data, true);
    }
    for (const g of record.generate) {
      const generator = registry.generators.get(g.generator);
      if (generator !== undefined) visitData(generator.schema, g.settings as Data, true);
    }
    record.spawns.forEach(visitSpawn);
    for (const rule of record.rules) rule.actions.forEach(visitAction);
    // Any level may use these records. One that does not only has a few more sounds ready.
    for (const kind of listedKinds(registry)) for (const id of content.ids(kind)) follow(kind, id);
  }
  return { cues, echoes, tunes, next };
}
