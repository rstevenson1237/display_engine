// A game's generated sounds and tunes as things to approve (docs/design/E20-listening-page.md): what each version is made from, its key, and
// what changed since an approval. What a person said about them is in review/approvals.ts, as for every type of asset (E26).

import { type Check, type SoundSpec, type StyleSpec, type TuneSpec } from '../soundgen/index.ts';
import { canonicalJson, loadData, type DataOf, type Kind, type SaveValue, type Schema } from '../core/index.ts';
import { type CompiledContent } from '../content/index.ts';
import { DEFAULT_STYLE, SoundKind, soundSpec, SoundStyleKind, TuneKind, tuneSpec } from './generated.ts';
import { AudioSettingsKind, CueKind, MusicKind } from './kinds.ts';
import { soundKey, type SoundRequest } from './render.ts';

export type { Check };

/** What can be approved: the content kinds that the soundgen library makes. */
export const LISTEN_TYPES = ['sound', 'tune'] as const;
export type ListenType = (typeof LISTEN_TYPES)[number];

/** Everything one version of a sound is made from, apart from its id. */
export interface Recipe {
  rate: number;
  spec: SoundSpec | TuneSpec;
  style: StyleSpec;
}

/** A sound or tune of a game as it is now. */
export interface ListenItem {
  type: ListenType;
  id: string;
  /** The key of this version. An approval of it holds for as long as the key stays the same. */
  key: string;
  /** What it takes to make this version again. An approval keeps it. */
  kept: Recipe;
  /** The cues or music tracks that play it, with their volumes. */
  usedBy: { id: string; volume: number }[];
}

/** Style fields that shape tunes only. The library puts them in a sound's key all the same (E20 design note 2). */
const TUNE_ONLY_STYLE = ['key', 'scale', 'echo'];

/** The part of a style that a sound of this type depends on. */
function styleFor(type: ListenType, style: StyleSpec): StyleSpec {
  if (type === 'tune') return style;
  return Object.fromEntries(Object.entries(style).filter(([name]) => !TUNE_ONLY_STYLE.includes(name)));
}

/** The request that makes one version of a sound, or of a tune. */
export function recipeRequest(type: ListenType, id: string, recipe: Recipe, variant = 0): SoundRequest {
  const { rate, style } = recipe;
  return type === 'sound' ? { type, id, rate, data: recipe.spec as SoundSpec, style, variant }
    : { type, id, rate, data: recipe.spec as TuneSpec, style };
}

/** Every generated sound and tune in the content, sounds first, each in id order. */
export function listenItems(content: Pick<CompiledContent, 'kinds'>): ListenItem[] {
  const all = <S extends Schema>(kind: Kind<S>): [string, DataOf<S>][] =>
    Object.entries(content.kinds[kind.name] ?? {}).sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([id, json]) => [id, loadData(kind.schema, json as Record<string, SaveValue>, `${kind.name} ${id}`)]);
  const styles = new Map(all(SoundStyleKind));
  const styleOf = (id: string): StyleSpec => (styles.get(id === '' ? DEFAULT_STYLE : id) ?? {}) as StyleSpec;
  const rate = new Map(all(AudioSettingsKind)).get('default')?.sampleRate ?? loadData(AudioSettingsKind.schema, {}, 'audio-settings').sampleRate;
  const cues = all(CueKind);
  const music = all(MusicKind);
  const item = (type: ListenType, id: string, spec: Recipe['spec'], style: string, usedBy: ListenItem['usedBy']): ListenItem => {
    const recipe: Recipe = { rate, spec, style: styleFor(type, styleOf(style)) };
    return { type, id, kept: recipe, key: soundKey(recipeRequest(type, id, recipe)), usedBy };
  };
  return [
    ...all(SoundKind).map(([id, r]) => item('sound', id, soundSpec(r), r['style'] as string,
      cues.filter(([, c]) => c.sound === id).map(([cue, c]) => ({ id: cue, volume: c.volume })))),
    ...all(TuneKind).map(([id, r]) => item('tune', id, tuneSpec(r), r['style'] as string,
      music.filter(([, m]) => m.tune === id).map(([track, m]) => ({ id: track, volume: m.volume })))),
  ];
}

/** True when the approved version can be made again: the generator still gives its recipe the key it had. */
export function canRemake(type: ListenType, id: string, approval: Recipe & { key: string }): boolean {
  try {
    return soundKey(recipeRequest(type, id, approval)) === approval.key;
  } catch {
    // The generator no longer accepts the recipe.
    return false;
  }
}

/** What is different between an approved version and the sound as it is now, such as `the style`. */
export function soundChanges(item: Pick<ListenItem, 'type' | 'id' | 'kept'>, approved: { key: string } & Recipe): string[] {
  const differs = (a: unknown, b: unknown): boolean => canonicalJson(a as SaveValue) !== canonicalJson(b as SaveValue);
  const changes: string[] = [];
  if (differs(approved.spec, item.kept.spec)) changes.push(`the ${item.type}`);
  if (differs(approved.style, item.kept.style)) changes.push('the style');
  if (approved.rate !== item.kept.rate) changes.push('the sample rate');
  if (!canRemake(item.type, item.id, approved)) changes.push('the generator');
  return changes;
}
