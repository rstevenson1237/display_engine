// What a person has said about a game's generated sounds and tunes (docs/design/E20-listening-page.md): which versions are
// approved, and notes. The listening page, `content:check` and `audio review` share these functions. They read no file
// and no page, so the same answer has the same effect wherever it is given.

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
export interface ListenItem extends Recipe {
  type: ListenType;
  id: string;
  /** The key of this version. An approval of it holds for as long as the key stays the same. */
  key: string;
  /** The cues or music tracks that play it, with their volumes. */
  usedBy: { id: string; volume: number }[];
}

/** An approved version: its key, and what it takes to make it again. */
export interface Approval extends Recipe { key: string; date: string }

/** A note, and the version it was written about. */
export interface Remark { text: string; key: string; date: string }

export interface Entry { approved?: Approval; note?: Remark }

/** The contents of `audio-approvals.json`. */
export interface Approvals {
  format: 1;
  sound: Record<string, Entry>;
  tune: Record<string, Entry>;
}

/** One answer from a listener. `text` is a note's; an empty one removes the note. */
export interface Answer {
  do: 'approve' | 'withdraw' | 'note';
  type: ListenType;
  id: string;
  /** The version the answer is about. */
  key: string;
  /** The day of the answer, as `2026-12-23`. */
  date: string;
  text?: string;
}

export const noApprovals = (): Approvals => ({ format: 1, sound: {}, tune: {} });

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
    return { type, id, ...recipe, key: soundKey(recipeRequest(type, id, recipe)), usedBy };
  };
  return [
    ...all(SoundKind).map(([id, r]) => item('sound', id, soundSpec(r), r['style'] as string,
      cues.filter(([, c]) => c.sound === id).map(([cue, c]) => ({ id: cue, volume: c.volume })))),
    ...all(TuneKind).map(([id, r]) => item('tune', id, tuneSpec(r), r['style'] as string,
      music.filter(([, m]) => m.tune === id).map(([track, m]) => ({ id: track, volume: m.volume })))),
  ];
}

/** True when the approved version can be made again: the generator still gives its recipe the key it had. */
export function canRemake(type: ListenType, id: string, approval: Approval): boolean {
  try {
    return soundKey(recipeRequest(type, id, approval)) === approval.key;
  } catch {
    // The generator no longer accepts the recipe.
    return false;
  }
}

export interface ItemState {
  state: 'approved' | 'changed' | 'new';
  /** For `changed`: what is different now, such as `the style`. */
  changes: string[];
}

/** Where an item stands: approved as it is now, changed since it was approved, or never approved. */
export function stateOf(item: ListenItem, approvals: Approvals): ItemState {
  const approved = approvals[item.type][item.id]?.approved;
  if (approved === undefined) return { state: 'new', changes: [] };
  if (approved.key === item.key) return { state: 'approved', changes: [] };
  const differs = (a: unknown, b: unknown): boolean => canonicalJson(a as SaveValue) !== canonicalJson(b as SaveValue);
  const changes: string[] = [];
  if (differs(approved.spec, item.spec)) changes.push(`the ${item.type}`);
  if (differs(approved.style, item.style)) changes.push('the style');
  if (approved.rate !== item.rate) changes.push('the sample rate');
  if (!canRemake(item.type, item.id, approved)) changes.push('the generator');
  return { state: 'changed', changes };
}

/**
 * The approvals after an answer. Throws when the answer cannot hold: the game has no such sound, or it has changed since the
 * listener heard it. A note is kept even then, because it still says something about the sound.
 */
export function applyAnswer(items: readonly ListenItem[], approvals: Approvals, answer: Answer): Approvals {
  const { type, id, key, date } = answer;
  const item = items.find((i) => i.type === type && i.id === id);
  if (item === undefined) throw new Error(`the game has no ${type} "${id}"`);
  const entry: Entry = { ...approvals[type][id] };
  switch (answer.do) {
    case 'approve':
      if (item.key !== key) throw new Error(`${type} "${id}" has changed since it was approved: listen again`);
      entry.approved = { key, date, rate: item.rate, spec: item.spec, style: item.style };
      break;
    case 'withdraw':
      if (entry.approved?.key !== key) throw new Error(`${type} "${id}" has no approval of that version to withdraw`);
      delete entry.approved;
      break;
    case 'note': {
      const text = oneLine(answer.text ?? '');
      if (text === '') delete entry.note;
      else entry.note = { text, key, date };
    }
  }
  const { [id]: _old, ...others } = approvals[type];
  return { ...approvals, [type]: Object.keys(entry).length === 0 ? others : { ...others, [id]: entry } };
}

/** True when an answer would change nothing. */
export function alreadyHolds(approvals: Approvals, answer: Answer): boolean {
  const entry = approvals[answer.type][answer.id];
  switch (answer.do) {
    case 'approve': return entry?.approved?.key === answer.key;
    case 'withdraw': return entry?.approved?.key !== answer.key;
    case 'note': return (entry?.note?.text ?? '') === oneLine(answer.text ?? '');
  }
}

const oneLine = (text: string): string => text.replace(/\s+/g, ' ').trim();

// ---------------------------------------------------------------------------------------------------------------
// Answers as text, to carry from a published page to the repository.

const HEADER = 'listening review:';

/** Answers as lines: the game's title, then one line each. */
export function answersText(game: string, answers: readonly Answer[]): string {
  return [`${HEADER} ${game}`, ...answers.map((a) =>
    `${a.do} ${a.type} ${a.id} ${a.key} ${a.date}${a.do === 'note' ? ` ${oneLine(a.text ?? '')}` : ''}`.trimEnd())].join('\n') + '\n';
}

/** Reads `answersText` back. Blank lines and code fences are skipped. Throws at a line it cannot read. */
export function parseAnswers(text: string): { game: string; answers: Answer[] } {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l !== '' && !l.startsWith('```'));
  const first = lines.shift() ?? '';
  if (!first.startsWith(HEADER)) throw new Error(`a review starts with "${HEADER} <game>", not "${first}"`);
  const answers = lines.map((line): Answer => {
    const m = /^(approve|withdraw|note) (sound|tune) ([a-z0-9-]+) (\S+) (\d{4}-\d\d-\d\d)(?: (.*))?$/.exec(line);
    if (m === null) throw new Error(`cannot read the line "${line}"`);
    const [, does, type, id, key, date, note] = m;
    if (does !== 'note' && note !== undefined) throw new Error(`only a note has text: "${line}"`);
    return {
      do: does as Answer['do'], type: type as ListenType, id: id!, key: key!, date: date!, ...(does === 'note' ? { text: note ?? '' } : {}),
    };
  });
  return { game: first.slice(HEADER.length).trim(), answers };
}

// ---------------------------------------------------------------------------------------------------------------
// The file.

/** The file's text, with ids in order so that a change is a small diff. */
export function approvalsText(approvals: Approvals): string {
  const sorted = (entries: Record<string, Entry>): Record<string, Entry> =>
    Object.fromEntries(Object.entries(entries).sort(([a], [b]) => (a < b ? -1 : 1)));
  return `${JSON.stringify({ format: 1, sound: sorted(approvals.sound), tune: sorted(approvals.tune) }, null, 2)}\n`;
}

/** Reads the file. Throws, saying where, when it does not hold what `approvalsText` writes. */
export function parseApprovals(text: string): Approvals {
  const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
  const need = (ok: boolean, where: string): void => { if (!ok) throw new Error(`${where} is missing or of the wrong type`); };
  const json: unknown = JSON.parse(text);
  if (!isObject(json) || json['format'] !== 1) throw new Error('it is not an approvals file of format 1');
  for (const type of LISTEN_TYPES) {
    const entries = json[type];
    need(isObject(entries), type);
    for (const [id, entry] of Object.entries(entries as Record<string, unknown>)) {
      const where = `${type}.${id}`;
      need(isObject(entry), where);
      const { approved, note } = entry as Record<string, unknown>;
      if (approved !== undefined) {
        need(isObject(approved), `${where}.approved`);
        const a = approved as Record<string, unknown>;
        for (const f of ['key', 'date']) need(typeof a[f] === 'string', `${where}.approved.${f}`);
        need(typeof a['rate'] === 'number', `${where}.approved.rate`);
        for (const f of ['spec', 'style']) need(isObject(a[f]), `${where}.approved.${f}`);
      }
      if (note !== undefined) {
        need(isObject(note), `${where}.note`);
        for (const f of ['text', 'key', 'date']) need(typeof (note as Record<string, unknown>)[f] === 'string', `${where}.note.${f}`);
      }
    }
  }
  return json as unknown as Approvals;
}

/** What `content:check` says about a game's approvals: a line for each thing a person has still to do. */
export function approvalWarnings(items: readonly ListenItem[], approvals: Approvals): string[] {
  const names = (list: readonly ListenItem[]): string => list.map((i) => `${i.type} "${i.id}"`).join(', ');
  const at = items.map((item) => ({ item, ...stateOf(item, approvals) }));
  const out: string[] = [];
  const fresh = at.filter((a) => a.state === 'new').map((a) => a.item);
  if (fresh.length > 0) out.push(`${fresh.length} not approved by a listener yet: ${names(fresh)}`);
  for (const a of at) {
    if (a.state === 'changed') out.push(`${names([a.item])} is not the version that was approved: ${a.changes.join(' and ')} changed`);
    const note = approvals[a.item.type][a.item.id]?.note;
    if (note !== undefined && a.state !== 'approved') {
      out.push(`${names([a.item])} has a note${note.key === a.item.key ? '' : ' about an earlier version'}: ${note.text}`);
    }
  }
  const known = new Set(items.map((i) => `${i.type} "${i.id}"`));
  const gone = LISTEN_TYPES.flatMap((type) => Object.keys(approvals[type]).map((id) => `${type} "${id}"`)).filter((n) => !known.has(n));
  if (gone.length > 0) out.push(`answers about sounds the game no longer has: ${gone.join(', ')}`);
  return out;
}
