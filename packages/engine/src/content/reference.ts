// The generated content reference (PLAN.md 6.3 step 5, data contract 7.2 test 14): every registered kind, component,
// level block, generator, event and action, with each field's KDL name, type, default and how it is written.

import { type Quaternion } from 'three';
import { kebab, sameAtan2, type Field, type Registry, type Schema } from '../core/index.ts';
import { isMulti, typeName } from './decode.ts';
import { GameKind, LanguageKind, LevelKind, PrefabKind } from './kinds.ts';

function round(n: number): string {
  return String(Math.round(n * 1e6) / 1e6);
}

/** A field's default as it would be written in KDL. */
function defaultText(field: Field<unknown>): string {
  const v = field.create() as unknown;
  switch (field.kind) {
    case 'num': case 'int': return round(v as number);
    case 'bool': return v ? '#true' : '#false';
    case 'str': case 'oneOf': case 'ref': return JSON.stringify(v);
    case 'angle': return round((v as number) * 180 / Math.PI);
    case 'color': return `"#${(v as number).toString(16).padStart(6, '0')}"`;
    case 'vec2': case 'vec3': return (field.save(v, 'default') as number[]).map(round).join(' ');
    case 'rot': {
      return eulerYXZ(v as Quaternion).map((r) => round(r * 180 / Math.PI)).join(' ');
    }
    case 'entity': return '(none)';
    case 'list': return (v as unknown[]).length === 0 ? '(empty)' : JSON.stringify(field.save(v, 'default'));
    case 'struct': return '(see fields)';
    case 'maybe': return v === null ? '#null' : JSON.stringify(field.save(v, 'default'));
    case 'file': return '(none)';
  }
}

function fieldRows(schema: Schema, args: readonly string[], prefix = ''): string[] {
  const rows: string[] = [];
  for (const [key, field] of Object.entries(schema)) {
    const name = prefix + kebab(key);
    const argIndex = args.indexOf(key);
    let written = isMulti(field) ? 'child node' : 'property';
    if (field.kind === 'list' && field.info.each !== undefined) written = `one \`${field.info.each}\` child node per item`;
    if (argIndex >= 0) written += `, or argument ${argIndex + 1}`;
    rows.push(`| \`${name}\` | ${typeName(field).replace(/\|/g, '\\|')} | ${defaultText(field)} | ${field.isState ? 'state' : 'config'} | ${written} |`);
    if (field.kind === 'struct') rows.push(...fieldRows(field.info.fields!, field.info.args ?? [], `${name} › `));
    if (field.kind === 'list' && field.info.item!.kind === 'struct') {
      const item = field.info.item!;
      rows.push(...fieldRows(item.info.fields!, item.info.args ?? [], `${field.info.each ?? name} › `));
    }
  }
  return rows;
}

function table(schema: Schema, args: readonly string[]): string[] {
  if (Object.keys(schema).length === 0) return ['No fields.', ''];
  return ['| Name | Type | Default | Kind | Written as |', '|---|---|---|---|---|', ...fieldRows(schema, args), ''];
}

const SPECIAL_KINDS: Record<string, string> = {
  [PrefabKind.name]: 'A body of component nodes, plus `use "a" "b"`, `without "<component>"` and `child "<name>" { … }` (data contract 5.3).',
  [LevelKind.name]: 'A body of settings blocks, `generate`, `spawn` and `on` rules (data contract 5.4 and 5.5).',
  [LanguageKind.name]: 'A body of `text "<id>" "<text>"` nodes. `{name}` in a text is filled by the caller (data contract 5.9).',
};

/** The reference as Markdown. `title` names whose content it describes. */
export function contentReference(registry: Registry, title = 'display-engine'): string {
  const out: string[] = [
    `# Content reference: ${title}`,
    '',
    'Generated from the registered schemas by `npm run content:build`. Do not edit it by hand.',
    'How nodes are read is in [the data contract](design/E1-E2-data-contract.md) section 5.2: one value is a property,',
    'more than one value is a child node, and fields listed as arguments may be written as arguments in order.',
    'Files use metres, seconds and degrees.',
    '',
    '## Kinds',
    '',
  ];
  for (const kind of registry.kinds.values()) {
    out.push(`### \`${kind.name}\``, '');
    if (kind.name === GameKind.name) out.push('`game` has no id, and there is one. Without a `game` record every field takes its default.', '');
    else out.push(`Written \`${kind.name} "<id>"\`.`, '');
    const special = SPECIAL_KINDS[kind.name];
    if (special !== undefined) out.push(special, '');
    else out.push(...table(kind.schema, kind.args));
  }
  out.push('## Components', '');
  for (const c of registry.components) {
    out.push(`### \`${kebab(c.name)}\` (${c.name})`, '', ...table(c.schema, c.args));
  }
  out.push('## Level blocks', '');
  if (registry.levelBlocks.size === 0) out.push('None registered.', '');
  for (const b of registry.levelBlocks.values()) out.push(`### \`${b.name}\``, '', ...table(b.schema, b.args));
  out.push('## Generators', '', 'Written `generate "<name>" …` in a level. Phase E7 runs them.', '');
  if (registry.generators.size === 0) out.push('None registered.', '');
  for (const g of registry.generators.values()) out.push(`### \`${g.name}\``, '', ...table(g.schema, g.args));
  out.push('## Events', '', 'A rule `on "<event>"` may filter on any single-valued field. An entity field is compared with a level name.', '');
  for (const e of registry.events.values()) out.push(`### \`${e.name}\``, '', ...table(e.schema, []));
  out.push('## Actions', '', 'Actions go in the body of an `on` rule. An entity is a level name, or `@field` for an entity field of the event.', '');
  for (const a of registry.actions.values()) out.push(`### \`${a.name}\``, '', ...table(a.schema, a.args));
  return `${out.join('\n').trimEnd()}\n`;
}

/** A quaternion's angles in radians, applied y, then x, then z, as three.js's Euler order 'YXZ' gives them. */
function eulerYXZ(q: Quaternion): [number, number, number] {
  const { x, y, z, w } = q;
  const m13 = 2 * (x * z + w * y), m23 = 2 * (y * z - w * x), m33 = 1 - 2 * (x * x + y * y);
  const m21 = 2 * (x * y + w * z), m22 = 1 - 2 * (x * x + z * z), m31 = 2 * (x * z - w * y), m11 = 1 - 2 * (y * y + z * z);
  const s = Math.min(1, Math.max(-1, -m23));
  const ax = sameAtan2(s, Math.sqrt(1 - s * s));
  if (Math.abs(m23) < 0.9999999) return [ax, sameAtan2(m13, m33), sameAtan2(m21, m22)];
  return [ax, sameAtan2(-m31, m11), 0];
}
