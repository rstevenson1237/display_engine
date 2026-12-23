// The listening page itself (docs/design/E20-listening-page.md): the list, the chosen sound, and the answers. Answers go to
// the development server when there is one. On a published page they stay in the browser, as lines to copy.

import {
  alreadyHolds, answersText, applyAnswer, canRemake, listenItems, parseAnswers, recipeRequest, stateOf, type Answer, type Approvals, type Check,
  type ItemState, type ListenItem,
} from '../audio/approvals.ts';
import { SoundBank } from '../audio/bank.ts';
import { checkRequest } from '../audio/render.ts';
import { type CompiledContent } from '../content/index.ts';
import { GenCache } from '../procgen/cache.ts';
import { defaultWorker } from '../procgen/plugin.ts';
import { WorkerPool } from '../procgen/pool.ts';
import { el } from './dom.ts';
import { Player } from './player.ts';
import { STYLE } from './style.ts';
import { VersionView, versionRequests } from './version.ts';

/** What the page shows. The content plugin writes it (content/dev/listen.ts). */
interface Data {
  title: string;
  content: Pick<CompiledContent, 'kinds'>;
  approvals: Approvals;
}

/** Where the page gets its data: from the development server at this path, or from the build. */
export type ListeningOptions = { server: string } | { data: Data };

/** For checks. */
export interface ListeningState {
  /** The chosen item, once its sounds are ready to play. */
  ready: string | null;
  playing: boolean;
  /** How loud the output is now, from 0 to 1. */
  level: number;
  warnings: string[];
}

export interface ListeningPage {
  /** Gets the data again and shows it. */
  reload(): void;
  /** Shows a message at the top, or takes it away. */
  say(message: string): void;
  readonly state: ListeningState;
}

const STATE_TEXT: Record<ItemState['state'], string> = { approved: '✓ approved', changed: '△ changed', new: '○ not approved' };
const CHECK_TEXT: Record<Check['status'], string> = { pass: '✓ pass', flag: '△ look', fail: '✕ fail', skip: '– skipped' };

/** Bytes of rendered sounds the page keeps in the browser. */
const CACHE_LIMIT = 100 * 1024 * 1024;

const nameOf = (item: ListenItem): string => `${item.type} ${item.id}`;

/** Today where the listener is, as `2026-12-23`. */
function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Fills the document with the page. */
export function startListening(options: ListeningOptions): ListeningPage {
  const server = 'server' in options ? options.server : undefined;
  let data: Data | undefined;
  let items: ListenItem[] = [];
  let approvals: Approvals;
  let answers: Answer[] = [];
  let chosen: string | undefined;
  let ready: string | null = null;
  let views: VersionView[] = [];
  /** Notes that were typed and not saved, by item. */
  const drafts = new Map<string, string>();
  /** Counts the items shown, so that one that finishes loading late is dropped. */
  let turn = 0;
  const warnings: string[] = [];

  const player = new Player();
  const pool = new WorkerPool(defaultWorker);
  const checks = new Map<string, Promise<Check[]>>();
  const bank = new SoundBank<AudioBuffer>({
    make(channels, rate) {
      const buffer = new AudioBuffer({ length: Math.max(1, channels[0]!.length), numberOfChannels: channels.length, sampleRate: rate });
      channels.forEach((c, i) => buffer.copyToChannel(c, i));
      return buffer;
    },
    pool: () => pool,
    cache: new GenCache({ name: 'display-engine-listening-1', limit: CACHE_LIMIT }),
    warn: (_key, message) => { warnings.push(message); say(message); },
  });

  const message = el('p', { className: 'say', role: 'alert' });
  const heading = el('h1');
  const count = el('span', { className: 'soft' });
  const list = el('nav', { ariaLabel: 'Sounds' });
  const main = el('main');
  const review = el('section', { ariaLabel: 'Your answers', hidden: true });
  document.head.append(el('style', { textContent: STYLE }));
  document.body.append(el('header', { className: 'top' }, heading, count, message),
    el('div', { className: 'columns' }, list, el('div', {}, review, main)));
  review.style.marginBottom = '1rem';

  const say = (text: string): void => { message.textContent = text; };
  const storeKey = (): string => `display-engine:listening:${data!.title}`;

  /** Takes new data, applies the answers kept in this browser, and shows it all. */
  function show(next: Data): void {
    data = next;
    items = listenItems(next.content);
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
    document.title = `Listen: ${next.title}`;
    heading.textContent = `Listen: ${next.title}`;
    if (!items.some((i) => nameOf(i) === chosen)) chosen = undefined;
    if (chosen === undefined) {
      const first = items.find((i) => stateOf(i, approvals).state !== 'approved') ?? items[0];
      if (first !== undefined) chosen = nameOf(first);
    }
    drawList();
    drawReview();
    void drawItem();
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

  async function give(answer: Answer): Promise<void> {
    say('');
    if (server === undefined) {
      // A new answer takes the place of the earlier one of its sort. One that restores what the game has needs no line.
      const sort = (a: Answer): string => `${a.type} ${a.id} ${a.do === 'note' ? 'note' : 'verdict'}`;
      answers = answers.filter((a) => sort(a) !== sort(answer));
      if (!alreadyHolds(data!.approvals, answer)) answers.push(answer);
      store();
      show(data!);
      return;
    }
    try {
      const reply = await fetch(`${server}review`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: answersText(data!.title, [answer]) }),
      });
      if (!reply.ok) throw new Error(await reply.text());
      show(await reply.json() as Data);
    } catch (err) {
      say(`Not saved: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  function drawList(): void {
    const part = (type: ListenItem['type'], title: string): Node[] => {
      const of = items.filter((i) => i.type === type);
      if (of.length === 0) return [];
      return [el('h3', { textContent: title }), ...of.map((item) => {
        const { state } = stateOf(item, approvals);
        const button = el('button', { onclick: () => { chosen = nameOf(item); drawList(); void drawItem(); } },
          el('span', { textContent: item.id }), el('span', { className: `state ${state}`, textContent: STATE_TEXT[state] }));
        if (nameOf(item) === chosen) button.ariaCurrent = 'true';
        return button;
      })];
    };
    list.replaceChildren(...part('sound', 'Sounds'), ...part('tune', 'Tunes'));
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
        + ' `npm run audio:review` saves them. Until then they are kept in this browser only.' }),
      el('pre', { textContent: text }),
      el('div', { className: 'row' }, copy, el('button', { textContent: 'Discard all', onclick: () => { answers = []; store(); show(data!); } })));
  }

  async function drawItem(): Promise<void> {
    player.stop();
    const mine = ++turn;
    ready = null;
    views = [];
    const item = items.find((i) => nameOf(i) === chosen);
    if (item === undefined) {
      main.replaceChildren(el('section', {}, el('p', { textContent: 'This game has no `sound` or `tune` records, so there is nothing to approve.' })));
      return;
    }
    const { state, changes } = stateOf(item, approvals);
    const { approved, note } = approvals[item.type][item.id] ?? {};
    const older = state === 'changed' && approved !== undefined ? approved : undefined;
    const compare = older !== undefined && canRemake(item.type, item.id, older) ? older : undefined;

    const used = item.usedBy.length === 0 ? `No ${item.type === 'tune' ? 'music track' : 'cue'} plays it.`
      : `Played by ${item.usedBy.map((u) => `${u.id} (volume ${u.volume})`).join(', ')}. It plays here at its own level, before that volume.`;
    const status = state === 'approved' ? `Approved on ${approved!.date}.`
      : state === 'new' ? 'Nobody has approved it yet.' : `Approved on ${approved!.date}, and ${changes.join(' and ')} changed since.`;
    const lost = older !== undefined && compare === undefined
      ? [el('p', { className: 'soft', textContent: 'The approved version cannot be played again, because the generator that made it has changed.' })] : [];
    const versions = el('section', {}, el('p', { className: 'soft', textContent: 'Making the sound…' }));
    const checkList = el('section', { ariaLabel: 'Checks' }, el('h3', { textContent: 'Checks' }), el('p', { className: 'soft', textContent: 'Checking…' }));
    main.replaceChildren(el('section', {}, el('h2', { textContent: item.id }), el('p', { textContent: status }), ...lost,
      el('p', { className: 'soft', textContent: used })), versions, answerPart(item, state, note), checkList);

    void checksOf(item).then((found) => {
      if (mine !== turn) return;
      checkList.replaceChildren(el('h3', { textContent: 'Checks' }), el('div', { className: 'checks' }, ...found.flatMap((c) => [
        el('span', { className: c.status, textContent: CHECK_TEXT[c.status] }), el('span', { textContent: c.id }),
        el('span', { className: 'soft', textContent: c.detail })])));
    }, (err: unknown) => { if (mine === turn) say(`The checks could not run: ${err instanceof Error ? err.message : String(err)}`); });

    const recipes = compare === undefined ? [item] : [item, compare];
    const requests = recipes.flatMap((r) => versionRequests(item.type, item.id, r));
    bank.keep(requests);
    await bank.prepare(requests);
    if (mine !== turn) return;
    const intensities = new Map(Object.entries(data!.content.kinds['intensity'] ?? {}).map(([id, r]) => [id, (r as { level?: number }).level ?? 0]));
    views = recipes.map((recipe, i) => new VersionView({
      title: compare === undefined ? 'Listen' : i === 0 ? 'As it is now' : `As approved on ${compare.date}`,
      type: item.type, id: item.id, recipe, bank, player, intensities,
    }));
    drawPictures();
    versions.replaceWith(...views.map((v) => v.root));
    ready = nameOf(item);
  }

  function drawPictures(): void {
    const span = Math.max(...views.map((v) => v.duration));
    for (const v of views) v.draw(span);
  }

  /** The library's checks of the item as it is now, made once for each version. */
  function checksOf(item: ListenItem): Promise<Check[]> {
    let found = checks.get(item.key);
    if (found === undefined) {
      const sound = recipeRequest(item.type, item.id, item);
      found = pool.run({ kind: 'sound-check', key: `check-${item.key}`, sound })
        .then(({ bytes }) => JSON.parse(new TextDecoder().decode(bytes)) as Check[], () => checkRequest(sound));
      checks.set(item.key, found);
    }
    return found;
  }

  function answerPart(item: ListenItem, state: ItemState['state'], note: { text: string; key: string; date: string } | undefined): HTMLElement {
    const { type, id, key } = item;
    const name = nameOf(item);
    const text = el('textarea', { rows: 2, value: drafts.get(name) ?? note?.text ?? '', placeholder: 'What should change?', ariaLabel: 'Note' });
    text.oninput = () => drafts.set(name, text.value);
    const date = today();
    const approve = state === 'approved'
      ? el('button', { textContent: 'Withdraw approval', onclick: () => void give({ do: 'withdraw', type, id, key, date }) })
      : el('button', { className: 'main', textContent: 'Approve', onclick: () => void give({ do: 'approve', type, id, key, date }) });
    const save = el('button', {
      textContent: 'Save note', onclick: () => { drafts.delete(name); void give({ do: 'note', type, id, key, date, text: text.value }); },
    });
    const about = note === undefined ? '' : `Noted on ${note.date}${note.key === key ? '' : ', about an earlier version'}.`;
    return el('section', { ariaLabel: 'Your answer' }, el('h3', { textContent: 'Your answer' }), text,
      el('div', { className: 'row' }, approve, save, el('span', { className: 'soft', textContent: about })));
  }

  function reload(): void {
    if (server === undefined) return;
    fetch(`${server}data`).then(async (reply) => {
      if (!reply.ok) throw new Error(await reply.text());
      say('');
      show(await reply.json() as Data);
    }).catch((err: unknown) => say(`The sounds could not be read: ${err instanceof Error ? err.message : String(err)}`));
  }

  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', drawPictures);
  if ('data' in options) show(options.data);
  else reload();

  const page: ListeningPage = {
    reload,
    say,
    get state() { return { ready, playing: player.playing !== undefined, level: player.level(), warnings: [...warnings] }; },
  };
  // Browser checks read the page's state here.
  (globalThis as { __listening?: ListeningPage }).__listening = page;
  return page;
}
