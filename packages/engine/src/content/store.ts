// The run-time content store (data contract 5.1 and 5.6) and world.instantiate (section 5.3).

import {
  defineResource, loadData, Name, Origin, Parent, Transform, type Component, type ComponentInit, type ContentSource,
  type DataOf, type Entity, type Kind, type Plugin, type Registry, type Schema, type World,
} from '../core/index.ts';
import { resolveEntities, type Partial } from './decode.ts';
import {
  contentHash, GameKind, type ChildRecord, type CompiledContent, type ComponentsRecord, type GameSettings, type LevelRecord,
  type PrefabRecord,
} from './kinds.ts';

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const v of Object.values(value as object)) deepFreeze(v);
  }
  return value;
}

/**
 * Compiled content, read-only at run time. Pass it to `createSim({ content })`: it brings the content module's
 * plugin, which installs `world.instantiate`, the level rules and the core actions.
 */
export class Content implements ContentSource {
  #data: CompiledContent;
  #hash: string | undefined;
  readonly #cache = new Map<Kind<any>, Map<string, unknown>>();
  readonly #plugins: readonly Plugin[];
  /** How many times reload has replaced the content. A session that reloaded cannot be replayed from its recording. */
  reloads = 0;

  constructor(data: CompiledContent, makePlugin: (content: Content) => Plugin) {
    this.#data = data;
    this.#plugins = [makePlugin(this)];
  }

  /** The content hash, worked out on first use when the data does not hold it (`content.gen.json` does not). */
  get hash(): string {
    return (this.#hash ??= this.#data.hash ?? contentHash(this.#data));
  }

  get plugins(): readonly Plugin[] {
    return this.#plugins;
  }

  /** The compiled data, as `content.gen.json` holds it. */
  get data(): CompiledContent {
    return this.#data;
  }

  /** A record of an ordinary kind, as frozen data in memory units: `content.get(Cue, 'grunt')`. */
  get<S extends Schema>(kind: Kind<S>, id: string): Readonly<DataOf<S>> {
    let byId = this.#cache.get(kind);
    if (byId === undefined) this.#cache.set(kind, (byId = new Map()));
    let value = byId.get(id);
    if (value === undefined) {
      const json = this.#data.kinds[kind.name]?.[id];
      if (json === undefined) {
        throw new Error(`no ${kind.name} "${id}" in the content.`
          + ` Known: ${this.ids(kind).join(', ') || '(none)'}`);
      }
      value = deepFreeze(loadData(kind.schema, json as Partial, `${kind.name} ${id}`));
      byId.set(id, value);
    }
    return value as Readonly<DataOf<S>>;
  }

  /** The ids of a kind, in name order. */
  ids(kind: Kind<any> | string): string[] {
    return Object.keys(this.#data.kinds[typeof kind === 'string' ? kind : kind.name] ?? {}).sort();
  }

  has(kind: Kind<any> | string, id: string): boolean {
    return this.#data.kinds[typeof kind === 'string' ? kind : kind.name]?.[id] !== undefined;
  }

  /** The game settings from `game.kdl`, or the defaults when there is none. */
  get game(): Readonly<GameSettings> {
    return this.get(GameKind, '');
  }

  /** A flattened prefab, or undefined. */
  prefab(id: string): PrefabRecord | undefined {
    return this.#data.kinds['prefab']?.[id] as PrefabRecord | undefined;
  }

  /** A compiled level, or undefined. */
  level(id: string): LevelRecord | undefined {
    return this.#data.kinds['level']?.[id] as LevelRecord | undefined;
  }

  /**
   * A player-facing text in `language` (default: the game's language), with `{name}` replaced from `values`. A text
   * missing from that language falls back to the default language, then to the id itself.
   */
  text(id: string, values: Record<string, string | number> = {}, language?: string): string {
    const fallback = this.game.language;
    const raw = this.#data.text[language ?? fallback]?.[id] ?? this.#data.text[fallback]?.[id] ?? id;
    return raw.replace(/\{([a-z0-9-_]+)\}/gi, (whole, name: string) =>
      values[name] === undefined ? whole : String(values[name]));
  }

  /** @internal Replaces the data, for reload in development. */
  replace(data: CompiledContent): void {
    this.#data = data;
    this.#hash = undefined;
    this.#cache.clear();
    this.reloads++;
  }
}

/** Where systems find the content and the registry. Rebuilt at start-up, never saved. */
export const ContentRef = defineResource('ContentRef', () => ({
  content: undefined as Content | undefined,
  registry: undefined as Registry | undefined,
}));

/** The content and registry a sim was made with. Throws when the sim has no content. */
export function contentOf(world: World): { content: Content; registry: Registry } {
  const ref = world.resource(ContentRef);
  if (ref.content === undefined || ref.registry === undefined) throw new Error('the sim has no content');
  return { content: ref.content, registry: ref.registry };
}

/** The first entity, in index order, whose `Name` is `name`, or 0. */
export function findByName(world: World, name: string): Entity {
  for (const e of world.query(Name)) if (world.get(e, Name)!.value === name) return e;
  return 0;
}

/** Copies the fields `over` names onto `base`, field by field. A list is replaced whole. */
export function mergeComponents(base: ComponentsRecord, over: ComponentsRecord | undefined): ComponentsRecord {
  const out: ComponentsRecord = {};
  for (const [name, data] of Object.entries(base)) out[name] = { ...data };
  for (const [name, data] of Object.entries(over ?? {})) out[name] = { ...out[name], ...data };
  return out;
}

export interface InstantiateOptions {
  /** Overrides from code, applied last. */
  overrides?: readonly ComponentInit<any>[];
  /** The spawn's place in the level file, or -1. */
  spawn?: number;
  /** Overrides from a level's `spawn` node. */
  spawnOverrides?: ComponentsRecord;
  /** Names the spawn supplies, such as the level's named entities. */
  names?: ReadonlyMap<string, Entity>;
  /** A reserved id to fill, so other entities could name this one first. */
  into?: Entity;
}

/** The components of an entity built from a record, overrides and resolved names, in registration order. */
export function buildParts(
  registry: Registry, components: ComponentsRecord, resolve: (name: string) => Entity,
  overrides: readonly ComponentInit<any>[] = [],
): ComponentInit<any>[] {
  const parts: ComponentInit<any>[] = [];
  for (const c of registry.components) {
    const partial = components[c.name];
    const over = overrides.find((o) => o.component === c);
    if (partial === undefined && over === undefined) continue;
    const data = loadComponent(c, partial ?? {}, resolve);
    if (over?.data !== undefined) {
      for (const [key, value] of Object.entries(over.data)) {
        if (value !== undefined) (data as Record<string, unknown>)[key] = c.schema[key]!.clone(value);
      }
    }
    parts.push(c.with(data));
  }
  return parts;
}

/** Component data in memory from partial JSON, with entity names resolved. */
export function loadComponent<S extends Schema>(c: Component<S>, partial: Partial, resolve: (name: string) => Entity):
DataOf<S> {
  return loadData(c.schema, resolveEntities(c.schema, partial, resolve), c.name);
}

/**
 * Creates an entity, and its children, from a prefab (data contract 5.3). Inside a system the changes are queued and
 * the ids are returned at once. Entity names resolve to `self`, `parent`, each `child`, the names the spawn supplies,
 * then any entity with that `Name`. A name that matches nothing becomes 0.
 */
const EMPTY_PREFAB: PrefabRecord = { components: {}, children: [] };

export function instantiatePrefab(world: World, prefabId: string, options: InstantiateOptions = {}): Entity {
  const { content, registry } = contentOf(world);
  // A scene's drawing spawn names no prefab (E12 design note 5).
  const record = prefabId === '' ? EMPTY_PREFAB : content.prefab(prefabId);
  if (record === undefined) {
    throw new Error(`no prefab "${prefabId}" in the content. Known: ${content.ids('prefab').join(', ') || '(none)'}`);
  }
  const self = options.into ?? world.reserve();
  const seed = Math.floor(world.stream('spawn').next() * 0x100000000) >>> 0;
  const origin = { prefab: prefabId, spawn: options.spawn ?? -1, seed };
  const components = mergeComponents(record.components, options.spawnOverrides);
  build(world, registry, self, 0, { ...record, components }, origin, options.names, options.overrides ?? []);
  return self;
}

function build(
  world: World, registry: Registry, self: Entity, parent: Entity, record: PrefabRecord,
  origin: DataOf<typeof Origin.schema> | undefined, names: ReadonlyMap<string, Entity> | undefined,
  overrides: readonly ComponentInit<any>[],
): void {
  const childIds = record.children.map(() => world.reserve());
  const resolve = (name: string): Entity => {
    if (name === 'self') return self;
    if (name === 'parent') return parent;
    const i = record.children.findIndex((c: ChildRecord) => c.name === name);
    if (i >= 0) return childIds[i]!;
    return names?.get(name) ?? findByName(world, name);
  };
  const parts = buildParts(registry, record.components, resolve, overrides);
  if (parent !== 0) parts.push(Parent.with({ entity: parent }));
  if (origin !== undefined) parts.push(Origin.with(origin));
  world.spawnInto(self, parts);
  record.children.forEach((child, i) => build(world, registry, childIds[i]!, self, child, undefined, names, []));
}

/** True when the record writes a Transform, for spawns that place entities at an anchor. */
export function hasTransform(components: ComponentsRecord): boolean {
  return components[Transform.name] !== undefined;
}
