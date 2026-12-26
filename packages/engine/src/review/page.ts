// The review page itself (docs/design/E26-review-page.md): the list, the chosen asset, and the answers. Answers go to the development server
// when there is one. On a published page they stay in the browser, as lines to copy.

import { listenItems, type Recipe } from '../audio/approvals.ts';
import { type CompiledContent } from '../content/index.ts';
import { defaultWorker } from '../procgen/plugin.ts';
import { WorkerPool } from '../procgen/pool.ts';
import {
  alreadyHolds, answersText, applyAnswer, ASSET_TYPES, isSound, parseAnswers, stateOf, type Answer, type Approval, type Approvals, type AssetType,
  type ItemState, type ReviewItem,
} from './approvals.ts';
import { type ArtItem, type KeptArt, type KeptViews } from './art.ts';
import { briefProblems, briefsOf, type Brief } from './brief.ts';
import { el } from './dom.ts';
import { modelPart, type ModelRoom } from './model-part.ts';
import { type Part } from './part.ts';
import { picturePart, pictureSheet, type Background } from './picture-part.ts';
import { PictureFiles } from './pixels.ts';
import { soundPart, SoundRoom } from './sound-part.ts';
import { Stage, type LevelLight } from './stage.ts';
import { STYLE } from './style.ts';

/** What the page shows. The content plugin writes it (content/dev/review.ts). */
interface Data {
  title: string;
  content: Pick<CompiledContent, 'kinds'>;
  levels: Record<string, LevelLight>;
  art: { items: ArtItem[]; absent: { type: AssetType; id: string; why: string }[] };
  approvals: Approvals;
}

/** Where the page gets its data: from the development server at this path, or from the build, with its files at `files`. */
export type ReviewOptions = { server: string } | { data: Data; files: string };

/** For checks. */
export interface ReviewState {
  /** The chosen asset, or the sheet, once it can be seen or heard. */
  ready: string | null;
  playing: boolean;
  /** How loud the output is now, from 0 to 1. */
  level: number;
  warnings: string[];
  /** What models hold on the graphics card. */
  memory: { geometries: number; textures: number };
}

export interface ReviewPage {
  /** Gets the data again and shows it. */
  reload(): void;
  /** Shows a message at the top, or takes it away. */
  say(message: string): void;
  readonly state: ReviewState;
}

const STATE_TEXT: Record<ItemState['state'], string> = { approved: '✓ approved', changed: '△ changed', new: '○ not approved' };
const TYPE_TITLE: Record<AssetType, string> = { model: 'Models', sprite: 'Sprites', picture: 'Pictures', sound: 'Sounds', tune: 'Tunes' };

const nameOf = (item: ReviewItem): string => `${item.type} ${item.id}`;
/** The group that lists an asset, which for a picture is the first part of its id. */
const groupOf = (item: ReviewItem): string =>
  (item.type === 'picture' ? `Pictures: ${item.id.slice(0, item.id.indexOf('/'))}` : TYPE_TITLE[item.type]);

/** Today where the reviewer is, as `2026-12-23`. */
function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const list = (words: readonly string[]): string => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`);

/** Fills the document with the page. */
export function startReview(options: ReviewOptions): ReviewPage {
  const server = 'server' in options ? options.server : undefined;
  const filesAt = 'files' in options ? options.files : `${server}files/`;
  let data: Data | undefined;
  let items: ReviewItem[] = [];
  let briefs = new Map<string, Brief>();
  let approvals: Approvals;
  let answers: Answer[] = [];
  /** The chosen asset by its name, or `sheet <group>`. */
  let chosen: string | undefined;
  let ready: string | null = null;
  let part: Part | undefined;
  /** Notes that were typed and not saved, by asset. */
  const drafts = new Map<string, string>();
  /** Counts the assets shown, so that one that finishes loading late is dropped. */
  let turn = 0;
  const warnings: string[] = [];

  const message = el('p', { className: 'say', role: 'alert' });
  const heading = el('h1');
  const count = el('span', { className: 'soft' });
  const nav = el('nav', { ariaLabel: 'Assets' });
  const main = el('main');
  const review = el('section', { ariaLabel: 'Your answers', hidden: true });
  document.head.append(el('style', { textContent: STYLE }));
  document.body.append(el('header', { className: 'top' }, heading, count, message),
    el('div', { className: 'columns' }, nav, el('div', {}, review, main)));
  review.style.marginBottom = '1rem';

  const say = (text: string): void => { message.textContent = text; };
  const warn = (text: string): void => { warnings.push(text); say(text); };
  const storeKey = (): string => `display-engine:review:${data!.title}`;

  const pool = new WorkerPool(defaultWorker);
  const sounds = new SoundRoom(pool, warn);
  const pictures = new PictureFiles(filesAt);
  // Made at the first model, because a game with none needs no WebGL.
  let stage: Stage | undefined;

  /** Takes new data, applies the answers kept in this browser, and shows it all. */
  function show(next: Data): void {
    data = next;
    items = [...next.art.items, ...listenItems(next.content)];
    briefs = briefsOf(next.content);
    stage?.setLevels(next.levels);
    approvals = next.approvals;
    if (server === undefined) {
      answers = [];
      for (const answer of stored()) {
        if (alreadyHolds(approvals, answer)) continue;
        try {
          approvals = applyAnswer(items, approvals, answer);
          answers.push(answer);
        } catch (err) {
          say(`An answer you gave earlier no longer holds: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
    }
    document.title = `Review: ${next.title}`;
    heading.textContent = `Review: ${next.title}`;
    if (!items.some((i) => nameOf(i) === chosen || `sheet ${groupOf(i)}` === chosen)) chosen = undefined;
    if (chosen === undefined) {
      const first = items.find((i) => stateOf(i, approvals).state !== 'approved') ?? items[0];
      if (first !== undefined) chosen = nameOf(first);
    }
    drawList();
    drawReview();
    void draw();
  }

  /** The answers kept in this browser. */
  function stored(): Answer[] {
    try {
      const text = localStorage.getItem(storeKey());
      return text === null ? [] : parseAnswers(text).answers;
    } catch {
      return [];
    }
  }

  function store(): void {
    try {
      if (answers.length === 0) localStorage.removeItem(storeKey());
      else localStorage.setItem(storeKey(), answersText(data!.title, answers));
    } catch {
      say('This browser keeps nothing for this page: copy your answers before you leave it.');
    }
  }

  async function give(given: Answer[]): Promise<void> {
    say('');
    if (server === undefined) {
      // A new answer takes the place of the earlier one of its sort. One that restores what the game has needs no line.
      const sort = (a: Answer): string => `${a.type} ${a.id} ${a.do === 'note' ? 'note' : 'verdict'}`;
      for (const answer of given) {
        answers = answers.filter((a) => sort(a) !== sort(answer));
        if (!alreadyHolds(data!.approvals, answer)) answers.push(answer);
      }
      store();
      show(data!);
      return;
    }
    try {
      const reply = await fetch(`${server}review`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: answersText(data!.title, given) }),
      });
      if (!reply.ok) throw new Error(await reply.text());
      show(await reply.json() as Data);
    } catch (err) {
      say(`Not saved: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  function drawList(): void {
    const groups = new Map<string, ReviewItem[]>();
    for (const type of ASSET_TYPES) {
      for (const item of items) {
        if (item.type !== type) continue;
        const group = groupOf(item);
        groups.set(group, [...(groups.get(group) ?? []), item]);
      }
    }
    const choose = (name: string): void => { chosen = name; say(''); drawList(); void draw(); };
    const button = (name: string, ...content: Node[]): HTMLElement => {
      const b = el('button', { onclick: () => choose(name) }, ...content);
      if (name === chosen) b.ariaCurrent = 'true';
      return b;
    };
    const absent = data!.art.absent;
    nav.replaceChildren(
      ...[...groups].flatMap(([group, of]) => [
        el('h3', { textContent: group }),
        ...(of.length > 1 && (of[0]!.type === 'picture' || of[0]!.type === 'sprite')
          ? [button(`sheet ${group}`, el('span', { textContent: `All ${of.length} at once` }))] : []),
        ...of.map((item) => {
          const { state } = stateOf(item, approvals);
          const label = item.type === 'picture' ? item.id.slice(item.id.indexOf('/') + 1) : item.id;
          return button(nameOf(item), el('span', { textContent: label }), el('span', { className: `state ${state}`, textContent: STATE_TEXT[state] }));
        }),
      ]),
      ...(absent.length === 0 ? [] : [el('h3', { textContent: 'Nothing to review yet' }),
        ...absent.map((a) => el('p', { className: 'absent soft', textContent: `${a.type} ${a.id}: ${a.why}` }))]));
    const done = items.filter((i) => stateOf(i, approvals).state === 'approved').length;
    count.textContent = items.length === 0 ? '' : `${done} of ${items.length} approved`;
  }

  function drawReview(): void {
    review.hidden = answers.length === 0;
    if (answers.length === 0) return;
    const text = answersText(data!.title, answers);
    const copy = el('button', { className: 'main', textContent: 'Copy' });
    copy.onclick = () => {
      navigator.clipboard.writeText(text).then(() => { copy.textContent = 'Copied'; },
        () => say('The browser did not allow copying: select the lines and copy them.'));
    };
    review.replaceChildren(
      el('h3', { textContent: `Your answers (${answers.length})` }),
      el('p', { className: 'soft', textContent: 'This page cannot change the game. Copy these lines and send them to whoever works on it:'
        + ' npm run review -- <file> saves them. Until then they are kept in this browser only.' }),
      el('pre', { textContent: text }),
      el('div', { className: 'row' }, copy, el('button', { textContent: 'Discard all', onclick: () => { answers = []; store(); show(data!); } })));
  }

  const approve = (item: ReviewItem): Answer => ({ do: 'approve', type: item.type, id: item.id, key: item.key, date: today() });

  async function draw(): Promise<void> {
    part?.dispose();
    part = undefined;
    ready = null;
    const mine = ++turn;
    if (chosen?.startsWith('sheet ') === true) { await drawSheet(chosen, mine); return; }
    const item = items.find((i) => nameOf(i) === chosen);
    if (item === undefined) {
      main.replaceChildren(el('section', {}, el('p', { textContent: 'This game has no assets to review yet, so there is nothing to approve. The page shows '
        + 'its models, sprites, sounds and tunes, and the pictures that it paints in the module named by pictures in content.config.ts.' })));
      return;
    }
    const { state, changes } = stateOf(item, approvals);
    const { approved, note } = approvals[item.type][item.id] ?? {};
    const older = state === 'changed' ? approved : undefined;
    const brief = briefs.get(nameOf(item));
    const shown = partOf(item, older, brief);
    part = shown;
    const status = state === 'approved' ? `Approved on ${approved!.date}.`
      : state === 'new' ? 'Nobody has approved it yet.' : `Approved on ${approved!.date}, and ${list(changes)} changed since.`;
    main.replaceChildren(
      el('section', {}, el('h2', { textContent: item.id }), el('p', { textContent: status }),
        ...shown.about.map((line) => el('p', { className: 'soft', textContent: line }))),
      briefPart(item, brief), ...shown.sections, answerPart(item, state, note), ...shown.details);
    await shown.ready;
    if (mine === turn) ready = nameOf(item);
  }

  function partOf(item: ReviewItem, older: Approval | undefined, brief: Brief | undefined): Part {
    if (isSound(item)) {
      const intensities = new Map(Object.entries(data!.content.kinds['intensity'] ?? {}).map(([id, r]) => [id, (r as { level?: number }).level ?? 0]));
      return soundPart(sounds, intensities, { item, older: older as Approval<Recipe> | undefined, brief, say });
    }
    if (item.type === 'model') return modelPart(modelRoom(), (state) => item.loops?.includes(state) ?? true, { item, older: older as Approval<KeptArt> | undefined, brief, say });
    return picturePart(pictures, backgrounds(), { item, older: older as Approval<KeptViews> | undefined, brief, say });
  }

  function modelRoom(): ModelRoom {
    if (stage === undefined) {
      stage = new Stage();
      stage.setLevels(data!.levels);
    }
    const { kinds } = data!.content;
    const game = Object.values(kinds['game'] ?? {})[0] as { startLevel?: string | null; profile?: string } | undefined;
    const display = kinds['display']?.[game?.profile ?? ''] as { internalHeight?: number } | undefined;
    const levels = Object.keys(data!.levels).sort().map((id) => ({ id, lamp: data!.levels[id]!.lamp !== undefined }));
    const start = (levels.find(({ id }) => id === game?.startLevel) ?? levels[0])?.id;
    return { stage, pool, files: filesAt, levels, start, lines: display?.internalHeight ?? 0 };
  }

  /** Each level's background colour, to see a picture against. */
  function backgrounds(): Background[] {
    return Object.entries(data!.levels).sort(([a], [b]) => (a < b ? -1 : 1)).flatMap(([id, { environment }]) => {
      const colour = (environment as { background?: number | null }).background;
      return typeof colour === 'number' ? [{ name: `Level ${id}`, css: `#${colour.toString(16).padStart(6, '0')}` }] : [];
    });
  }

  function briefPart(item: ReviewItem, brief: Brief | undefined): HTMLElement {
    const root = el('section', { ariaLabel: 'Brief' }, el('h3', { textContent: 'Brief' }));
    if (brief === undefined) {
      root.append(el('p', { className: 'soft', textContent: `No brief says what this ${item.type} must do.` }));
      return root;
    }
    if (brief.reads !== '') root.append(el('p', { textContent: brief.reads }));
    const wants = [...(brief.height > 0 ? [`${brief.height} m tall`] : []), ...(brief.pixels > 0 ? [`about ${brief.pixels} pixels tall on the screen`] : []),
      ...(brief.states.length > 0 ? [`states ${list(brief.states)}`] : []), ...(brief.triangles > 0 ? [`at most ${brief.triangles} triangles`] : []),
      ...(brief.sockets.length > 0 ? [`sockets ${list(brief.sockets)}`] : []), ...(brief.facings > 0 ? [`${brief.facings} facings`] : [])];
    if (wants.length > 0) root.append(el('p', { className: 'soft', textContent: `Asks for: ${wants.join('; ')}.` }));
    for (const problem of isSound(item) ? [] : briefProblems(brief, item)) root.append(el('p', { className: 'flag', textContent: `△ It ${problem}.` }));
    return root;
  }

  async function drawSheet(name: string, mine: number): Promise<void> {
    const group = name.slice('sheet '.length);
    const of = items.filter((i): i is ArtItem => !isSound(i) && groupOf(i) === group);
    const left = of.filter((i) => stateOf(i, approvals).state !== 'approved');
    const sheet = pictureSheet(pictures, of.map((item) => {
      const { state } = stateOf(item, approvals);
      return {
        item, state: STATE_TEXT[state], older: state === 'changed' ? approvals[item.type][item.id]?.approved as Approval<KeptViews> : undefined,
        open: () => { chosen = nameOf(item); drawList(); void draw(); },
      };
    }));
    const button = left.length === 0 ? [] : [el('div', { className: 'row' }, el('button', {
      className: 'main', textContent: `Approve these ${left.length}`, onclick: () => void give(left.map(approve)),
    }))];
    main.replaceChildren(el('section', { ariaLabel: group }, el('h2', { textContent: group }),
      el('p', { textContent: left.length === 0 ? 'All of them are approved.' : `${left.length} of ${of.length} are not approved as they are now.` }), ...button, sheet.root));
    await sheet.ready;
    if (mine === turn) ready = name;
  }

  function answerPart(item: ReviewItem, state: ItemState['state'], note: { text: string; key: string; date: string } | undefined): HTMLElement {
    const { type, id, key } = item;
    const name = nameOf(item);
    const text = el('textarea', { rows: 2, value: drafts.get(name) ?? note?.text ?? '', placeholder: 'What should change?', ariaLabel: 'Note' });
    text.oninput = () => drafts.set(name, text.value);
    const date = today();
    const verdict = state === 'approved'
      ? el('button', { textContent: 'Withdraw approval', onclick: () => void give([{ do: 'withdraw', type, id, key, date }]) })
      : el('button', { className: 'main', textContent: 'Approve', onclick: () => void give([approve(item)]) });
    const save = el('button', {
      textContent: 'Save note', onclick: () => { drafts.delete(name); void give([{ do: 'note', type, id, key, date, text: text.value }]); },
    });
    const about = note === undefined ? '' : `Noted on ${note.date}${note.key === key ? '' : ', about an earlier version'}.`;
    return el('section', { ariaLabel: 'Your answer' }, el('h3', { textContent: 'Your answer' }), text,
      el('div', { className: 'row' }, verdict, save, el('span', { className: 'soft', textContent: about })));
  }

  function reload(): void {
    if (server === undefined) return;
    fetch(`${server}data`).then(async (reply) => {
      if (!reply.ok) throw new Error(await reply.text());
      say('');
      show(await reply.json() as Data);
    }).catch((err: unknown) => say(`The assets could not be read: ${err instanceof Error ? err.message : String(err)}`));
  }

  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => part?.redraw());
  if ('data' in options) show(options.data);
  else reload();

  const page: ReviewPage = {
    reload,
    say,
    get state() {
      return {
        ready, playing: sounds.player.playing !== undefined, level: sounds.player.level(), warnings: [...warnings],
        memory: stage?.memory ?? { geometries: 0, textures: 0 },
      };
    },
  };
  // Browser checks read the page's state here.
  (globalThis as { __review?: ReviewPage }).__review = page;
  return page;
}
