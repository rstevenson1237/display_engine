// KDL node to data (data contract 5.2). These rules apply to every kind, component, struct, block, generator and
// action. The result is plain JSON in the save format of section 3.1, holding only the fields the node wrote. Entity
// fields hold the entity's name, resolved when the entity is created.

import { Quaternion } from 'three';
import { getLocation, type Entry, type Node } from '@bgotink/kdl';
import { kebab, setEulerYXZ, type Field, type SaveValue, type Schema } from '../core/index.ts';
import { THEME_COLOR } from '../theme/index.ts';
import { suggest, type Place, type Report } from './errors.ts';

/** Partial data as JSON: only the fields a node wrote. */
export type Partial = Record<string, SaveValue>;

/** What decoding needs besides the node: where errors go, and where references are collected. */
export interface DecodeContext {
  readonly file: string;
  readonly report: Report;
  /** Notes a content reference, checked once every record is known. */
  ref(kind: string, id: string, at: Place): void;
  /** Reads a data file for a `file` field (E12 design note 2.1): its parsed data, or undefined after reporting. */
  readData?(path: string, at: Place): SaveValue | undefined;
}

/** The place of a parsed element, or the start of the file when the parser kept none. */
export function placeOf(file: string, element: Entry | Node | Entry['value'] | Node['name']): Place {
  const loc = getLocation(element);
  return { file, line: loc?.start.line ?? 1, column: loc?.start.column ?? 1 };
}

/** True for a field written as a child node, because it holds more than one value. */
export function isMulti(field: Field<unknown>): boolean {
  switch (field.kind) {
    case 'vec2': case 'vec3': case 'rot': case 'list': case 'struct': return true;
    case 'maybe': return isMulti(field.info.item!);
    default: return false;
  }
}

/** How many numbers a vector field takes, or 0 for other fields. */
function vectorSize(field: Field<unknown>): number {
  return field.kind === 'vec2' ? 2 : field.kind === 'vec3' || field.kind === 'rot' ? 3 : 0;
}

/** A short name for a field's type, for messages. */
export function typeName(field: Field<unknown>): string {
  switch (field.kind) {
    case 'num': return 'a number';
    case 'int': return 'a whole number';
    case 'bool': return '#true or #false';
    case 'str': return 'text';
    case 'oneOf': return `one of ${field.info.values!.map((v) => `"${v}"`).join(', ')}`;
    case 'angle': return 'an angle in degrees';
    case 'color': return 'a colour written "#rrggbb"';
    case 'vec2': return '2 numbers';
    case 'vec3': return '3 numbers';
    case 'rot': return '3 angles in degrees';
    case 'entity': return "an entity's name";
    case 'ref': return field.info.refKind === THEME_COLOR ? 'a colour of the theme by name, or "#rrggbb"' : `the id of a ${field.info.refKind}`;
    case 'list': return `a list of ${typeName(field.info.item!)}`;
    case 'struct': return 'a child node';
    case 'maybe': return `${typeName(field.info.item!)} or #null`;
    case 'file': return 'the path of a data file';
  }
}

function show(value: unknown): string {
  if (typeof value === 'string') return `"${value}"`;
  if (value === null) return '#null';
  if (typeof value === 'boolean') return value ? '#true' : '#false';
  return String(value);
}

/** Field keys by their KDL names, `stepHeight` as `step-height`. */
export function kdlNames(schema: Schema): Map<string, string> {
  const out = new Map<string, string>();
  for (const key of Object.keys(schema)) out.set(kebab(key), key);
  return out;
}

/** Decodes one KDL value into a single-valued field. Reports and returns undefined on a mistake. */
export function decodeScalar(
  field: Field<unknown>, value: unknown, representation: string | undefined, at: Place, ctx: DecodeContext,
  label: string,
): SaveValue | undefined {
  const wrong = (): undefined => {
    ctx.report.error(at, 'E-TYPE', `${label} must be ${typeName(field)}, found ${show(value)}`);
    return undefined;
  };
  switch (field.kind) {
    case 'num':
    case 'angle': {
      if (typeof value !== 'number' || !Number.isFinite(value)) return wrong();
      return field.kind === 'angle' ? value * Math.PI / 180 : value;
    }
    case 'int':
      if (typeof value !== 'number' || !Number.isInteger(value) || (representation ?? '').includes('.')) return wrong();
      return value;
    case 'bool':
      return typeof value === 'boolean' ? value : wrong();
    case 'str':
    case 'entity':
      return typeof value === 'string' ? value : wrong();
    case 'oneOf': {
      const values = field.info.values!;
      if (typeof value !== 'string') return wrong();
      if (!values.includes(value)) {
        ctx.report.error(at, 'E-TYPE', `${label} must be ${typeName(field)}, found "${value}".${suggest(value, values, false)}`);
        return undefined;
      }
      return value;
    }
    case 'color': {
      if (typeof value !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(value)) return wrong();
      return Number.parseInt(value.slice(1), 16);
    }
    case 'ref': {
      if (typeof value !== 'string') return wrong();
      ctx.ref(field.info.refKind!, value, at);
      return value;
    }
    case 'file': {
      if (typeof value !== 'string') return wrong();
      if (ctx.readData === undefined) {
        ctx.report.error(at, 'E-MISSING-FILE', `${label} names the file "${value}", but this compile reads no files`);
        return undefined;
      }
      const data = ctx.readData(value, at);
      return data === undefined ? undefined : { path: value, data };
    }
    case 'maybe':
      if (value === null) return null;
      return decodeScalar(field.info.item!, value, representation, at, ctx, label);
    default:
      return wrong();
  }
}

/** Turns three angles in degrees, applied y then x then z, into a quaternion as saved: [x, y, z, w]. */
export function rotationFromDegrees(x: number, y: number, z: number): number[] {
  const d = Math.PI / 180;
  const q = setEulerYXZ(new Quaternion(), x * d, y * d, z * d);
  return [q.x, q.y, q.z, q.w].map((n) => (n === 0 ? 0 : n));
}

/** Decodes the numbers of a vector or rotation from a run of argument entries. */
function decodeVector(field: Field<unknown>, entries: readonly Entry[], ctx: DecodeContext, label: string):
SaveValue | undefined {
  const numbers: number[] = [];
  for (const e of entries) {
    const v = e.getValue();
    if (typeof v !== 'number' || !Number.isFinite(v)) {
      ctx.report.error(placeOf(ctx.file, e), 'E-TYPE', `${label} takes numbers, found ${show(v)}`);
      return undefined;
    }
    numbers.push(v);
  }
  return field.kind === 'rot' ? rotationFromDegrees(numbers[0]!, numbers[1]!, numbers[2]!) : numbers;
}

/**
 * Decodes the fields a node writes: its arguments from `argStart` (for the fields in `args`), its properties and its
 * child nodes. `skip` names child nodes the caller handles itself. Returns only the fields written.
 */
export function decodeFields(
  node: Node, schema: Schema, args: readonly string[], argStart: number, ctx: DecodeContext, owner: string,
  skip?: (child: Node) => boolean,
): Partial {
  const out: Partial = {};
  const names = kdlNames(schema);
  const setBy = new Map<string, string>();

  // Arguments, in the order `args` lists them (rule 3).
  const argEntries = node.getArgumentEntries().slice(argStart);
  let at = 0;
  for (const key of args) {
    if (at >= argEntries.length) break;
    const field = schema[key]!;
    const label = `${kebab(key)} on ${owner}`;
    const size = vectorSize(field);
    if (size > 0) {
      const run = argEntries.slice(at, at + size);
      at += run.length;
      if (run.length < size) {
        ctx.report.error(placeOf(ctx.file, run[0]!), 'E-ARITY', `${label} takes ${size} numbers, found ${run.length}`);
        continue;
      }
      const v = decodeVector(field, run, ctx, label);
      if (v !== undefined) out[key] = v;
    } else if (field.kind === 'list' && !isMulti(field.info.item!)) {
      const run = argEntries.slice(at);
      at = argEntries.length;
      const items = run.map((e) => decodeScalar(field.info.item!, e.getValue(), e.value.representation,
        placeOf(ctx.file, e.value), ctx, label));
      if (items.every((v) => v !== undefined)) out[key] = items as SaveValue[];
    } else {
      const e = argEntries[at++]!;
      const v = decodeScalar(field, e.getValue(), e.value.representation, placeOf(ctx.file, e.value), ctx, label);
      if (v !== undefined) out[key] = v;
    }
    setBy.set(key, 'argument');
  }
  if (at < argEntries.length) {
    const extra = argEntries[at]!;
    const allowed = args.length === 0 ? 'no arguments' : `at most the arguments ${args.map(kebab).join(', ')}`;
    ctx.report.error(placeOf(ctx.file, extra), 'E-EXTRA-ARG',
      `${owner} takes ${allowed}, found an extra ${show(extra.getValue())}`
      + (args.length === 0 && names.size > 0 ? `. Write fields as properties: ${[...names.keys()].join(', ')}` : ''));
  }

  // Properties: one value each (rule 1).
  for (const entry of node.getPropertyEntries()) {
    const prop = entry.getName()!;
    const place = placeOf(ctx.file, entry);
    const key = names.get(prop);
    if (key === undefined) {
      ctx.report.error(place, 'E-UNKNOWN-PROP', `unknown property "${prop}" on ${owner}.${suggest(prop, [...names.keys()])}`);
      continue;
    }
    const field = schema[key]!;
    if (isMulti(field)) {
      ctx.report.error(place, 'E-NOT-PROP',
        `${prop} on ${owner} holds ${typeName(field)}: write it as a child node, such as { ${prop} … }`);
      continue;
    }
    if (setBy.has(key)) {
      ctx.report.error(place, 'E-DUPLICATE', `${prop} on ${owner} is already set by ${setBy.get(key)}`);
      continue;
    }
    setBy.set(key, 'a property');
    const v = decodeScalar(field, entry.getValue(), entry.value.representation, placeOf(ctx.file, entry.value), ctx,
      `${prop} on ${owner}`);
    if (v !== undefined) out[key] = v;
  }

  // Child nodes: fields with more than one value (rules 2 and 4).
  const eachNames = new Map<string, string>();
  for (const [kdl, key] of names) {
    const f = schema[key]!;
    if (f.kind === 'list' && f.info.each !== undefined) eachNames.set(f.info.each, key);
    else eachNames.set(kdl, key);
  }
  for (const child of node.children?.nodes ?? []) {
    if (skip?.(child)) continue;
    const childName = child.getName();
    const place = placeOf(ctx.file, child);
    const key = eachNames.get(childName);
    if (key === undefined) {
      ctx.report.error(place, 'E-UNKNOWN-FIELD',
        `unknown field "${childName}" in ${owner}.${suggest(childName, [...eachNames.keys()])}`);
      continue;
    }
    const field = schema[key]!;
    const label = `${childName} in ${owner}`;
    if (!isMulti(field)) {
      ctx.report.error(place, 'E-TYPE', `${kebab(key)} on ${owner} is a single value: write it as a property, ${kebab(key)}=…`);
      continue;
    }
    const perItem = field.kind === 'list' && isMulti(field.info.item!);
    if (perItem) {
      if (setBy.has(key) && setBy.get(key) !== 'items') {
        ctx.report.error(place, 'E-DUPLICATE', `${childName} in ${owner} is already set by ${setBy.get(key)}`);
        continue;
      }
      setBy.set(key, 'items');
      const item = decodeChild(child, field.info.item!, ctx, label);
      const list = (out[key] as SaveValue[] | undefined) ?? [];
      if (item !== undefined) list.push(item);
      out[key] = list;
      continue;
    }
    if (setBy.has(key)) {
      ctx.report.error(place, 'E-DUPLICATE', `${childName} appears twice in ${owner}`);
      continue;
    }
    setBy.set(key, 'a child node');
    const v = decodeChild(child, field, ctx, label);
    if (v !== undefined) out[key] = v;
  }
  return out;
}

/** Decodes a child node that holds one multi-valued field: a vector, a list of values, or a struct. */
export function decodeChild(node: Node, field: Field<unknown>, ctx: DecodeContext, label: string): SaveValue | undefined {
  const kind = field.kind === 'maybe' ? field.info.item!.kind : field.kind;
  const f = field.kind === 'maybe' ? field.info.item! : field;
  if (kind === 'struct') {
    const fields = f.info.fields!;
    return decodeFields(node, fields, f.info.args ?? [], 0, ctx, label);
  }
  const extraParts = node.getPropertyEntries()[0] ?? undefined;
  if (extraParts !== undefined) {
    ctx.report.error(placeOf(ctx.file, extraParts), 'E-UNKNOWN-PROP',
      `${label} takes only values, found the property "${extraParts.getName()}"`);
  }
  const firstChild = node.children?.nodes[0];
  if (firstChild !== undefined) {
    ctx.report.error(placeOf(ctx.file, firstChild), 'E-UNKNOWN-FIELD', `${label} takes only values, found a child node`);
  }
  const entries = node.getArgumentEntries();
  const size = vectorSize(f);
  if (size > 0) {
    if (entries.length !== size) {
      ctx.report.error(placeOf(ctx.file, entries[size] ?? node), 'E-ARITY', `${label} takes ${size} numbers, found ${entries.length}`);
      return undefined;
    }
    return decodeVector(f, entries, ctx, label);
  }
  if (kind === 'list') {
    const items = entries.map((e) => decodeScalar(f.info.item!, e.getValue(), e.value.representation,
      placeOf(ctx.file, e.value), ctx, label));
    return items.every((v) => v !== undefined) ? items as SaveValue[] : undefined;
  }
  return undefined;
}

/**
 * Turns the entity names in partial data into ids, walking the schema. A name that `resolve` does not know becomes 0.
 * Returns new JSON; the input is not changed.
 */
export function resolveEntities(schema: Schema, data: Partial, resolve: (name: string) => number): Partial {
  const out: Partial = {};
  for (const key of Object.keys(data)) {
    const field = schema[key];
    out[key] = field === undefined ? data[key]! : resolveValue(field, data[key]!, resolve);
  }
  return out;
}

function resolveValue(field: Field<unknown>, value: SaveValue, resolve: (name: string) => number): SaveValue {
  switch (field.kind) {
    case 'entity': return typeof value === 'string' ? resolve(value) : value;
    case 'maybe': return value === null ? null : resolveValue(field.info.item!, value, resolve);
    case 'list': return (value as SaveValue[]).map((v) => resolveValue(field.info.item!, v, resolve));
    case 'struct': return resolveEntities(field.info.fields!, value as Partial, resolve);
    default: return value;
  }
}

/** True when the schema has an entity field anywhere, so its data must be resolved before loading. */
export function hasEntityField(schema: Schema): boolean {
  return Object.values(schema).some(function walk(f: Field<unknown>): boolean {
    if (f.kind === 'entity') return true;
    if (f.kind === 'list' || f.kind === 'maybe') return walk(f.info.item!);
    if (f.kind === 'struct') return Object.values(f.info.fields!).some(walk);
    return false;
  });
}
