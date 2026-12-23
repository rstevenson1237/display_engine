// The value types and the define functions (data contract sections 3.1 to 3.3).
//
// A schema is a record of fields. One schema gives the type in code, the default data, the save format and, from E2,
// the way the data is written in a KDL file. The list of field kinds is closed: there is no "any", map or union type.

import { Quaternion, Vector2, Vector3 } from 'three';
import { setEulerYXZ } from './same-maths.ts';
import type { World } from './world.ts';

/** The closed list of field kinds (data contract 3.1). */
export type FieldKind =
  | 'num' | 'int' | 'bool' | 'str' | 'oneOf' | 'angle' | 'color' | 'vec2' | 'vec3' | 'rot' | 'entity' | 'ref'
  | 'list' | 'struct' | 'maybe' | 'file';

/** A value as it is written in a save: plain JSON. */
export type SaveValue = number | boolean | string | null | SaveValue[] | { [key: string]: SaveValue };

interface Codec<T> {
  clone(value: T): T;
  save(value: T, path: string): SaveValue;
  load(json: SaveValue, path: string): T;
}

/** Extra facts about a field that E2's KDL reader needs. */
export interface FieldInfo {
  /** For `oneOf`: the allowed values, in order. */
  values?: readonly string[];
  /** For `ref`: the content kind the reference points into. */
  refKind?: string;
  /** For `list` and `maybe`: the field each item uses. */
  item?: Field<unknown>;
  /** For `list`: the child node name for each item of a list of structs. */
  each?: string;
  /** For `struct`: the fields of the struct. */
  fields?: Schema;
  /** For `struct`: fields that may be written as arguments of the struct's node, in order. */
  args?: readonly string[];
}

/** One field of a schema. Build fields with `t`; do not construct this class directly. */
export class Field<T> {
  readonly kind: FieldKind;
  /** True for a state field, which changes during play (data contract 3.2). Entity fields are always state. */
  readonly isState: boolean;
  readonly info: FieldInfo;
  readonly #default: T;
  readonly #codec: Codec<T>;

  constructor(kind: FieldKind, defaultValue: T, codec: Codec<T>, info: FieldInfo = {}, isState = false) {
    this.kind = kind;
    this.#default = defaultValue;
    this.#codec = codec;
    this.info = info;
    this.isState = isState || kind === 'entity';
  }

  /** Marks the field as state: it changes during play, and reload in development leaves it alone. */
  state(): Field<T> {
    return new Field(this.kind, this.#default, this.#codec, this.info, true);
  }

  /** A fresh copy of the default. No two entities share a vector or a list. */
  create(): T {
    return this.#codec.clone(this.#default);
  }

  /** A deep copy of a value of this field. */
  clone(value: T): T {
    return this.#codec.clone(value);
  }

  /** The value as plain JSON. Throws on NaN or infinity, naming `path`. */
  save(value: T, path: string): SaveValue {
    return this.#codec.save(value, path);
  }

  /** A new value read back from plain JSON. */
  load(json: SaveValue, path: string): T {
    return this.#codec.load(json, path);
  }
}

/** A record of named fields. */
export type Schema = Record<string, Field<any>>;

/** The value type a field holds. */
export type FieldValue<F> = F extends Field<infer T> ? T : never;

/** The data a schema describes: one value per field. */
export type DataOf<S extends Schema> = { [K in keyof S]: FieldValue<S[K]> };

// ---------------------------------------------------------------------------------------------------------------
// Codecs

function finite(value: number, path: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`cannot save ${path}: ${String(value)} is not a finite number`);
  }
  return value === 0 ? 0 : value; // negative zero is saved as zero
}

function expectNumber(json: SaveValue, path: string): number {
  if (typeof json !== 'number') throw new Error(`cannot load ${path}: expected a number, found ${JSON.stringify(json)}`);
  return json;
}

function expectArray(json: SaveValue, length: number, path: string): number[] {
  if (!Array.isArray(json) || json.length !== length || json.some((n) => typeof n !== 'number')) {
    throw new Error(`cannot load ${path}: expected ${length} numbers, found ${JSON.stringify(json)}`);
  }
  return json as number[];
}

const numberCodec: Codec<number> = {
  clone: (v) => v,
  save: (v, path) => finite(v, path),
  load: (j, path) => expectNumber(j, path),
};

const intCodec: Codec<number> = {
  clone: (v) => v,
  save: (v, path) => {
    finite(v, path);
    if (!Number.isInteger(v)) throw new Error(`cannot save ${path}: ${v} is not a whole number`);
    return v === 0 ? 0 : v;
  },
  load: (j, path) => expectNumber(j, path),
};

const boolCodec: Codec<boolean> = {
  clone: (v) => v,
  save: (v) => v,
  load: (j, path) => {
    if (typeof j !== 'boolean') throw new Error(`cannot load ${path}: expected #true or #false`);
    return j;
  },
};

const stringCodec: Codec<string> = {
  clone: (v) => v,
  save: (v) => v,
  load: (j, path) => {
    if (typeof j !== 'string') throw new Error(`cannot load ${path}: expected text, found ${JSON.stringify(j)}`);
    return j;
  },
};

const vec2Codec: Codec<Vector2> = {
  clone: (v) => new Vector2(v.x, v.y),
  save: (v, path) => [finite(v.x, `${path}.x`), finite(v.y, `${path}.y`)],
  load: (j, path) => {
    const [x, y] = expectArray(j, 2, path) as [number, number];
    return new Vector2(x, y);
  },
};

const vec3Codec: Codec<Vector3> = {
  clone: (v) => new Vector3(v.x, v.y, v.z),
  save: (v, path) => [finite(v.x, `${path}.x`), finite(v.y, `${path}.y`), finite(v.z, `${path}.z`)],
  load: (j, path) => {
    const [x, y, z] = expectArray(j, 3, path) as [number, number, number];
    return new Vector3(x, y, z);
  },
};

const rotCodec: Codec<Quaternion> = {
  clone: (q) => new Quaternion(q.x, q.y, q.z, q.w),
  save: (q, path) => [
    finite(q.x, `${path}.x`), finite(q.y, `${path}.y`), finite(q.z, `${path}.z`), finite(q.w, `${path}.w`),
  ],
  load: (j, path) => {
    const [x, y, z, w] = expectArray(j, 4, path) as [number, number, number, number];
    return new Quaternion(x, y, z, w);
  },
};

/** A data file read by the content compiler (E12 design note 2.1): its path and its parsed data. */
export interface FileData {
  readonly path: string;
  readonly data: SaveValue;
}

const fileCodec: Codec<FileData | null> = {
  // File data is read-only once compiled, so copies share it.
  clone: (v) => v,
  save: (v) => (v === null ? null : { path: v.path, data: v.data }),
  load: (j, path) => {
    if (j === null) return null;
    if (typeof j !== 'object' || Array.isArray(j) || typeof j['path'] !== 'string' || !('data' in j)) {
      throw new Error(`cannot load ${path}: expected a file's path and data`);
    }
    return { path: j['path'], data: j['data']! };
  },
};

function listCodec<T>(item: Field<T>): Codec<T[]> {
  return {
    clone: (v) => v.map((x) => item.clone(x)),
    save: (v, path) => v.map((x, i) => item.save(x, `${path}[${i}]`)),
    load: (j, path) => {
      if (!Array.isArray(j)) throw new Error(`cannot load ${path}: expected a list`);
      return j.map((x, i) => item.load(x, `${path}[${i}]`));
    },
  };
}

function maybeCodec<T>(item: Field<T>): Codec<T | null> {
  return {
    clone: (v) => (v === null ? null : item.clone(v)),
    save: (v, path) => (v === null ? null : item.save(v, path)),
    load: (j, path) => (j === null ? null : item.load(j, path)),
  };
}

function structCodec<S extends Schema>(fields: S): Codec<DataOf<S>> {
  return {
    clone: (v) => cloneData(fields, v),
    save: (v, path) => saveData(fields, v, path),
    load: (j, path) => loadData(fields, j, path),
  };
}

/** A deep copy of data described by `schema`. */
export function cloneData<S extends Schema>(schema: S, data: DataOf<S>): DataOf<S> {
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(schema)) out[key] = schema[key]!.clone(data[key]);
  return out as DataOf<S>;
}

/** Default data for `schema`, with `overrides` copied over the named fields. */
export function createData<S extends Schema>(schema: S, overrides?: Partial<DataOf<S>>): DataOf<S> {
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(schema)) {
    const field = schema[key]!;
    const given = overrides?.[key];
    out[key] = given === undefined ? field.create() : field.clone(given);
  }
  return out as DataOf<S>;
}

/** Data as plain JSON, with fields in schema order. `path` names the owner in error messages. */
export function saveData<S extends Schema>(schema: S, data: DataOf<S>, path: string): { [key: string]: SaveValue } {
  const out: { [key: string]: SaveValue } = {};
  for (const key of Object.keys(schema)) out[key] = schema[key]!.save(data[key], `${path}.${key}`);
  return out;
}

/** Data read back from plain JSON. A field missing from the JSON takes its default. */
export function loadData<S extends Schema>(schema: S, json: SaveValue, path: string): DataOf<S> {
  if (json === null || typeof json !== 'object' || Array.isArray(json)) {
    throw new Error(`cannot load ${path}: expected an object`);
  }
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(schema)) {
    const field = schema[key]!;
    const value = json[key];
    out[key] = value === undefined ? field.create() : field.load(value, `${path}.${key}`);
  }
  return out as DataOf<S>;
}

// ---------------------------------------------------------------------------------------------------------------
// Builders. The argument is the default, in memory units: metres, seconds and radians.

function parseColor(value: string | number): number {
  if (typeof value === 'number') return value & 0xffffff;
  const match = /^#([0-9a-fA-F]{6})$/.exec(value);
  if (!match) throw new Error(`t.color: "${value}" is not a colour written as #rrggbb`);
  return Number.parseInt(match[1]!, 16);
}

/** The field builders. The second argument of each define function is a record of these. */
export const t = {
  /** A number. */
  num: (value = 0) => new Field<number>('num', value, numberCodec),
  /** A whole number. */
  int: (value = 0) => new Field<number>('int', value, intCodec),
  /** Yes or no. */
  bool: (value = false) => new Field<boolean>('bool', value, boolCodec),
  /** Text. */
  str: (value = '') => new Field<string>('str', value, stringCodec),
  /** One of a set of strings. The default is the first. */
  oneOf: <const V extends string>(...values: [V, ...V[]]) =>
    new Field<V>('oneOf', values[0], stringCodec as unknown as Codec<V>, { values }),
  /** An angle, in radians in memory and degrees in KDL. */
  angle: (radians = 0) => new Field<number>('angle', radians, numberCodec),
  /** A colour as 0xRRGGBB. The default may be written `'#rrggbb'`. */
  color: (value: string | number = 0xffffff) => new Field<number>('color', parseColor(value), intCodec),
  /** A three.js `Vector2`. */
  vec2: (x = 0, y = 0) => new Field<Vector2>('vec2', new Vector2(x, y), vec2Codec),
  /** A three.js `Vector3`. */
  vec3: (x = 0, y = 0, z = 0) => new Field<Vector3>('vec3', new Vector3(x, y, z), vec3Codec),
  /** A three.js `Quaternion`. The default is given as angles in radians about x, y and z, applied y, then x, then z. */
  rot: (x = 0, y = 0, z = 0) =>
    new Field<Quaternion>('rot', setEulerYXZ(new Quaternion(), x, y, z), rotCodec),
  /** An entity id, or 0 for none. Always a state field. */
  entity: () => new Field<number>('entity', 0, intCodec),
  /** The id of a record of a content kind. */
  ref: (kind: string, value = '') => new Field<string>('ref', value, stringCodec, { refKind: kind }),
  /** A list of values of one field type. */
  list: <T>(item: Field<T>, options: { each?: string; value?: T[] } = {}) => {
    const info: FieldInfo = { item: item as Field<unknown> };
    if (options.each !== undefined) info.each = options.each;
    return new Field<T[]>('list', options.value ?? [], listCodec(item), info);
  },
  /** A plain object with its own fields. */
  struct: <S extends Schema>(fields: S, options: { args?: string[] } = {}) => {
    const args = options.args ?? [];
    checkArgs('struct', fields, args);
    return new Field<DataOf<S>>('struct', createData(fields), structCodec(fields), { fields, args });
  },
  /**
   * A data file: written in KDL as a path, compiled to the file's parsed data (E12 design note 2.1). For kinds and
   * generator settings; a component holding one would put the whole file in every save.
   */
  file: () => new Field<FileData | null>('file', null, fileCodec),
  /** A value or null. */
  maybe: <T>(item: Field<T>, value: T | null = null) =>
    new Field<T | null>('maybe', value, maybeCodec(item), { item: item as Field<unknown> }),
};

// ---------------------------------------------------------------------------------------------------------------
// Define functions

function checkArgs(owner: string, schema: Schema, args: readonly string[]): void {
  for (const name of args) {
    if (!(name in schema)) throw new Error(`${owner}: args names "${name}", which is not a field`);
  }
}

/** Initial data for one component of a new entity: `Health.with({ hp: 60 })`. */
export interface ComponentInit<S extends Schema = Schema> {
  readonly type: 'init';
  readonly component: Component<S>;
  readonly data: Partial<DataOf<S>> | undefined;
}

/** A component type: plain data attached to an entity. */
export interface Component<S extends Schema = Schema> {
  readonly type: 'component';
  readonly name: string;
  readonly schema: S;
  /** Fields that may be written as KDL arguments, in order. */
  readonly args: readonly string[];
  /** False for data rebuilt from other data, which saves leave out. */
  readonly saved: boolean;
  /** The saved data's version: 1, or higher once the schema changed in a way old saves need help with (E15). */
  readonly version: number;
  /** Steps that bring saved data of an older version up one version, by the version they start from. */
  readonly migrate: Readonly<Record<number, Migration>>;
  /** Initial data for `world.spawn`, with the named fields overridden. */
  with(data?: Partial<DataOf<S>>): ComponentInit<S>;
  /** Default data with the named fields overridden. */
  create(data?: Partial<DataOf<S>>): DataOf<S>;
}

/** Turns saved data (JSON, not memory values) of one version into the next version's (E15 design note 2). */
export type Migration = (data: { [key: string]: SaveValue }) => { [key: string]: SaveValue };

/** A version and the steps up to it, for a component, a resource or a command. */
export interface VersionOptions {
  /** A whole number from 1. Default 1. */
  version?: number;
  /** One step for each version from 1 up to `version - 1`, keyed by the version it starts from. */
  migrate?: Record<number, Migration>;
}

export interface ComponentOptions extends VersionOptions {
  args?: string[];
  saved?: boolean;
}

/** Checks a version and its steps, and returns them filled. Throws, naming the missing step. */
export function checkVersion(what: string, options: VersionOptions): { version: number; migrate: Record<number, Migration> } {
  const version = options.version ?? 1;
  if (!Number.isInteger(version) || version < 1) throw new Error(`${what}: version must be a whole number from 1, not ${version}`);
  const migrate = options.migrate ?? {};
  for (let v = 1; v < version; v++) {
    if (typeof migrate[v] !== 'function') {
      throw new Error(`${what} is version ${version} but has no migrate step from version ${v}: add migrate: { ${v}: (old) => ... }`);
    }
  }
  return { version, migrate };
}

/** Defines a component. Its KDL node name is its name in kebab case: `CharacterBody` is `character-body`. */
export function defineComponent<S extends Schema>(name: string, schema: S, options: ComponentOptions = {}):
Component<S> {
  const args = options.args ?? [];
  checkArgs(`component ${name}`, schema, args);
  const component: Component<S> = {
    type: 'component',
    name,
    schema,
    args,
    saved: options.saved ?? true,
    ...checkVersion(`component ${name}`, options),
    with: (data) => ({ type: 'init', component, data }),
    create: (data) => createData(schema, data),
  };
  return component;
}

/** An event type: a fact raised during a tick. */
export interface EventType<S extends Schema = Schema> {
  readonly type: 'event';
  readonly name: string;
  readonly schema: S;
}

/** Defines an event type. */
export function defineEvent<S extends Schema>(name: string, schema: S): EventType<S> {
  return { type: 'event', name, schema };
}

/** A command type: a player's intent as data. */
export interface CommandType<S extends Schema = Schema> {
  readonly type: 'command';
  readonly name: string;
  readonly schema: S;
  /** The version of saved commands (pending ones in a snapshot): see `Component.version`. */
  readonly version: number;
  readonly migrate: Readonly<Record<number, Migration>>;
}

/** Defines a command type. */
export function defineCommand<S extends Schema>(name: string, schema: S, options: VersionOptions = {}): CommandType<S> {
  return { type: 'command', name, schema, ...checkVersion(`command ${name}`, options) };
}

/** A resource: one shared value per world. A resource with a schema is saved; one made by a function is not. */
export interface Resource<T = unknown> {
  readonly type: 'resource';
  readonly name: string;
  /** The schema, for a saved resource. */
  readonly schema: Schema | undefined;
  /** The saved data's version: see `Component.version`. */
  readonly version: number;
  readonly migrate: Readonly<Record<number, Migration>>;
  /** Makes the starting value. */
  create(): T;
}

/**
 * Defines a resource. Give a schema for game state, which is saved: `defineResource('Score', { kills: t.int() })`.
 * Give a function for a value rebuilt at start-up and not saved, such as a cache.
 */
export function defineResource<S extends Schema>(name: string, schema: S, options?: VersionOptions): Resource<DataOf<S>>;
export function defineResource<T>(name: string, create: () => T): Resource<T>;
export function defineResource(name: string, source: Schema | (() => unknown), options: VersionOptions = {}): Resource {
  if (typeof source === 'function') return { type: 'resource', name, schema: undefined, version: 1, migrate: {}, create: source };
  return { type: 'resource', name, schema: source, ...checkVersion(`resource ${name}`, options), create: () => createData(source) };
}

/** A content kind: named records in KDL files. E2 reads and checks them. */
export interface Kind<S extends Schema = Schema> {
  readonly type: 'kind';
  readonly name: string;
  readonly schema: S;
  readonly args: readonly string[];
  /** See `KindOptions.check`. */
  check?(data: DataOf<S>): string[];
}

export interface KindOptions<S extends Schema> {
  /** Fields that may be written as arguments after the id, in order. */
  args?: string[];
  /**
   * Finds mistakes that single fields cannot show, such as two fields that exclude each other. The content compiler runs
   * it on each record whose fields are right, and reports every message as an error at the record.
   */
  check?(data: DataOf<S>): string[];
}

/** Defines a content kind: `defineKind('cue', { bus: t.oneOf('effects', 'music') })`. */
export function defineKind<S extends Schema>(name: string, schema: S, options: KindOptions<S> = {}): Kind<S> {
  const args = options.args ?? [];
  checkArgs(`kind ${name}`, schema, args);
  return { type: 'kind', name, schema, args, ...(options.check === undefined ? {} : { check: options.check }) };
}

/** A settings block in a level file, such as `environment`. At most one of each per level. */
export interface LevelBlock<S extends Schema = Schema> {
  readonly type: 'level-block';
  readonly name: string;
  readonly schema: S;
  readonly args: readonly string[];
}

/** Defines a level settings block: `defineLevelBlock('environment', { fog: t.struct({...}) })`. */
export function defineLevelBlock<S extends Schema>(name: string, schema: S, options: { args?: string[] } = {}):
LevelBlock<S> {
  const args = options.args ?? [];
  checkArgs(`level block ${name}`, schema, args);
  return { type: 'level-block', name, schema, args };
}

/** Where a generator request comes from, for its `place` and `publish` (E7 design note 3.1). */
export interface GenerateContext {
  /** The level being loaded. */
  readonly level: string;
  /** The request's place among the level's `generate` nodes. */
  readonly index: number;
  /** The request's key: the hash of the generator name, version, settings and seed. */
  readonly key: string;
  readonly seed: number;
}

/** What runs a generator (E7). A generator with none of these is only a settings schema. */
export interface GeneratorRun<S extends Schema = Schema, R = unknown> {
  /** Bump it when the same request would give a different result: it is part of the key. Default 1. */
  version?: number;
  /** Pure: settings with defaults filled, and the seed, to a result of plain data and typed arrays. */
  generate?(settings: DataOf<S>, seed: number): R;
  /** Once, when the level loads, before its spawns: make entities from the result. */
  place?(world: World, result: R, settings: DataOf<S>, ctx: GenerateContext): void;
  /** When the level loads and after every restore: fill what a save does not hold, such as anchors. */
  publish?(world: World, result: R, settings: DataOf<S>, ctx: GenerateContext): void;
}

/** A generator's settings, as a level's `generate "<name>"` node writes them, and how to run it (E7). */
export interface Generator<S extends Schema = Schema, R = unknown> extends GeneratorRun<S, R> {
  readonly type: 'generator';
  readonly name: string;
  readonly schema: S;
  readonly args: readonly string[];
  readonly version: number;
}

/**
 * Registers a generator: `defineGenerator('dungeon', { seed: t.maybe(t.int()), rooms: t.int(8) }, { generate, place })`.
 * A `seed` setting, when the level writes one, fixes the request's seed (E7 design note decision 5).
 */
export function defineGenerator<S extends Schema, R = unknown>(
  name: string, schema: S, options: { args?: string[] } & GeneratorRun<S, R> = {},
): Generator<S, R> {
  const { args = [], ...run } = options;
  checkArgs(`generator ${name}`, schema, args);
  return { type: 'generator', name, schema, args, ...run, version: run.version ?? 1 };
}

/** A `CamelCase` name in kebab case, as KDL writes it: `CharacterBody` is `character-body`, `stepHeight` is `step-height`. */
export function kebab(name: string): string {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/([A-Z])([A-Z][a-z])/g, '$1-$2')
    .toLowerCase();
}
