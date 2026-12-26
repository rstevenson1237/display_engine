// A sound or tune on the review page (docs/design/E20-listening-page.md section 4): its versions to play, and the library's checks of it.

import { canRemake, recipeRequest, type Check, type ListenItem, type Recipe } from '../audio/approvals.ts';
import { SoundBank } from '../audio/bank.ts';
import { checkRequest } from '../audio/render.ts';
import { GenCache } from '../procgen/cache.ts';
import { type WorkerPool } from '../procgen/pool.ts';
import { el } from './dom.ts';
import { titles, type Part, type PartOptions } from './part.ts';
import { Player } from './player.ts';
import { VersionView, versionRequests } from './sound-view.ts';

const CHECK_TEXT: Record<Check['status'], string> = { pass: '✓ pass', flag: '△ look', fail: '✕ fail', skip: '– skipped' };

/** Bytes of rendered sounds the page keeps in the browser. */
const CACHE_LIMIT = 100 * 1024 * 1024;

/** What the sounds of one page share: the player, the rendered samples and the checks already made. */
export class SoundRoom {
  readonly player = new Player();
  readonly bank: SoundBank<AudioBuffer>;
  readonly #pool: WorkerPool;
  readonly #checks = new Map<string, Promise<Check[]>>();

  constructor(pool: WorkerPool, warn: (message: string) => void) {
    this.#pool = pool;
    this.bank = new SoundBank<AudioBuffer>({
      make(channels, rate) {
        const buffer = new AudioBuffer({ length: Math.max(1, channels[0]!.length), numberOfChannels: channels.length, sampleRate: rate });
        channels.forEach((c, i) => buffer.copyToChannel(c, i));
        return buffer;
      },
      pool: () => pool,
      cache: new GenCache({ name: 'display-engine-listening-1', limit: CACHE_LIMIT }),
      warn: (_key, message) => warn(message),
    });
  }

  /** The library's checks of a sound as it is now, made once for each version. */
  checksOf(item: ListenItem): Promise<Check[]> {
    let found = this.#checks.get(item.key);
    if (found === undefined) {
      const sound = recipeRequest(item.type, item.id, item.kept);
      found = this.#pool.run({ kind: 'sound-check', key: `check-${item.key}`, sound })
        .then(({ bytes }) => JSON.parse(new TextDecoder().decode(bytes)) as Check[], () => checkRequest(sound));
      this.#checks.set(item.key, found);
    }
    return found;
  }
}

/** `intensities` are those that a tune's layers may join at, with their levels. */
export function soundPart(room: SoundRoom, intensities: ReadonlyMap<string, number>, options: PartOptions<ListenItem, Recipe>): Part {
  const { item, older, say } = options;
  const compare = older !== undefined && canRemake(item.type, item.id, older) ? older : undefined;
  const about = [item.usedBy.length === 0 ? `No ${item.type === 'tune' ? 'music track' : 'cue'} plays it.`
    : `Played by ${item.usedBy.map((u) => `${u.id} (volume ${u.volume})`).join(', ')}. It plays here at its own level, before that volume.`];
  if (older !== undefined && compare === undefined) {
    about.unshift('The approved version cannot be played again, because the generator that made it has changed.');
  }
  const versions = el('section', {}, el('p', { className: 'soft', textContent: 'Making the sound…' }));
  const checks = el('section', { ariaLabel: 'Checks' }, el('h3', { textContent: 'Checks' }), el('p', { className: 'soft', textContent: 'Checking…' }));
  let views: VersionView[] = [];
  let gone = false;

  void room.checksOf(item).then((found) => {
    checks.replaceChildren(el('h3', { textContent: 'Checks' }), el('div', { className: 'checks' }, ...found.flatMap((c) => [
      el('span', { className: c.status, textContent: CHECK_TEXT[c.status] }), el('span', { textContent: c.id }),
      el('span', { className: 'soft', textContent: c.detail })])));
  }, (err: unknown) => { if (!gone) say(`The checks could not run: ${err instanceof Error ? err.message : String(err)}`); });

  const redraw = (): void => {
    const span = Math.max(...views.map((v) => v.duration));
    for (const v of views) v.draw(span);
  };
  const recipes: Recipe[] = compare === undefined ? [item.kept] : [item.kept, compare];
  const requests = recipes.flatMap((r) => versionRequests(item.type, item.id, r));
  room.bank.keep(requests);
  const ready = room.bank.prepare(requests).then(() => {
    if (gone) return;
    const title = titles(compare);
    views = recipes.map((recipe, i) => new VersionView({
      title: compare === undefined ? 'Listen' : i === 0 ? title.now : title.before,
      type: item.type, id: item.id, recipe, bank: room.bank, player: room.player, intensities,
    }));
    redraw();
    versions.replaceWith(...views.map((v) => v.root));
  });
  return { about, sections: [versions], details: [checks], ready, redraw, dispose: () => { gone = true; room.player.stop(); } };
}
