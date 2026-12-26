// E20 and E26 tests in Node, on sounds (docs/design/E20-listening-page.md section 5): what makes an approval out of date, answers as text, the
// file, and what the content check says. art.test.ts covers the other types, and tests/accept/review.spec.ts the page.

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { FIELDS, renderSound } from '../soundgen/index.ts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { compileOrThrow } from '../content/fixtures.ts';
import { contentCommand, reviewCommand } from '../content/dev/commands.ts';
import { readApprovals } from '../content/dev/review.ts';
import { scenePlugin } from '../scene/index.ts';
import { canRemake, listenItems, type ListenItem } from '../audio/approvals.ts';
import { audioContent } from '../audio/kinds.ts';
import {
  alreadyHolds, answersText, applyAnswer, approvalsText, approvalWarnings, noApprovals, parseAnswers, parseApprovals, stateOf, type Answer, type Approvals,
} from './approvals.ts';

const DATE = '2026-12-23';
const SOUND = ['sound', 'tune'] as const;
const AUDIO = `
audio-settings "default" sample-rate=8000
sound-style "default" roughness=0.4 key="D" scale="minor"
sound "clash" variants=2 {
    strike "metal" pitch=620 damp=0.2
}
sound "beep" {
    tone pitch=300 decay=0.1
}
cue "hit" volume=0.5 sound="clash"
tune "song" tempo=240 bars=1 {
    layer "pad" instrument="pad"
}
music "battle" tune="song"
`;

const itemsOf = (audio: string): ListenItem[] =>
  listenItems(compileOrThrow({ 'game.kdl': 'game title="Test"', 'audio.kdl': audio }, [scenePlugin, audioContent]).data);
const items = itemsOf(AUDIO);
const find = (list: ListenItem[], id: string): ListenItem => list.find((i) => i.id === id)!;
const answer = (item: ListenItem, does: Answer['do'], text?: string): Answer =>
  ({ do: does, type: item.type, id: item.id, key: item.key, date: DATE, ...(text === undefined ? {} : { text }) });
/** Every item approved, as read back from the file. */
const approveAll = (list: ListenItem[]): Approvals =>
  ({ ...noApprovals(), ...parseApprovals(approvalsText(list.reduce((a, i) => applyAnswer(list, a, answer(i, 'approve')), noApprovals()), SOUND), SOUND) });

describe('states', () => {
  it('lists sounds and tunes with what plays them', () => {
    expect(items.map((i) => [i.type, i.id, i.usedBy])).toEqual([
      ['sound', 'beep', []], ['sound', 'clash', [{ id: 'hit', volume: 0.5 }]], ['tune', 'song', [{ id: 'battle', volume: 1 }]],
    ]);
    expect(items.every((i) => i.kept.rate === 8000)).toBe(true);
    expect(items.map((i) => stateOf(i, noApprovals()).state)).toEqual(['new', 'new', 'new']);
  });

  it('holds the key of the approved version, and survives the file', () => {
    const approvals = approveAll(items);
    for (const i of items) {
      expect(approvals[i.type][i.id]!.approved!.key).toBe(i.key);
      expect(stateOf(i, approvals)).toEqual({ state: 'approved', changes: [] });
      expect(canRemake(i.type, i.id, approvals[i.type][i.id]!.approved!)).toBe(true);
    }
  });

  it('is out of date when the sound, the style or the sample rate changes, and says which', () => {
    const approvals = approveAll(items);
    const states = (from: string, to: string): Record<string, string[]> =>
      Object.fromEntries(itemsOf(AUDIO.replace(from, to)).map((i) => [i.id, stateOf(i, approvals).changes]));
    expect(states('pitch=620', 'pitch=600')).toEqual({ beep: [], clash: ['the sound'], song: [] });
    expect(states('variants=2', 'variants=3')).toEqual({ beep: [], clash: ['the sound'], song: [] });
    expect(states('tempo=240', 'tempo=200')).toEqual({ beep: [], clash: [], song: ['the tune'] });
    expect(states('roughness=0.4', 'roughness=0.5')).toEqual({ beep: ['the style'], clash: ['the style'], song: ['the style'] });
    expect(states('sample-rate=8000', 'sample-rate=16000').clash).toEqual(['the sample rate']);
    // How a cue plays it is not part of the sound.
    expect(states('volume=0.5', 'volume=0.9')).toEqual({ beep: [], clash: [], song: [] });
  });

  it('is out of date when the generator changes, and cannot be made again', () => {
    const approvals = approveAll(items);
    // An approval from another generator: the same recipe had another key.
    approvals.sound['clash']!.approved!.key = 'sound-0000000000000000';
    expect(stateOf(find(items, 'clash'), approvals)).toEqual({ state: 'changed', changes: ['the generator'] });
    expect(canRemake('sound', 'clash', approvals.sound['clash']!.approved!)).toBe(false);
    // A recipe the library no longer accepts.
    (approvals.sound['clash']!.approved!.spec as unknown as Record<string, unknown>)['gone'] = 1;
    expect(stateOf(find(items, 'clash'), approvals).changes).toEqual(['the sound', 'the generator']);
  });

  it('keeps sounds approved when only the music\'s key, scale or echo changes', () => {
    const approvals = approveAll(items);
    for (const [from, to] of [['key="D"', 'key="E"'], ['scale="minor"', 'scale="major"'], ['key="D"', 'key="D" echo=0.9']] as const) {
      const changed = itemsOf(AUDIO.replace(from, to));
      expect(changed.map((i) => stateOf(i, approvals).state)).toEqual(['approved', 'approved', 'changed']);
    }
    // Which is right only while the library makes the same samples: every kind of block, with and without them.
    for (const kind of Object.keys(FIELDS.blocks)) {
      const block = { kind, ...('material' in FIELDS.blocks[kind as 'strike'] ? { material: 'metal' } : {}) } as never;
      const make = (style: object): Float32Array => renderSound({ blocks: [block] }, style, { rate: 8000 }).samples;
      expect(make({ key: 'E', scale: 'dorian', echo: 0.9 }), kind).toEqual(make({}));
    }
  });
});

describe('answers', () => {
  const clash = find(items, 'clash');

  it('go to text and back', () => {
    const answers = [answer(clash, 'approve'), answer(find(items, 'song'), 'note', 'the drums\n are  too loud'), answer(clash, 'note', '')];
    const text = answersText('My game: two', answers);
    expect(text.split('\n')[0]).toBe('asset review: My game: two');
    // Lines from a page published before E26.
    expect(parseAnswers(text.replace('asset review:', 'listening review:'))).toEqual(parseAnswers(text));
    const back = parseAnswers(`\`\`\`text\n${text}\n\`\`\``);
    expect(back.game).toBe('My game: two');
    expect(back.answers).toEqual([answers[0], { ...answers[1], text: 'the drums are too loud' }, answers[2]]);
  });

  it('are refused when misspelled', () => {
    expect(() => parseAnswers('approve sound clash k 2026-12-23')).toThrow(/starts with/);
    expect(() => parseAnswers(`listening review: a\naprove sound clash k ${DATE}`)).toThrow(/cannot read the line "aprove/);
    expect(() => parseAnswers(`listening review: a\napprove sound clash k ${DATE} nice`)).toThrow(/only a note/);
  });

  it('hold only for the version that was heard', () => {
    const old = { ...answer(clash, 'approve'), key: 'sound-old' };
    expect(() => applyAnswer(items, noApprovals(), old)).toThrow(/has changed since it was approved/);
    expect(() => applyAnswer(items, noApprovals(), { ...old, id: 'gone' })).toThrow(/no sound "gone"/);
    expect(() => applyAnswer(items, noApprovals(), answer(clash, 'withdraw'))).toThrow(/no approval/);
    // A note about an earlier version still says something.
    expect(applyAnswer(items, noApprovals(), { ...answer(clash, 'note', 'harsh'), key: 'sound-old' }).sound['clash']!.note!.key).toBe('sound-old');
  });

  it('approve, note, withdraw and clear, leaving nothing behind', () => {
    const steps: Answer[] = [answer(clash, 'approve'), answer(clash, 'note', 'good'), answer(clash, 'withdraw'), answer(clash, 'note', '')];
    let a = noApprovals();
    for (const s of steps) {
      expect(alreadyHolds(a, s)).toBe(false);
      a = applyAnswer(items, a, s);
      expect(alreadyHolds(a, s)).toBe(true);
    }
    expect(a).toEqual(noApprovals());
  });
});

describe('the content check', () => {
  let dir = '';
  afterEach(() => { vi.restoreAllMocks(); if (dir !== '') rmSync(dir, { recursive: true }); dir = ''; });

  it('words what is left to do', () => {
    let a = applyAnswer(items, noApprovals(), answer(find(items, 'clash'), 'approve'));
    a = applyAnswer(items, a, answer(find(items, 'clash'), 'note', 'fine'));
    a = applyAnswer(items, a, answer(find(items, 'beep'), 'note', 'too thin'));
    a.tune['gone'] = {};
    expect(approvalWarnings(items, a)).toEqual([
      '2 not approved by a person yet: sound "beep", tune "song"', 'sound "beep" has a note: too thin',
      'answers about assets the game no longer has: tune "gone"',
    ]);
    expect(approvalWarnings(itemsOf(AUDIO.replace('620', '600')), a).slice(1, 3)).toEqual([
      'sound "beep" has a note: too thin', 'sound "clash" is not the version that was approved: the sound changed',
    ]);
    expect(approvalWarnings(items, approveAll(items))).toEqual([]);
  });

  it('warns and passes, takes a review, and fails for a broken file', async () => {
    const said: string[] = [];
    vi.spyOn(console, 'log').mockImplementation((line: string) => { said.push(line); });
    dir = mkdtempSync(path.join(os.tmpdir(), 'listen-'));
    writeFileSync(path.join(dir, 'package.json'), '{"type":"module"}');
    const engine = path.resolve(import.meta.dirname, '..');
    writeFileSync(path.join(dir, 'content.config.ts'), `import { audioContent } from '${engine}/audio/kinds.ts';
import { scenePlugin } from '${engine}/scene/index.ts';
export default { title: 'Test', layers: ['.'], plugins: [scenePlugin, audioContent], out: '.' };`);
    writeFileSync(path.join(dir, 'audio.kdl'), AUDIO);
    const games = { root: dir, dirs: [dir] };
    expect(await contentCommand('build', games)).toBe(0);
    expect(await contentCommand('check', games)).toBe(0);
    expect(said.some((l) => l.includes('3 not approved by a person yet'))).toBe(true);

    // One answer holds and one is about a version that is gone.
    const review = answersText('Test', [answer(find(items, 'clash'), 'approve'), { ...answer(find(items, 'song'), 'approve'), key: 'tune-old' }]);
    expect(await reviewCommand(review, games)).toBe(1);
    expect(said.at(-1)).toBe('audio-approvals.json: 1 answer(s) saved, 1 refused.');
    expect(Object.keys(readApprovals(dir).sound)).toEqual(['clash']);
    expect(await reviewCommand(review.replace('Test', 'Other'), games)).toBe(1);
    expect(said.at(-1)).toMatch(/No game has the title "Other"/);
    said.length = 0;
    expect(await contentCommand('check', games)).toBe(0);
    expect(said.some((l) => l.includes('2 not approved by a person yet: sound "beep", tune "song"'))).toBe(true);

    const file = path.join(dir, 'audio-approvals.json');
    writeFileSync(file, readFileSync(file, 'utf8').replace('"date"', '"day"'));
    expect(await contentCommand('check', games)).toBe(1);
    expect(said.join('\n')).toMatch(/sound\.clash\.approved\.date is missing/);
  });
});
