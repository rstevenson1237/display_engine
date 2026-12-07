// The compiler (data contract 5.6): read every file of every layer, decode, resolve references, flatten `use`, check
// rules, and produce `content.gen.json` and `content.gen.ts`. `npm run content:check`, the build and the Vite plugin
// all run this.

import { InvalidKdlError, parse, type Document, type Node } from '@bgotink/kdl';
import {
  canonicalJson, corePlugin, fnv64, kebab, registerPlugins, type Plugin, type Registry, type SaveValue,
} from '../core/index.ts';
import { decodeFields, placeOf, type DecodeContext, type Partial } from './decode.ts';
import { Report, suggest, type ContentError, type ContentWarning, type Place } from './errors.ts';
import {
  CONTENT_FORMAT, type CompiledContent, type GenerateRecord, type LevelRecord, type RuleRecord, type SpawnRecord,
} from './kinds.ts';
import { decodeSpawn } from './level.ts';
import { contentPluginBase } from './plugin.ts';
import { decodeBody, flattenPrefabs, type RawBody } from './prefab.ts';
import { decodeRule, type RuleNames } from './rules.ts';

export interface SourceFile {
  /** The path errors name, relative to the repository or game folder. */
  readonly path: string;
  readonly text: string;
}

/** One content layer: engine, a kit, or the game. Later layers replace records of earlier ones by kind and id. */
export interface ContentLayer {
  readonly name: string;
  readonly files: readonly SourceFile[];
}

export interface CompileResult {
  /** The compiled content, or undefined when there were errors. */
  readonly content: CompiledContent | undefined;
  readonly errors: readonly ContentError[];
  readonly warnings: readonly ContentWarning[];
  readonly registry: Registry;
}

const ID = /^[a-z0-9-]+$/;

/** Every plugin the compiler registers: the core, the content module, then the game's. */
export function compileRegistry(plugins: readonly Plugin[]): Registry {
  return registerPlugins([corePlugin, contentPluginBase, ...plugins.filter((p) => p.name !== 'core' && p.name !== 'content')]);
}

interface Found {
  readonly node: Node;
  readonly file: string;
  readonly layer: number;
  readonly at: Place;
}

/** Compiles content layers against the schemas the plugins register. Collects up to 50 errors across all files. */
export function compileContent(layers: readonly ContentLayer[], plugins: readonly Plugin[]): CompileResult {
  const registry = compileRegistry(plugins);
  const report = new Report();
  const refs: { kind: string; id: string; at: Place }[] = [];
  const contextFor = (file: string): DecodeContext => ({ file, report, ref: (kind, id, at) => refs.push({ kind, id, at }) });

  // 1 and 2: read and parse every file, in layer order. 3: find each record.
  const winners = new Map<string, Map<string, Found>>();
  const all: { kind: string; id: string; found: Found }[] = [];
  layers.forEach((layer, layerIndex) => {
    const seen = new Set<string>();
    for (const file of layer.files) {
      const doc = parseFile(file, report);
      if (doc === undefined) continue;
      for (const node of doc.nodes) {
        const kindName = node.getName();
        const at = placeOf(file.path, node);
        const kind = registry.kinds.get(kindName);
        if (kind === undefined) {
          report.error(at, 'E-UNKNOWN-KIND', `no kind named "${kindName}".${suggest(kindName, [...registry.kinds.keys()])}`);
          continue;
        }
        let id = '';
        if (kindName !== 'game') {
          const first = node.getArgumentEntry(0);
          const value = first?.getValue();
          if (typeof value !== 'string') {
            report.error(at, 'E-ID', `${kindName} needs an id as its first argument: ${kindName} "my-id"`);
            continue;
          }
          if (!ID.test(value)) {
            report.error(placeOf(file.path, first!.value), 'E-ID',
              `the id "${value}" may hold only lower-case letters, digits and hyphens. Try "${kebab(value).replace(/[^a-z0-9-]+/g, '-')}"`);
            continue;
          }
          id = value;
        }
        const key = `${kindName}:${id}`;
        if (seen.has(key)) {
          report.error(at, 'E-DUPLICATE', kindName === 'game'
            ? 'there is more than one game record in this layer'
            : `another ${kindName} in this layer already has the id "${id}"`);
          continue;
        }
        seen.add(key);
        const found: Found = { node, file: file.path, layer: layerIndex, at };
        all.push({ kind: kindName, id, found });
        let byId = winners.get(kindName);
        if (byId === undefined) winners.set(kindName, (byId = new Map()));
        byId.set(id, found);
      }
    }
  });

  // 3: decode every record. Records a later layer replaces are still checked.
  const kinds: Record<string, Record<string, unknown>> = {};
  const rawPrefabs = new Map<string, { body: RawBody; at: Place }>();
  const languages = new Map<string, { texts: Record<string, string>; at: Place }>();
  for (const { kind: kindName, id, found } of all) {
    const ctx = contextFor(found.file);
    const isWinner = winners.get(kindName)?.get(id) === found;
    const owner = kindName === 'game' ? 'game' : `${kindName} "${id}"`;
    let value: unknown;
    switch (kindName) {
      case 'prefab': {
        const body = decodeBody(found.node, registry, ctx, owner);
        checkOnlyId(found.node, ctx, owner);
        if (isWinner) rawPrefabs.set(id, { body, at: found.at });
        continue;
      }
      case 'level':
        checkOnlyId(found.node, ctx, owner);
        value = decodeLevel(found.node, registry, ctx);
        break;
      case 'language': {
        checkOnlyId(found.node, ctx, owner);
        const texts = decodeLanguage(found.node, ctx);
        if (isWinner) languages.set(id, { texts, at: found.at });
        value = {};
        break;
      }
      default: {
        const kind = registry.kinds.get(kindName)!;
        const partial = decodeFields(found.node, kind.schema, kind.args, kindName === 'game' ? 0 : 1, ctx, owner);
        value = withDefaults(kind.schema, partial);
      }
    }
    if (isWinner) (kinds[kindName] ??= {})[id] = value;
  }
  if (kinds['game']?.[''] === undefined) {
    (kinds['game'] ??= {})[''] = withDefaults(registry.kinds.get('game')!.schema, {});
  }

  // 4: resolve references, flatten `use`, and check text across languages.
  const defaultLanguage = (kinds['game']![''] as { language: string }).language;
  const flat = flattenPrefabs(rawPrefabs, report);
  if (flat.size > 0) kinds['prefab'] = Object.fromEntries(flat);
  const text: Record<string, Record<string, string>> = {};
  for (const [lang, { texts }] of languages) text[lang] = texts;
  const textIds = Object.keys(text[defaultLanguage] ?? {});
  for (const r of refs) {
    if (r.kind === 'text') {
      if (!textIds.includes(r.id)) {
        report.error(r.at, 'E-MISSING-REF', `no text "${r.id}" in the default language "${defaultLanguage}".${suggest(r.id, textIds, false)}`);
      }
      continue;
    }
    if (!registry.kinds.has(r.kind)) {
      report.error(r.at, 'E-MISSING-REF', `"${r.id}" points into the kind "${r.kind}", which no plugin registers`);
      continue;
    }
    const ids = [...(winners.get(r.kind)?.keys() ?? [])];
    if (!ids.includes(r.id)) {
      report.error(r.at, 'E-MISSING-REF', `no ${r.kind} with the id "${r.id}".${suggest(r.id, ids, false)}`);
    }
  }
  for (const [lang, { texts, at }] of languages) {
    if (lang === defaultLanguage) continue;
    const missing = textIds.filter((tid) => texts[tid] === undefined);
    if (missing.length > 0) {
      report.warn(at, `language "${lang}" lacks ${missing.length} text(s) of "${defaultLanguage}", which fall back to it: ${missing.join(', ')}`);
    }
  }

  // 5: stop on errors. 6: the caller writes the files.
  if (report.errors.length > 0) {
    const errors = [...report.errors].sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0)
      || a.line - b.line || a.column - b.column);
    return { content: undefined, errors, warnings: report.warnings, registry };
  }
  const sortedKinds = sortKeys(kinds) as Record<string, Record<string, unknown>>;
  const sortedText = sortKeys(text) as Record<string, Record<string, string>>;
  const hash = fnv64(canonicalJson({ format: CONTENT_FORMAT, kinds: sortedKinds, text: sortedText } as unknown as SaveValue));
  return {
    content: { format: CONTENT_FORMAT, hash, kinds: sortedKinds, text: sortedText },
    errors: [], warnings: report.warnings, registry,
  };
}

function parseFile(file: SourceFile, report: Report): Document | undefined {
  try {
    return parse(file.text, { storeLocations: true });
  } catch (e) {
    if (!(e instanceof InvalidKdlError)) throw e;
    const list = [...e.flat()];
    for (const err of list.length > 0 ? list : [e]) {
      const start = err.start ?? { line: 1, column: 1 };
      const message = err.message.replace(/ at \d+:\d+$/, '');
      report.error({ file: file.path, line: start.line, column: start.column }, 'E-SYNTAX',
        `${message}: the file is not valid KDL version 2`);
    }
    return undefined;
  }
}

function checkOnlyId(node: Node, ctx: DecodeContext, owner: string): void {
  const extra = node.getArgumentEntry(1);
  if (extra !== undefined) ctx.report.error(placeOf(ctx.file, extra), 'E-EXTRA-ARG', `${owner} takes only its id as an argument`);
  const prop = node.getPropertyEntries()[0];
  if (prop !== undefined) {
    ctx.report.error(placeOf(ctx.file, prop), 'E-UNKNOWN-PROP', `${owner} takes no properties, found "${prop.getName()}"`);
  }
}

function withDefaults(schema: Record<string, { create(): unknown; save(v: unknown, p: string): SaveValue }>, partial: Partial):
Partial {
  const out: Partial = {};
  for (const [key, field] of Object.entries(schema)) out[key] = partial[key] ?? field.save(field.create(), key);
  return out;
}

/** Reads a level body (data contract 5.4). */
function decodeLevel(node: Node, registry: Registry, ctx: DecodeContext): LevelRecord {
  const level: LevelRecord = { blocks: {}, generate: [], spawns: [], rules: [] };
  const names: RuleNames = { defined: new Map(), used: [] };
  const known = ['generate', 'spawn', 'on', ...registry.levelBlocks.keys()];
  for (const child of node.children?.nodes ?? []) {
    const name = child.getName();
    const at = placeOf(ctx.file, child);
    if (name === 'spawn') {
      level.spawns.push(decodeSpawn(child, registry, ctx) satisfies SpawnRecord);
    } else if (name === 'on') {
      const rule: RuleRecord | undefined = decodeRule(child, registry, ctx, names);
      if (rule !== undefined) level.rules.push(rule);
    } else if (name === 'generate') {
      const genName = child.getArgument(0);
      const gen = typeof genName === 'string' ? registry.generators.get(genName) : undefined;
      if (gen === undefined) {
        ctx.report.error(at, 'E-UNKNOWN-NODE', `generate names no registered generator.`
          + (typeof genName === 'string' ? suggest(genName, [...registry.generators.keys()]) : ' Write generate "<name>"'));
        continue;
      }
      const g: GenerateRecord = { generator: gen.name, settings: decodeFields(child, gen.schema, gen.args, 1, ctx, `generate "${gen.name}"`) };
      level.generate.push(g);
    } else {
      const block = registry.levelBlocks.get(name);
      if (block === undefined) {
        ctx.report.error(at, 'E-UNKNOWN-NODE', `unknown node "${name}" in a level.${suggest(name, known)}`);
        continue;
      }
      if (level.blocks[block.name] !== undefined) {
        ctx.report.error(at, 'E-DUPLICATE', `${name} appears twice in this level`);
        continue;
      }
      level.blocks[block.name] = decodeFields(child, block.schema, block.args, 0, ctx, name);
    }
  }
  for (const u of names.used) {
    if (!names.defined.has(u.name)) {
      ctx.report.error(u.at, 'E-MISSING-REF', `no rule named "${u.name}" in this level.${suggest(u.name, [...names.defined.keys()], false)}`);
    }
  }
  return level;
}

/** Reads a `language` body: `text "<id>" "<text>"` nodes (data contract 5.9). */
function decodeLanguage(node: Node, ctx: DecodeContext): Record<string, string> {
  const texts: Record<string, string> = {};
  for (const child of node.children?.nodes ?? []) {
    const at = placeOf(ctx.file, child);
    if (child.getName() !== 'text') {
      ctx.report.error(at, 'E-UNKNOWN-NODE', `a language holds only text nodes, found "${child.getName()}"`);
      continue;
    }
    const [id, value, ...rest] = child.getArguments();
    if (typeof id !== 'string' || typeof value !== 'string') {
      ctx.report.error(at, 'E-TYPE', 'text takes an id and the text: text "vault-alarm" "The vault is open."');
      continue;
    }
    if (rest.length > 0 || child.hasProperties()) {
      ctx.report.error(placeOf(ctx.file, child.getArgumentEntry(2) ?? child), 'E-EXTRA-ARG', 'text takes only an id and the text');
    }
    if (!ID.test(id)) {
      ctx.report.error(placeOf(ctx.file, child.getArgumentEntry(0)!), 'E-ID', `the text id "${id}" may hold only lower-case letters, digits and hyphens`);
      continue;
    }
    if (texts[id] !== undefined) {
      ctx.report.error(at, 'E-DUPLICATE', `the text "${id}" appears twice in this language`);
      continue;
    }
    texts[id] = value;
  }
  return texts;
}

/** A copy with object keys sorted at every level, so written files have a stable order. */
export function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map((k) => [k, sortKeys((value as Record<string, unknown>)[k])]));
  }
  return value;
}

// ---------------------------------------------------------------------------------------------------------------
// Output files

/** `content.gen.json`: the compiled content, pretty-printed with sorted keys. */
export function contentJson(content: CompiledContent): string {
  return `${JSON.stringify(sortKeys(content), null, 2)}\n`;
}

function pascal(name: string): string {
  return name.split('-').map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join('');
}

/** An English plural for a kind's name in code: `Prefabs`, `Axes`, `Qualities`, and `CameraSettings` as it is. */
export function plural(name: string): string {
  if (/is$/.test(name)) return name.replace(/is$/, 'es');
  if (/[^aeiou]y$/.test(name)) return name.replace(/y$/, 'ies');
  if (/s$/.test(name)) return name;
  return `${name}s`;
}

/**
 * `content.gen.ts`: the loaded content and one `as const` object of ids per kind (`Prefabs`, `Levels`, ...), so a
 * wrong id in code is a compile error. `engineImport` is how the game imports the content module.
 */
export function contentTs(content: CompiledContent, engineImport = 'display-engine/content'): string {
  const lines = [
    '// Generated by `npm run content:build` from the KDL files. Do not edit: change the KDL and build again.',
    '',
    `import { loadContent, type CompiledContent } from '${engineImport}';`,
    "import data from './content.gen.json' with { type: 'json' };",
    '',
    'export const content = loadContent(data as CompiledContent);',
  ];
  const kindNames = Object.keys(content.kinds).filter((k) => k !== 'game').sort();
  const lists: [string, string[]][] = kindNames.map((k) => [pascal(k), Object.keys(content.kinds[k]!).sort()]);
  const defaultLanguage = (content.kinds['game']?.[''] as { language?: string } | undefined)?.language ?? 'en';
  lists.push(['Text', Object.keys(content.text[defaultLanguage] ?? {}).sort()]);
  for (const [one, ids] of lists) {
    const name = plural(one);
    lines.push('', `export const ${name} = {`);
    for (const id of ids) lines.push(`  ${JSON.stringify(id)}: ${JSON.stringify(id)},`);
    lines.push('} as const;');
    lines.push(`export type ${one}Id = keyof typeof ${name};`);
  }
  return `${lines.join('\n')}\n`;
}
