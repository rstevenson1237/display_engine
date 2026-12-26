// What a person has said about a game's assets (docs/design/E26-review-page.md): which versions are approved, and notes. The review page,
// `content:check` and `display-engine review` share these functions. They read no file and no page, so the same answer has the same effect
// wherever it is given. What a version is, and what changed, is particular to a type: audio/approvals.ts for sound, art.ts for the rest.

import { soundChanges, type ListenItem, type ListenType, type Recipe } from '../audio/approvals.ts';
import { artChanges, checkKeptArt, type ArtItem, type ArtType, type KeptArt } from './art.ts';

/** Every type of asset that a person can approve, in the order that the page lists them. */
export const ASSET_TYPES = ['model', 'sprite', 'picture', 'sound', 'tune'] as const;
export type AssetType = (typeof ASSET_TYPES)[number];

/** An asset of a game as it is now. */
export type ReviewItem = ListenItem | ArtItem;

export const isSound = (item: ReviewItem): item is ListenItem => item.type === 'sound' || item.type === 'tune';

/** An approved version: its key, the day, and what it takes to show it again. */
export type Approval<K = Recipe | KeptArt> = { key: string; date: string } & K;

/** A note, and the version it was written about. */
export interface Remark { text: string; key: string; date: string }

export interface Entry<K = Recipe | KeptArt> { approved?: Approval<K>; note?: Remark }

/** Everything said about a game's assets, by type and id. */
export type Approvals = { format: 1 } & Record<ListenType, Record<string, Entry<Recipe>>> & Record<ArtType, Record<string, Entry<KeptArt>>>;

/** The approvals files, which lie beside the game's `content.config.ts`, and the types that each holds. */
export const APPROVAL_FILES: Readonly<Record<string, readonly AssetType[]>> = {
  'audio-approvals.json': ['sound', 'tune'],
  'art-approvals.json': ['model', 'sprite', 'picture'],
};

/** One answer from a reviewer. `text` is a note's; an empty one removes the note. */
export interface Answer {
  do: 'approve' | 'withdraw' | 'note';
  type: AssetType;
  id: string;
  /** The version the answer is about. */
  key: string;
  /** The day of the answer, as `2026-12-23`. */
  date: string;
  text?: string;
}

export const noApprovals = (): Approvals => ({ format: 1, model: {}, sprite: {}, picture: {}, sound: {}, tune: {} });

export interface ItemState {
  state: 'approved' | 'changed' | 'new';
  /** For `changed`: what is different now, such as `the style`. */
  changes: string[];
}

/** Where an asset stands: approved as it is now, changed since it was approved, or never approved. */
export function stateOf(item: ReviewItem, approvals: Approvals): ItemState {
  const approved = approvals[item.type][item.id]?.approved;
  if (approved === undefined) return { state: 'new', changes: [] };
  if (approved.key === item.key) return { state: 'approved', changes: [] };
  const changes = isSound(item) ? soundChanges(item, approved as Approval<Recipe>) : artChanges(item.kept, approved as Approval<KeptArt>);
  return { state: 'changed', changes };
}

/**
 * The approvals after an answer. Throws when the answer cannot hold: the game has no such asset, or it has changed since the
 * reviewer saw or heard it. A note is kept even then, because it still says something about the asset.
 */
export function applyAnswer(items: readonly ReviewItem[], approvals: Approvals, answer: Answer): Approvals {
  const { type, id, key, date } = answer;
  const item = items.find((i) => i.type === type && i.id === id);
  if (item === undefined) throw new Error(`the game has no ${type} "${id}"`);
  const entry: Entry = { ...approvals[type][id] };
  switch (answer.do) {
    case 'approve':
      if (item.key !== key) throw new Error(`${type} "${id}" has changed since it was approved: review it again`);
      entry.approved = { key, date, ...item.kept };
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

const HEADER = 'asset review:';
/** What a review of sounds started with before the page showed every asset (E20). */
const OLD_HEADER = 'listening review:';

/** Answers as lines: the game's title, then one line each. */
export function answersText(game: string, answers: readonly Answer[]): string {
  return [`${HEADER} ${game}`, ...answers.map((a) =>
    `${a.do} ${a.type} ${a.id} ${a.key} ${a.date}${a.do === 'note' ? ` ${oneLine(a.text ?? '')}` : ''}`.trimEnd())].join('\n') + '\n';
}

/** Reads `answersText` back. Blank lines and code fences are skipped. Throws at a line it cannot read. */
export function parseAnswers(text: string): { game: string; answers: Answer[] } {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l !== '' && !l.startsWith('```'));
  const first = lines.shift() ?? '';
  const header = [HEADER, OLD_HEADER].find((h) => first.startsWith(h));
  if (header === undefined) throw new Error(`a review starts with "${HEADER} <game>", not "${first}"`);
  const answers = lines.map((line): Answer => {
    const m = /^(approve|withdraw|note) (model|sprite|picture|sound|tune) ([a-z0-9/_-]+) (\S+) (\d{4}-\d\d-\d\d)(?: (.*))?$/.exec(line);
    if (m === null) throw new Error(`cannot read the line "${line}"`);
    const [, does, type, id, key, date, note] = m;
    if (does !== 'note' && note !== undefined) throw new Error(`only a note has text: "${line}"`);
    return {
      do: does as Answer['do'], type: type as AssetType, id: id!, key: key!, date: date!, ...(does === 'note' ? { text: note ?? '' } : {}),
    };
  });
  return { game: first.slice(header.length).trim(), answers };
}

// ---------------------------------------------------------------------------------------------------------------
// The files.

/** The text of the file that holds these types, with ids in order so that a change is a small diff. */
export function approvalsText(approvals: Approvals, types: readonly AssetType[]): string {
  const sorted = (entries: Record<string, Entry>): Record<string, Entry> =>
    Object.fromEntries(Object.entries(entries).sort(([a], [b]) => (a < b ? -1 : 1)));
  return `${JSON.stringify({ format: 1, ...Object.fromEntries(types.map((t) => [t, sorted(approvals[t])])) }, null, 2)}\n`;
}

/** Reads the file that holds these types. Throws, saying where, when it does not hold what `approvalsText` writes. */
export function parseApprovals(text: string, types: readonly AssetType[]): Partial<Approvals> {
  const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
  const need = (ok: boolean, where: string): void => { if (!ok) throw new Error(`${where} is missing or of the wrong type`); };
  const json: unknown = JSON.parse(text);
  if (!isObject(json) || json['format'] !== 1) throw new Error('it is not an approvals file of format 1');
  for (const type of types) {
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
        if (type === 'sound' || type === 'tune') {
          need(typeof a['rate'] === 'number', `${where}.approved.rate`);
          for (const f of ['spec', 'style']) need(isObject(a[f]), `${where}.approved.${f}`);
        } else {
          checkKeptArt(type, a, `${where}.approved`);
        }
      }
      if (note !== undefined) {
        need(isObject(note), `${where}.note`);
        for (const f of ['text', 'key', 'date']) need(typeof (note as Record<string, unknown>)[f] === 'string', `${where}.note.${f}`);
      }
    }
  }
  return Object.fromEntries(types.map((t) => [t, json[t]])) as Partial<Approvals>;
}

/** What `content:check` says about a game's approvals: a line for each thing a person has still to do. */
export function approvalWarnings(items: readonly ReviewItem[], approvals: Approvals): string[] {
  const names = (list: readonly ReviewItem[]): string => list.map((i) => `${i.type} "${i.id}"`).join(', ');
  const at = items.map((item) => ({ item, ...stateOf(item, approvals) }));
  const out: string[] = [];
  const fresh = at.filter((a) => a.state === 'new').map((a) => a.item);
  if (fresh.length > 0) out.push(`${fresh.length} not approved by a person yet: ${names(fresh)}`);
  for (const a of at) {
    if (a.state === 'changed') out.push(`${names([a.item])} is not the version that was approved: ${a.changes.join(' and ')} changed`);
    const note = approvals[a.item.type][a.item.id]?.note;
    if (note !== undefined && a.state !== 'approved') {
      out.push(`${names([a.item])} has a note${note.key === a.item.key ? '' : ' about an earlier version'}: ${note.text}`);
    }
  }
  const known = new Set(items.map((i) => `${i.type} "${i.id}"`));
  const gone = ASSET_TYPES.flatMap((type) => Object.keys(approvals[type]).map((id) => `${type} "${id}"`)).filter((n) => !known.has(n));
  if (gone.length > 0) out.push(`answers about assets the game no longer has: ${gone.join(', ')}`);
  return out;
}
