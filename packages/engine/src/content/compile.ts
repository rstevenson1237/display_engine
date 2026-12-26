// The compiler (data contract 5.6): read every file of every layer, decode, resolve references, flatten `use`, check
// rules, and produce `content.gen.json` and `content.gen.ts`. `npm run content:check`, the build and the Vite plugin
// all run this.

import { InvalidKdlError, parse, type Document, type Node } from '@bgotink/kdl';
import { Quaternion, Vector3 } from 'three';
import {
  corePlugin, kebab, loadData, registerPlugins, setYaw, t, type Plugin, type Registry, type SaveValue,
} from '../core/index.ts';
import { colorNames, THEME_COLOR, ThemeKind, type Theme } from '../theme/index.ts';
import { HEX_COLOR } from '../theme/kind.ts';
import { decodeFields, placeOf, type DecodeContext, type Partial } from './decode.ts';
import { Report, suggest, type ContentError, type ContentWarning, type Place } from './errors.ts';
import {
  CONTENT_FORMAT, contentHash, type CompiledContent, type ComponentsRecord, type GenerateRecord, type LevelRecord, type RuleRecord,
  type SpawnRecord,
} from './kinds.ts';
import { decodeSpawn } from './level.ts';
import { contentPluginBase } from './plugin.ts';
import { decodeBody, flattenPrefabs, type RawBody } from './prefab.ts';
import { decodeRule, type RuleNames } from './rules.ts';
import { parseDataFile, scenePlacements, type DataFiles } from './scene.ts';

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

/** What a compile may read besides KDL. */
export interface CompileOptions {
  /** Data files for `file` fields and `scene` nodes (E12 design note 2.1). Without it, naming a file is an error. */
  readonly files?: DataFiles;
  /**
   * Reads only the records of these kinds, and checks references only into them. The makers' first pass (docs/design/E27-asset-contracts.md section 3):
   * they write records that the rest of the content names.
   */
  readonly only?: ReadonlySet<string>;
}

/** A `scene` node, finished once prefabs are flattened (E12 design note 5). */
interface PendingScene {
  level: LevelRecord;
  model: string;
  data: SaveValue;
  position: number[];
  facing: number;
  at: Place;
}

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
export function compileContent(
  layers: readonly ContentLayer[], plugins: readonly Plugin[], options: CompileOptions = {},
): CompileResult {
  const registry = compileRegistry(plugins);
  const report = new Report();
  const refs: { kind: string; id: string; at: Place }[] = [];
  const dataCache = new Map<string, SaveValue | Error | null>();
  const readData = (path: string, at: Place): SaveValue | undefined => {
    if (!dataCache.has(path)) {
      const bytes = options.files?.read(path);
      if (bytes === undefined) dataCache.set(path, null);
      else {
        try {
          dataCache.set(path, parseDataFile(path, bytes));
        } catch (e) {
          dataCache.set(path, e instanceof Error ? e : new Error(String(e)));
        }
      }
    }
    const got = dataCache.get(path)!;
    if (got === null) {
      const where = options.files === undefined ? 'this compile reads no files' : `looked in ${options.files.searched.join(', ')}`;
      report.error(at, 'E-MISSING-FILE', `no data file "${path}": ${where}`);
      return undefined;
    }
    if (got instanceof Error) {
      report.error(at, 'E-MISSING-FILE', `the data file "${path}" cannot be read: ${got.message}`);
      return undefined;
    }
    return got;
  };
  const contextFor = (file: string): DecodeContext => ({
    file, report, ref: (kind, id, at) => refs.push({ kind, id, at }), readData,
  });
  const scenes: PendingScene[] = [];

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
        if (options.only?.has(kindName) === false) continue;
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
        value = decodeLevel(found.node, registry, ctx, (model, at) => {
          const node = winners.get('model')?.get(model)?.node;
          if (node === undefined) return undefined;
          const file = node.getProperty('file');
          if (typeof file !== 'string' || file === '') {
            ctx.report.error(at, 'E-MISSING-FILE', `scene "${model}": the model record names no file`);
            return undefined;
          }
          // Pages load model files from the asset base's models/ folder, so the compiler reads the same file.
          return readData(`models/${file}`, at);
        }, isWinner ? scenes : []);
        break;
      case 'language': {
        checkOnlyId(found.node, ctx, owner);
        // Unlike other records, a later layer's language adds to an earlier one's texts and replaces only the ids it
        // names, so a kit's layer can name its controls and a game still words them its own way.
        const texts = decodeLanguage(found.node, ctx);
        const earlier = languages.get(id);
        languages.set(id, { texts: { ...earlier?.texts, ...texts }, at: found.at });
        value = {};
        break;
      }
      default: {
        const kind = registry.kinds.get(kindName)!;
        const before = report.errors.length;
        const partial = decodeFields(found.node, kind.schema, kind.args, kindName === 'game' ? 0 : 1, ctx, owner);
        const filled = withDefaults(kind.schema, partial);
        value = filled;
        if (kind.check !== undefined && !report.full && report.errors.length === before) {
          for (const problem of kind.check(loadData(kind.schema, filled, owner))) report.error(found.at, 'E-VALUE', `${owner}: ${problem}`);
        }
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
  for (const scene of scenes) finishScene(scene, flat, report, (kind, id, at) => refs.push({ kind, id, at }));
  const text: Record<string, Record<string, string>> = {};
  for (const [lang, { texts }] of languages) text[lang] = texts;
  const textIds = Object.keys(text[defaultLanguage] ?? {});
  // A colour must be in every theme, so that the game can use any of them. With no theme there are the menu colours' defaults.
  const themes = Object.entries((kinds[ThemeKind.name] ?? {}) as Record<string, Pick<Theme, 'colors'>>)
    .map(([id, theme]) => ({ what: `theme "${id}"`, names: colorNames(theme) }));
  if (themes.length === 0) themes.push({ what: 'the menu colours, and the game has no theme', names: colorNames({ colors: [] }) });
  for (const r of refs) {
    if (options.only !== undefined && r.kind !== THEME_COLOR && !options.only.has(r.kind)) continue;
    if (r.kind === 'text') {
      if (!textIds.includes(r.id)) {
        report.error(r.at, 'E-MISSING-REF', `no text "${r.id}" in the default language "${defaultLanguage}".${suggest(r.id, textIds, false)}`);
      }
      continue;
    }
    if (r.kind === THEME_COLOR) {
      if (r.id === '' || HEX_COLOR.test(r.id)) continue;
      const lacking = themes.filter((theme) => !theme.names.includes(r.id));
      if (lacking.length > 0) {
        report.error(r.at, 'E-MISSING-REF', `no colour "${r.id}" in ${lacking.map((theme) => theme.what).join(' or ')}.${suggest(r.id, lacking[0]!.names, false)}`);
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
  const hash = contentHash({ kinds: sortedKinds, text: sortedText });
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
function decodeLevel(
  node: Node, registry: Registry, ctx: DecodeContext, sceneData: (model: string, at: Place) => SaveValue | undefined,
  scenes: PendingScene[],
): LevelRecord {
  const level: LevelRecord = { blocks: {}, generate: [], spawns: [], rules: [], anchors: [] };
  const names: RuleNames = { defined: new Map(), used: [] };
  const known = ['generate', 'spawn', 'on', 'anchor', 'scene', ...registry.levelBlocks.keys()];
  for (const child of node.children?.nodes ?? []) {
    const name = child.getName();
    const at = placeOf(ctx.file, child);
    if (name === 'anchor') {
      const anchor = decodeAnchor(child, ctx);
      if (anchor !== undefined) {
        if (level.anchors.some((a) => a.name === anchor.name)) {
          ctx.report.error(at, 'E-DUPLICATE', `the anchor "${anchor.name}" appears twice in this level`);
        } else level.anchors.push(anchor);
      }
    } else if (name === 'scene') {
      const model = child.getArgument(0);
      if (typeof model !== 'string') {
        ctx.report.error(at, 'E-TYPE', 'scene needs a model id as its first argument: scene "hall"');
        continue;
      }
      ctx.ref('model', model, placeOf(ctx.file, child.getArgumentEntry(0)!.value));
      const props = decodeFields(child, SCENE_PROPS, [], 1, ctx, `scene "${model}"`);
      const data = sceneData(model, at);
      if (data === undefined) continue;
      scenes.push({
        level, model, data, at,
        position: (props['at'] as number[] | undefined) ?? [0, 0, 0],
        facing: (props['facing'] as number | undefined) ?? 0,
      });
    } else if (name === 'spawn') {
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

const SCENE_PROPS = { at: t.vec3(), facing: t.angle() };

/** Reads `anchor "<name>" { at x y z }`. */
function decodeAnchor(node: Node, ctx: DecodeContext): { name: string; at: number[] } | undefined {
  const name = node.getArgument(0);
  const at = placeOf(ctx.file, node);
  if (typeof name !== 'string' || name === '') {
    ctx.report.error(at, 'E-TYPE', 'anchor needs a name as its first argument: anchor "gate" { at 0 0 4 }');
    return undefined;
  }
  const props = decodeFields(node, { at: t.vec3() }, [], 1, ctx, `anchor "${name}"`);
  return { name, at: (props['at'] as number[] | undefined) ?? [0, 0, 0] };
}

/**
 * Turns a scene's prefab nodes into spawns, then adds one spawn that draws the whole model (E12 design note 5). A
 * node with a mesh whose prefab has a `Collider` fits the collider to the mesh's bounds.
 */
function finishScene(
  scene: PendingScene, prefabs: ReadonlyMap<string, { components: ComponentsRecord }>, report: Report,
  ref: (kind: string, id: string, at: Place) => void,
): void {
  const turn = setYaw(new Quaternion(), scene.facing);
  const base = new Vector3().fromArray(scene.position);
  const p = new Vector3(), q = new Quaternion();
  for (const n of scenePlacements(scene.data)) {
    ref('prefab', n.prefab, scene.at);
    const prefab = prefabs.get(n.prefab);
    if (prefab === undefined) continue;
    p.fromArray(n.position).applyQuaternion(turn).add(base);
    q.fromArray(n.rotation).premultiply(turn);
    const components: ComponentsRecord = {
      Transform: { position: [p.x, p.y, p.z].map(tidy), rotation: [q.x, q.y, q.z, q.w].map(tidy) },
    };
    if (n.zone !== null && prefab.components['Zone'] !== undefined) components['Zone'] = { name: n.zone };
    if (n.bounds !== null && prefab.components['Collider'] !== undefined) {
      const size = [0, 1, 2].map((i) => Math.abs((n.bounds!.max[i]! - n.bounds!.min[i]!) * n.scale[i]!));
      const centre = [0, 1, 2].map((i) => ((n.bounds!.max[i]! + n.bounds!.min[i]!) / 2) * n.scale[i]!);
      components['Collider'] = {
        shape: 'box', size: size.map(tidy), offset: [centre[0]!, centre[1]! - size[1]! / 2, centre[2]!].map(tidy),
      };
    }
    scene.level.spawns.push({
      prefab: n.prefab, name: n.name, count: 1, anchor: null, columns: 0, spacing: 0, components,
    });
  }
  scene.level.spawns.push({
    prefab: '', name: null, count: 1, anchor: null, columns: 0, spacing: 0,
    components: {
      Transform: { position: [base.x, base.y, base.z].map(tidy), rotation: [turn.x, turn.y, turn.z, turn.w].map(tidy) },
      ArtModel: { model: scene.model },
    },
  });
  void report;
}

const tidy = (n: number): number => {
  const r = Math.round(n * 1e6) / 1e6;
  return r === 0 ? 0 : r;
};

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

/** `content.gen.json`: the compiled content without its hash, pretty-printed with sorted keys. */
export function contentJson(content: CompiledContent): string {
  const { hash: _hash, ...rest } = content;
  return `${JSON.stringify(sortKeys(rest), null, 2)}\n`;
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
