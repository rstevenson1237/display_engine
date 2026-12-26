// A sprite or a painted picture on the review page (docs/design/E26-review-page.md section 6): one view at a time, large, at its size in the
// game and as a silhouette, beside the approved version and with the pixels that differ.

import { type ArtItem, type ArtView, type KeptViews, type Pixels, diffPixels } from './art.ts';
import { el } from './dom.ts';
import { titles, type Part, type PartOptions } from './part.ts';
import { canvasOf, silhouette, type Loaded, type PictureFiles } from './pixels.ts';

/** How tall the large picture is drawn, at most, in screen pixels. */
const LARGE = 288;

/** A background to see a picture against: its name, and a CSS colour or `chequered`. */
export interface Background { name: string; css: string }

const BACKGROUNDS: Background[] = [{ name: 'Chequered', css: 'chequered' }, { name: 'Light', css: '#f0f0f0' }, { name: 'Dark', css: '#101010' }];

/** Choices that hold while the reviewer goes from one picture to the next. */
const chosen = { background: 'Chequered' };

/** A picture with its title, drawn `scale` times its size with hard pixels. */
function figure(title: string, scale: number, background: string): { root: HTMLElement; canvas: HTMLCanvasElement; caption: HTMLElement; scale: number } {
  const canvas = el('canvas', { role: 'img', ariaLabel: title });
  canvas.className = background === 'chequered' ? 'pixels chequered' : 'pixels';
  if (background !== 'chequered') canvas.style.background = background;
  const caption = el('figcaption', { textContent: title });
  return { root: el('figure', {}, canvas, caption), canvas, caption, scale };
}

/** The rows of a view's first frame that hold a pixel that can be seen. */
function rowsSeen({ width, data }: Pixels, frame: number): number {
  let first = -1, last = -1;
  for (let i = 3; i < data.length; i += 4) {
    const pixel = (i - 3) / 4;
    if (data[i] === 0 || pixel % width >= frame) continue;
    last = Math.floor(pixel / width);
    if (first < 0) first = last;
  }
  return first < 0 ? 0 : last - first + 1;
}

export function picturePart(files: PictureFiles, levels: readonly Background[], options: PartOptions<ArtItem, KeptViews>): Part {
  const { item, older, brief, say } = options;
  const now = (item.kept as KeptViews).views;
  const before = older?.views ?? {};
  const names = [...new Set([...Object.keys(now), ...Object.keys(before)])];
  const changed = (name: string): boolean => older !== undefined && now[name]?.hash !== before[name]?.hash;
  const backgrounds = [...BACKGROUNDS, ...levels];
  const title = titles(older);

  let view = names.find(changed) ?? names[0]!;
  let playing = false;
  let flipped = false;
  let gone = false;
  let clock = 0;
  let turn = 0;
  const controls = el('div', { className: 'row' });
  const picture = el('div', { className: 'figures' });
  const root = el('section', { ariaLabel: 'Look' }, controls, picture);

  const load = (v: ArtView | undefined): Promise<Loaded | undefined> => (v === undefined ? Promise.resolve(undefined)
    : files.get(v.hash).catch(() => { say('A picture of the approved version is missing from approved-art/.'); return undefined; }));

  /** The frame to show after some milliseconds. */
  const frameAt = (v: ArtView, ms: number): number => {
    const durations = v.durations;
    if (durations === undefined || !playing) return 0;
    let left = ms % durations.reduce((a, b) => a + b, 0);
    return Math.max(0, durations.findIndex((d) => (left -= d) < 0));
  };
  const paint = (canvas: HTMLCanvasElement, from: HTMLCanvasElement, v: ArtView, scale: number, ms: number): void => {
    canvas.width = v.width;
    canvas.height = v.height;
    canvas.style.width = `${v.width * scale}px`;
    canvas.getContext('2d')!.drawImage(from, -frameAt(v, ms) * v.width, 0);
  };

  function drawControls(): void {
    const views = names.length < 2 ? [] : names.map((name) => {
      const button = el('button', { textContent: changed(name) ? `△ ${name}` : name, onclick: () => { view = name; void draw(); } });
      button.ariaPressed = String(name === view);
      return button;
    });
    const background = el('select', { ariaLabel: 'Background', onchange: () => { chosen.background = background.value; void draw(); } },
      ...backgrounds.map((b) => el('option', { textContent: b.name, value: b.name, selected: b.name === chosen.background })));
    const play = (now[view]?.frames ?? 1) < 2 ? [] : [el('button', {
      textContent: playing ? 'Stop' : 'Play', onclick: () => { playing = !playing; void draw(); },
    })];
    const flip = older === undefined || !changed(view) ? [] : [el('button', {
      textContent: flipped ? 'Show the present one' : 'Flip to the approved one', onclick: () => { flipped = !flipped; void draw(); },
    })];
    controls.replaceChildren(...views, ...play, ...flip, el('label', {}, 'Background ', background));
  }

  async function draw(): Promise<void> {
    cancelAnimationFrame(clock);
    drawControls();
    const mine = ++turn;
    // A brief says how tall a sprite is in the game, which is less than its frame. All its views keep the scale of the first, where it rests.
    const rest = item.type === 'sprite' ? now[Object.keys(now)[0]!] : undefined;
    const [a, b, r] = await Promise.all([load(now[view]), load(before[view]), load(rest)]);
    if (gone || mine !== turn) return;
    const css = (backgrounds.find((x) => x.name === chosen.background) ?? backgrounds[0]!).css;
    const v = now[view], w = before[view];
    const large = Math.max(1, Math.floor(LARGE / Math.max(v?.height ?? 1, w?.height ?? 1)));
    const shown: { canvas: HTMLCanvasElement; from: HTMLCanvasElement; view: ArtView; scale: number }[] = [];
    const figures: HTMLElement[] = [];
    const put = (name: string, from: HTMLCanvasElement, of: ArtView, scale: number, back: string): HTMLElement => {
      const f = figure(name, scale, back);
      shown.push({ canvas: f.canvas, from, view: of, scale });
      figures.push(f.root);
      return f.caption;
    };
    if (a !== undefined && v !== undefined) {
      const flip = flipped && b !== undefined && w !== undefined;
      put(older === undefined ? 'Large' : flip ? title.before : title.now, flip ? b.canvas : a.canvas, flip ? w : v, large, css);
    }
    if (older !== undefined && changed(view)) {
      if (b !== undefined && w !== undefined) put(title.before, b.canvas, w, large, css);
      if (a === undefined || b === undefined) figures.push(el('p', { className: 'soft', textContent: a === undefined ? 'This view is gone.' : 'This view is new.' }));
      else {
        const { count, marked } = diffPixels(a.pixels, b.pixels);
        put('What differs', canvasOf(marked), v ?? w!, large, css).textContent = `${count} ${count === 1 ? 'pixel differs' : 'pixels differ'}`;
      }
    } else if (older !== undefined) figures.push(el('p', { className: 'soft', textContent: 'This view is the approved one.' }));
    if (a !== undefined && v !== undefined) {
      const scale = brief !== undefined && brief.pixels > 0 ? brief.pixels / ((r !== undefined && rest !== undefined && rowsSeen(r.pixels, rest.width)) || v.height) : 1;
      put(brief !== undefined && brief.pixels > 0 ? 'At its size in the game' : 'At its own size', a.canvas, v, scale, css);
      put('Silhouette', canvasOf(silhouette(a.pixels)), v, scale, '#f0f0f0');
    }
    picture.replaceChildren(...figures);
    const start = performance.now();
    const step = (): void => {
      for (const s of shown) paint(s.canvas, s.from, s.view, s.scale, performance.now() - start);
      if (playing && !gone) clock = requestAnimationFrame(step);
    };
    step();
  }

  const sizes = [...new Set(Object.values(now).map((v) => `${v.width} by ${v.height}`))].join(', ');
  const about = [`${names.length} ${names.length === 1 ? 'view' : 'views'}, ${sizes} pixels.`];
  return { about, sections: [root], details: [], ready: draw(), redraw: () => {}, dispose: () => { gone = true; cancelAnimationFrame(clock); } };
}

/** Every picture of a group at once, each with its approved version when that is another. */
export function pictureSheet(files: PictureFiles, list: { item: ArtItem; older: KeptViews | undefined; state: string; open(): void }[]): { root: HTMLElement; ready: Promise<void> } {
  const waits: Promise<void>[] = [];
  const cells = list.map(({ item, older, state, open }) => {
    const row = (views: Record<string, ArtView>): HTMLElement => el('div', { className: 'row' }, ...Object.entries(views).map(([name, v]) => {
      const holder = el('span', { title: name });
      waits.push(files.get(v.hash).then(({ canvas }) => {
        const copy = el('canvas', { width: v.width, height: v.height, className: 'pixels chequered', role: 'img', ariaLabel: `${item.id} ${name}` });
        copy.style.width = `${v.width * Math.max(1, Math.floor(64 / v.height))}px`;
        copy.getContext('2d')!.drawImage(canvas, 0, 0);
        holder.replaceWith(copy);
      }, () => { holder.textContent = '?'; }));
      return holder;
    }));
    return el('div', { className: 'cell' }, el('button', { textContent: item.id, onclick: open }), el('span', { className: 'soft', textContent: state }),
      row((item.kept as KeptViews).views), ...(older === undefined ? [] : [el('span', { className: 'soft', textContent: 'Approved:' }), row(older.views)]));
  });
  return { root: el('div', { className: 'sheet' }, ...cells), ready: Promise.all(waits).then(() => {}) };
}
