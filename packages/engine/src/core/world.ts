// The world (data contract 4.2 and 4.3): component stores, cached queries, queued changes, hooks, and access to
// events, commands, random streams and resources.

import { Entities, indexOf, type Entity } from './entity.ts';
import { EventLog } from './events.ts';
import { CommandQueue, type Delivered } from './commands.ts';
import { Streams, type Random } from './random.ts';
import {
  createData, type CommandType, type Component, type ComponentInit, type DataOf, type EventType, type Resource,
  type Schema,
} from './schema.ts';

/** Called just after a component is attached, or just before it is dropped. */
export type Hook<S extends Schema = Schema> = (entity: Entity, data: DataOf<S>) => void;

/** What `spawn` accepts for each component: the component itself for its defaults, or `Component.with({...})`. */
export type SpawnPart = Component<any> | ComponentInit<any>;

/** The live data of one component type, indexed by entity index. */
export class Store {
  readonly id: number;
  readonly component: Component;
  readonly data: (unknown | undefined)[] = [];
  readonly queries: Query[] = [];
  readonly addHooks: Hook[] = [];
  readonly removeHooks: Hook[] = [];
  count = 0;

  constructor(id: number, component: Component) {
    this.id = id;
    this.component = component;
  }
}

/** A cached query. Iterating it visits entities in ascending index order. */
export class Query implements Iterable<Entity> {
  readonly #world: World;
  readonly #with: readonly Store[];
  readonly #without: readonly Store[];
  readonly #members = new Set<number>();
  #list: Entity[] = [];
  #dirty = false;

  /** @internal Use `world.query`. */
  constructor(world: World, withStores: readonly Store[], withoutStores: readonly Store[]) {
    this.#world = world;
    this.#with = withStores;
    this.#without = withoutStores;
  }

  [Symbol.iterator](): Iterator<Entity> {
    // A small iterator class is about five times faster in for-of than handing out the array's own iterator.
    return new ListIterator(this.entities());
  }

  /** The matching entities in ascending index order. The array is not changed later; a change makes a new one. */
  entities(): readonly Entity[] {
    if (this.#dirty) {
      const indices = [...this.#members].sort((a, b) => a - b);
      this.#list = indices.map((i) => this.#world.entityAt(i));
      this.#dirty = false;
    }
    return this.#list;
  }

  /** How many entities match. */
  get size(): number {
    return this.#members.size;
  }

  /** The first matching entity in index order, or 0. */
  first(): Entity {
    return this.entities()[0] ?? 0;
  }

  /** The same query, also leaving out entities that have any of `components`. */
  without(...components: Component<any>[]): Query {
    return this.#world.queryOf(
      this.#with.map((s) => s.component),
      [...this.#without.map((s) => s.component), ...components],
    );
  }

  /** @internal */
  matches(index: number): boolean {
    for (const s of this.#with) if (s.data[index] === undefined) return false;
    for (const s of this.#without) if (s.data[index] !== undefined) return false;
    return true;
  }

  /** @internal Re-checks one entity after its components changed. */
  update(index: number): void {
    const has = this.#members.has(index);
    if (this.matches(index)) {
      if (!has) { this.#members.add(index); this.#dirty = true; }
    } else if (has) {
      this.#members.delete(index);
      this.#dirty = true;
    }
  }

  /** @internal Fills the query from the stores, when it is made after entities exist. */
  fill(end: number): void {
    const smallest = [...this.#with].sort((a, b) => a.count - b.count)[0];
    for (let i = 1; i < end; i++) {
      if (smallest !== undefined && smallest.data[i] === undefined) continue;
      if (this.#world.entityAt(i) !== 0 && this.matches(i)) this.#members.add(i);
    }
    this.#dirty = true;
  }

  /** @internal */
  clear(): void {
    this.#members.clear();
    this.#list = [];
    this.#dirty = false;
  }
}

class ListIterator implements Iterator<Entity> {
  readonly list: readonly Entity[];
  at = 0;
  // One result object, reused for each step. for-of and spreading read it at once, so reuse is safe there.
  readonly result: { value: Entity; done: boolean } = { value: 0, done: false };

  constructor(list: readonly Entity[]) {
    this.list = list;
  }

  next(): IteratorResult<Entity> {
    const r = this.result;
    if (this.at < this.list.length) r.value = this.list[this.at++]!;
    else { r.value = 0; r.done = true; }
    return r as IteratorResult<Entity>;
  }
}

type Op =
  | { readonly kind: 'spawn'; readonly entity: Entity; readonly parts: readonly SpawnPart[] }
  | { readonly kind: 'add'; readonly entity: Entity; readonly store: Store; readonly data: unknown }
  | { readonly kind: 'remove'; readonly entity: Entity; readonly store: Store }
  | { readonly kind: 'despawn'; readonly entity: Entity };

/** Creates an entity from a prefab. The content module installs one; see `world.instantiate`. */
export type Instantiator = (world: World, prefab: string, overrides: readonly ComponentInit<any>[]) => Entity;

/** What the sim hands the world when it is made. */
export interface WorldSetup {
  components: readonly Component[];
  resources: readonly Resource[];
  seed: number;
  dt: number;
}

/** The world: every entity, component, resource, event and command of one game. */
export class World {
  /** The number of the tick that is running, or of the next tick to run. */
  tick = 0;
  /** The length of one fixed tick, in seconds. */
  readonly dt: number;
  readonly seed: number;

  /** @internal */ readonly entitiesAlloc = new Entities();
  /** @internal */ readonly eventLog = new EventLog();
  /** @internal */ readonly commandQueue = new CommandQueue();
  /** @internal */ readonly streams: Streams;
  /** @internal */ readonly stores: readonly Store[];
  /** @internal */ readonly resourceValues = new Map<Resource, unknown>();

  readonly #storeOf = new Map<Component, Store>();
  readonly #queries = new Map<string, Query>();
  readonly #queue: Op[] = [];
  #system: string | undefined;
  #locked: string | undefined;
  #instantiator: Instantiator | undefined;

  constructor(setup: WorldSetup) {
    this.dt = setup.dt;
    this.seed = setup.seed >>> 0;
    this.streams = new Streams(this.seed);
    this.stores = setup.components.map((c, i) => new Store(i, c));
    for (const s of this.stores) this.#storeOf.set(s.component, s);
    for (const r of setup.resources) this.resourceValues.set(r, r.create());
  }

  // -------------------------------------------------------------------------------------------------------------
  // Entities and components

  /** Creates an entity. Inside a system the components are attached when the system returns. */
  spawn(...parts: SpawnPart[]): Entity {
    this.#checkUnlocked('spawn');
    for (const p of parts) this.#store(p.type === 'component' ? p : p.component);
    const entity = this.entitiesAlloc.allocate();
    this.#apply({ kind: 'spawn', entity, parts });
    return entity;
  }

  /**
   * Creates an entity from a prefab in the loaded content, with code overrides applied last (data contract 5.3).
   * Queued inside a system like `spawn`. Children named in the prefab are created with it.
   */
  instantiate(prefab: string, ...overrides: ComponentInit<any>[]): Entity {
    this.#checkUnlocked('instantiate');
    if (this.#instantiator === undefined) {
      throw new Error(`cannot instantiate "${prefab}": the sim has no content. Pass content to createSim`);
    }
    return this.#instantiator(this, prefab, overrides);
  }

  /** @internal The content module calls this once, at start-up. */
  setInstantiator(fn: Instantiator): void {
    this.#instantiator = fn;
  }

  /** @internal Allocates an id with no components, so names can point at it before it is filled. */
  reserve(): Entity {
    this.#checkUnlocked('spawn');
    return this.entitiesAlloc.allocate();
  }

  /** @internal Attaches the components of a reserved entity, as `spawn` would. Queued inside a system. */
  spawnInto(entity: Entity, parts: readonly SpawnPart[]): void {
    this.#checkUnlocked('spawn');
    for (const p of parts) this.#store(p.type === 'component' ? p : p.component);
    this.#apply({ kind: 'spawn', entity, parts });
  }

  /** Attaches a component, replacing it if the entity has it. */
  add<S extends Schema>(entity: Entity, component: Component<S>, data?: Partial<DataOf<S>>): void {
    this.#checkUnlocked('add');
    this.#checkAlive(entity, `add ${component.name} to`);
    this.#apply({ kind: 'add', entity, store: this.#store(component), data: component.create(data) });
  }

  /** Drops a component. Removing one the entity does not have does nothing. */
  remove(entity: Entity, component: Component<any>): void {
    this.#checkUnlocked('remove');
    this.#apply({ kind: 'remove', entity, store: this.#store(component) });
  }

  /** Despawns an entity, and first every entity whose `Parent` is it. A dead or stale id does nothing. */
  despawn(entity: Entity): void {
    this.#checkUnlocked('despawn');
    this.#apply({ kind: 'despawn', entity });
  }

  /** False for id 0 and for stale ids. */
  isAlive(entity: Entity): boolean {
    return this.entitiesAlloc.isAlive(entity);
  }

  /** How many entities are alive. */
  get count(): number {
    return this.entitiesAlloc.count;
  }

  has(entity: Entity, component: Component<any>): boolean {
    return this.get(entity, component) !== undefined;
  }

  /** The live component data, or undefined for a dead entity or a missing component. */
  get<S extends Schema>(entity: Entity, component: Component<S>): DataOf<S> | undefined {
    if (!this.entitiesAlloc.isAlive(entity)) return undefined;
    return this.#store(component).data[indexOf(entity)] as DataOf<S> | undefined;
  }

  /** The live component data. Throws, naming the entity and component, when it is missing. */
  need<S extends Schema>(entity: Entity, component: Component<S>): DataOf<S> {
    const data = this.get(entity, component);
    if (data === undefined) {
      const why = this.isAlive(entity) ? `has no ${component.name}` : 'is not alive';
      throw new Error(`entity ${entity} ${why}`);
    }
    return data;
  }

  /** The cached query for entities that have every one of `components`. */
  query(...components: Component<any>[]): Query {
    return this.queryOf(components, []);
  }

  /** @internal */
  queryOf(withs: readonly Component<any>[], withouts: readonly Component<any>[]): Query {
    const withStores = [...new Set(withs.map((c) => this.#store(c)))].sort((a, b) => a.id - b.id);
    const withoutStores = [...new Set(withouts.map((c) => this.#store(c)))].sort((a, b) => a.id - b.id);
    const key = `${withStores.map((s) => s.id).join(',')}|${withoutStores.map((s) => s.id).join(',')}`;
    let query = this.#queries.get(key);
    if (query === undefined) {
      query = new Query(this, withStores, withoutStores);
      for (const s of new Set([...withStores, ...withoutStores])) s.queries.push(query);
      query.fill(this.entitiesAlloc.end);
      this.#queries.set(key, query);
    }
    return query;
  }

  /** Calls `hook` just after `component` is attached to any entity. Returns a function that stops it. */
  onAdd<S extends Schema>(component: Component<S>, hook: Hook<S>): () => void {
    return listen(this.#store(component).addHooks, hook as Hook);
  }

  /** Calls `hook` just before `component` is dropped from any entity. Returns a function that stops it. */
  onRemove<S extends Schema>(component: Component<S>, hook: Hook<S>): () => void {
    return listen(this.#store(component).removeHooks, hook as Hook);
  }

  /** @internal The id living at an index, or 0. */
  entityAt(index: number): Entity {
    return this.entitiesAlloc.idAt(index);
  }

  // -------------------------------------------------------------------------------------------------------------
  // Events, commands, random numbers and resources

  /** Raises an event. Systems read it with `world.events`; listeners outside the sim hear it after the tick. */
  emit<S extends Schema>(type: EventType<S>, data: Partial<DataOf<S>>): void {
    this.#checkUnlocked('emit');
    this.eventLog.emit(type, data, this.tick);
  }

  /** The events of `type` this system has not yet seen, oldest first. Only inside a system. */
  events<S extends Schema>(type: EventType<S>): readonly DataOf<S>[] {
    if (this.#system === undefined) {
      throw new Error(`world.events(${type.name}) is only for systems: outside one, use sim.on`);
    }
    return this.eventLog.read(this.#system, type);
  }

  /** This tick's commands of `type`, ordered by player then send order. */
  commands<S extends Schema>(type: CommandType<S>): readonly Delivered<DataOf<S>>[] {
    return this.commandQueue.read(type);
  }

  /** A number from 0 up to but not including 1. Inside a system it comes from that system's own stream. */
  random(): number {
    return this.streams.get(this.#system === undefined ? 'world' : `system:${this.#system}`).next();
  }

  /** A named random stream shared across systems: `world.stream('loot')`. */
  stream(name: string): Random {
    return this.streams.get(name);
  }

  /** The value of a resource. */
  resource<T>(resource: Resource<T>): T {
    if (!this.resourceValues.has(resource)) {
      throw new Error(`resource ${resource.name} is not registered: add it to a plugin's resources`);
    }
    return this.resourceValues.get(resource) as T;
  }

  // -------------------------------------------------------------------------------------------------------------
  // For the sim

  /** @internal The name of the running system, if any. */
  get system(): string | undefined {
    return this.#system;
  }

  /** @internal Runs `fn` as system `name`, then applies the changes it queued. */
  runSystem(name: string, fn: () => void): void {
    this.#system = name;
    try {
      fn();
    } finally {
      this.#system = undefined;
    }
    this.flush();
  }

  /** @internal Applies queued changes in the order they were made. */
  flush(): void {
    for (let i = 0; i < this.#queue.length; i++) this.#applyNow(this.#queue[i]!);
    this.#queue.length = 0;
  }

  /** @internal Runs `fn` with the world closed to changes. `who` names the caller in the error. */
  locked(who: string, fn: () => void): void {
    const before = this.#locked;
    this.#locked = who;
    try {
      fn();
    } finally {
      this.#locked = before;
    }
  }

  /** @internal Removes every entity, calling remove hooks, and empties events, commands and streams. */
  clearAll(): void {
    const end = this.entitiesAlloc.end;
    for (let i = 1; i < end; i++) {
      const e = this.entitiesAlloc.idAt(i);
      if (e !== 0) this.#detachAll(e);
    }
    for (const q of this.#queries.values()) q.clear();
  }

  /** @internal Attaches loaded components with no queueing, then calls add hooks in ascending entity order. */
  attachLoaded(rows: ReadonlyMap<number, { store: Store; data: unknown }[]>): void {
    const indices = [...rows.keys()].sort((a, b) => a - b);
    for (const index of indices) {
      const list = rows.get(index)!.slice().sort((a, b) => a.store.id - b.store.id);
      for (const { store, data } of list) this.#attach(index, store, data);
    }
    for (const index of indices) {
      const entity = this.entitiesAlloc.idAt(index);
      for (const { store, data } of rows.get(index)!.slice().sort((a, b) => a.store.id - b.store.id)) {
        for (const hook of store.addHooks) hook(entity, data as DataOf<Schema>);
      }
    }
  }

  /** @internal The store of a registered component. */
  storeOf(component: Component<any>): Store {
    return this.#store(component);
  }

  // -------------------------------------------------------------------------------------------------------------

  #store(component: Component<any>): Store {
    const store = this.#storeOf.get(component);
    if (store === undefined) {
      throw new Error(`component ${component.name} is not registered: add it to a plugin's components`);
    }
    return store;
  }

  #checkUnlocked(what: string): void {
    if (this.#locked !== undefined) throw new Error(`cannot ${what} from ${this.#locked}: it must not change the world`);
  }

  #checkAlive(entity: Entity, what: string): void {
    if (!this.entitiesAlloc.isAlive(entity)) throw new Error(`cannot ${what} entity ${entity}: it is not alive`);
  }

  #apply(op: Op): void {
    if (this.#system !== undefined) this.#queue.push(op);
    else this.#applyNow(op);
  }

  #applyNow(op: Op): void {
    if (!this.entitiesAlloc.isAlive(op.entity)) return; // despawned earlier in the same queue
    const index = indexOf(op.entity);
    switch (op.kind) {
      case 'spawn': {
        const attached: [Store, unknown][] = [];
        for (const part of op.parts) {
          const init = part.type === 'component' ? { component: part, data: undefined } : part;
          const store = this.#store(init.component);
          const data = createData(init.component.schema, init.data);
          if (store.data[index] !== undefined) this.#detach(op.entity, store);
          this.#attach(index, store, data);
          attached.push([store, data]);
        }
        for (const [store, data] of attached) this.#added(op.entity, store, data);
        break;
      }
      case 'add': {
        if (op.store.data[index] !== undefined) this.#detach(op.entity, op.store);
        this.#attach(index, op.store, op.data);
        this.#added(op.entity, op.store, op.data);
        break;
      }
      case 'remove':
        if (op.store.data[index] !== undefined) this.#detach(op.entity, op.store);
        break;
      case 'despawn':
        this.#despawnTree(op.entity);
        break;
    }
  }

  #attach(index: number, store: Store, data: unknown): void {
    store.data[index] = data;
    store.count++;
    for (const q of store.queries) q.update(index);
  }

  #added(entity: Entity, store: Store, data: unknown): void {
    if (store.component.name === 'Parent') this.#checkParentCycle(entity);
    for (const hook of store.addHooks) hook(entity, data as DataOf<Schema>);
  }

  #detach(entity: Entity, store: Store): void {
    const index = indexOf(entity);
    const data = store.data[index];
    for (const hook of store.removeHooks) hook(entity, data as DataOf<Schema>);
    store.data[index] = undefined;
    store.count--;
    for (const q of store.queries) q.update(index);
  }

  #detachAll(entity: Entity): void {
    const index = indexOf(entity);
    for (const store of this.stores) if (store.data[index] !== undefined) this.#detach(entity, store);
  }

  /** Children first, in ascending index order, then the entity itself. */
  #despawnTree(entity: Entity): void {
    if (!this.entitiesAlloc.isAlive(entity)) return;
    for (const child of this.#childrenOf(entity)) this.#despawnTree(child);
    this.#detachAll(entity);
    this.entitiesAlloc.free(entity);
  }

  #childrenOf(entity: Entity): Entity[] {
    const parents = this.stores.find((s) => s.component.name === 'Parent');
    if (parents === undefined || parents.count === 0) return [];
    const out: Entity[] = [];
    const end = this.entitiesAlloc.end;
    for (let i = 1; i < end; i++) {
      const p = parents.data[i] as { entity: Entity } | undefined;
      if (p !== undefined && p.entity === entity) out.push(this.entitiesAlloc.idAt(i));
    }
    return out;
  }

  #checkParentCycle(entity: Entity): void {
    const parents = this.stores.find((s) => s.component.name === 'Parent')!;
    let at = entity;
    for (let steps = 0; steps <= this.entitiesAlloc.end; steps++) {
      const p = parents.data[indexOf(at)] as { entity: Entity } | undefined;
      if (p === undefined || !this.entitiesAlloc.isAlive(p.entity)) return;
      if (p.entity === entity) throw new Error(`Parent of entity ${entity} makes a cycle`);
      at = p.entity;
    }
  }
}

function listen(list: Hook[], hook: Hook): () => void {
  list.push(hook);
  return () => {
    const i = list.indexOf(hook);
    if (i >= 0) list.splice(i, 1);
  };
}
