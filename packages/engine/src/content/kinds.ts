// The kinds the content module itself registers (data contract 5.1; `theme` is E25's), and the shapes they compile to.
//
// `prefab`, `level` and `language` have bodies with their own rules (sections 5.3, 5.4 and 5.9), so their schemas are
// empty and the compiler reads them specially. `game` is an ordinary record with no id, and there is one.

import { canonicalJson, defineKind, fnv64, t, type DataOf, type SaveValue } from '../core/index.ts';
import { ThemeKind } from '../theme/index.ts';
import { type Partial } from './decode.ts';

/** A prefab: what a thing is made of. Its body holds component nodes, `use`, `without` and `child`. */
export const PrefabKind = defineKind('prefab', {});

/** A level: settings blocks, generator requests, spawns and rules. */
export const LevelKind = defineKind('level', {});

/** A language: the player-facing texts in one language. */
export const LanguageKind = defineKind('language', {});

/** Game settings. `game` has no id. */
export const GameKind = defineKind('game', {
  title: t.str('Untitled'),
  startLevel: t.maybe(t.ref('level')),
  tickRate: t.int(60),
  language: t.str('en'),
  kits: t.list(t.str()),
  profile: t.oneOf('smooth', 'pixel'),
  /** The game's look and sound (E25). Empty: the theme `default`. */
  theme: t.ref('theme', ''),
});

export const CORE_KINDS = [PrefabKind, LevelKind, LanguageKind, GameKind, ThemeKind];

/** The game settings as the store hands them out. */
export type GameSettings = DataOf<typeof GameKind.schema>;

// ---------------------------------------------------------------------------------------------------------------
// The compiled shapes, as `content.gen.json` holds them. Component data is partial JSON in the save format; entity
// fields hold names.

/** Partial data per component name. */
export type ComponentsRecord = Record<string, Partial>;

/** A flattened prefab: `use` and `without` are already applied. */
export interface PrefabRecord {
  components: ComponentsRecord;
  children: ChildRecord[];
}

/** A `child` of a prefab: a named entity whose `Parent` is the prefab's entity. */
export interface ChildRecord extends PrefabRecord {
  name: string;
}

/** A `spawn` node in a level or a rule. `at` and `facing` are already folded into the `Transform` overrides. */
export interface SpawnRecord {
  prefab: string;
  name: string | null;
  count: number;
  anchor: string | null;
  /** With `spacing` above 0, `count` entities fill a grid of this many columns (0: one row), centred on `at`. */
  columns: number;
  spacing: number;
  components: ComponentsRecord;
}

/** One action of a rule. `data` follows the action's schema; core actions hold a few extra keys. */
export interface ActionRecord {
  action: string;
  data: Record<string, SaveValue | SpawnRecord | ComponentsRecord | ActionRecord[]>;
}

/** A level rule: when this event happens, do these actions. */
export interface RuleRecord {
  event: string;
  name: string | null;
  once: boolean;
  enabled: boolean;
  filters: Partial;
  actions: ActionRecord[];
}

/** A generator request, checked against the generator's schema. Phase E7 runs it. */
export interface GenerateRecord {
  generator: string;
  settings: Partial;
}

export interface LevelRecord {
  blocks: Record<string, Partial>;
  generate: GenerateRecord[];
  spawns: SpawnRecord[];
  rules: RuleRecord[];
  /** Hand-placed anchors (E12 design note 2.2), published before the level's generators run. */
  anchors: { name: string; at: number[] }[];
}

/** The whole compiled content: `content.gen.json`, but for the hash. */
export interface CompiledContent {
  format: 1;
  /**
   * The content hash (`contentHash`). The compiler gives it, and `content.gen.json` leaves it out: a line that every content
   * change rewrites makes any two branches conflict (issue 43). `Content.hash` works it out when it is absent.
   */
  hash?: string;
  /** Records by kind, then id. The one `game` record has the id "". */
  kinds: Record<string, Record<string, unknown>>;
  text: Record<string, Record<string, string>>;
}

export const CONTENT_FORMAT = 1;

/** The hash that saves, replays and caches know the content by: FNV-1a 64 of its canonical JSON, 16 hexadecimal digits. */
export function contentHash(content: Pick<CompiledContent, 'kinds' | 'text'>): string {
  return fnv64(canonicalJson({ format: CONTENT_FORMAT, kinds: content.kinds, text: content.text } as unknown as SaveValue));
}
