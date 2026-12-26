// A model on the review page (docs/design/E26-review-page.md section 6): as it is now beside the approved version, both turned and played together,
// large, at the size the game draws it, and as a silhouette.

import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { type WorkerPool } from '../procgen/pool.ts';
import { type ArtItem, type KeptArt, type KeptRecipe } from './art.ts';
import { el } from './dom.ts';
import { titles, type Part, type PartOptions } from './part.ts';
import { frame, Shown, type Framing, type Stage } from './stage.ts';

/** How tall the model is in the large picture, in screen pixels. */
const LARGE = 300;
/** How tall it is in the small ones when its brief does not say. */
const USUAL = 160;
/** The height of the screen that a brief's `pixels` are about. */
const SCREEN = 1080;
/** How far the model is turned at first, in degrees: a little to the side shows its depth. */
const START_TURN = 30;

/** Choices that hold while the reviewer goes from one model to the next. */
const chosen: { turn: number; level: string | undefined } = { turn: START_TURN, level: undefined };

/** What every model of one page needs. */
export interface ModelRoom {
  stage: Stage;
  pool: WorkerPool;
  /** Where the page's files are, with a slash at the end. */
  files: string;
  /** The levels whose light can be chosen, and the one the game starts with. */
  levels: readonly { id: string; lamp: boolean }[];
  start: string | undefined;
  /** How many lines the game draws its picture in, or 0 for every pixel of the screen. */
  lines: number;
}

async function fetchBytes(url: string): Promise<ArrayBuffer> {
  const reply = await fetch(url);
  if (!reply.ok) throw new Error('its file is not there');
  return reply.arrayBuffer();
}

/** Makes a model from its recipe. Throws when the generator is not the one that the version was made with. */
async function makeModel(room: ModelRoom, { recipe }: KeptRecipe, variant: number): Promise<{ bytes: ArrayBuffer; warnings?: string[] }> {
  const lib = await import('artgen-generate/models');
  if (lib.GENERATION !== recipe.generation) throw new Error('the generator that made it has changed');
  type Entry = Parameters<typeof lib.requestKey>[0];
  // A reviewer looks at variants before anyone has approved them, which the game may not.
  const options = { unreviewed: true };
  const key = lib.requestKey(recipe.entry as Entry, recipe.directionHash, 'model', { variant }, options);
  const at = (name: string): string => new URL(`${room.files}${name}`, location.href).href;
  return room.pool.run({
    kind: 'recipe', key, entry: recipe.entry, direction: recipe.direction, module: at(recipe.module),
    ...(recipe.finish === undefined ? {} : { finish: at(recipe.finish) }), request: { variant }, options,
  });
}

async function load(room: ModelRoom, kept: KeptArt, variant: number): Promise<{ model: Shown; warnings: string[] }> {
  const { bytes, warnings = [] } = 'recipe' in kept ? await makeModel(room, kept, variant)
    : { bytes: await fetchBytes(`${room.files}${(kept as { model: string }).model}`) };
  const gltf = await new GLTFLoader().parseAsync(bytes, '');
  return { model: new Shown(gltf.scene, gltf.animations), warnings };
}

const variantsOf = (kept: KeptArt | undefined): number => (kept !== undefined && 'recipe' in kept ? kept.recipe.variants : 0);

export function modelPart(room: ModelRoom, loops: (state: string) => boolean, options: PartOptions<ArtItem, KeptArt>): Part {
  const { item, older, brief, say } = options;
  const title = titles(older);
  const wanted = brief?.level ?? '';
  let level = chosen.level ?? (room.levels.some((l) => l.id === wanted) ? wanted : room.start) ?? '';
  let state = item.states.includes('idle') ? 'idle' : item.states[0] ?? '';
  let playing = false;
  let from = 0;
  let variant = 0;
  let gone = false;
  let turnOf = 0;
  let models: { title: string; model: Shown; warnings: string[] }[] = [];
  let framing: Framing | undefined;

  const controls = el('div', { className: 'row' });
  const pictures = el('div', { className: 'versions' });
  const facts = el('p', { className: 'soft' });
  const root = el('section', { ariaLabel: 'Look' }, controls, pictures, facts);
  let drawAll = (): void => {};

  /** Lays out the pictures of the versions that are loaded. */
  function layOut(): void {
    const tall = brief !== undefined && brief.pixels > 0 ? brief.pixels : USUAL;
    const lines = room.lines > 0 ? room.lines / SCREEN : devicePixelRatio;
    const jobs: (() => void)[] = [];
    const picture = (name: string, model: Shown, size: number, density: number, dark: boolean): HTMLElement => {
      const canvas = el('canvas', { role: 'img', ariaLabel: name });
      if (density < 1) canvas.className = 'pixels';
      jobs.push(() => {
        room.stage.draw(canvas, model, {
          framing: framing!, pixels: size * density, turn: (chosen.turn * Math.PI) / 180, light: dark ? 'silhouette' : { level },
        });
        canvas.style.width = `${canvas.width / density}px`;
      });
      if (size === LARGE) turnByDragging(canvas);
      return el('figure', {}, canvas, el('figcaption', { textContent: name }));
    };
    const inGame = brief !== undefined && brief.pixels > 0 ? 'At its size in the game' : `${USUAL} pixels tall`;
    pictures.replaceChildren(...models.map((m) => el('section', { ariaLabel: m.title }, ...(models.length > 1 ? [el('h3', { textContent: m.title })] : []), el('div', { className: 'figures' },
      picture('Large', m.model, LARGE, devicePixelRatio, false), picture(inGame, m.model, tall, lines, false),
      picture('Silhouette', m.model, tall, lines, true)))));
    const measures = models.map((m) => `${models.length > 1 ? `${m.title}: ` : ''}${(m.model.bounds.max.y - m.model.bounds.min.y).toFixed(2)} m tall,`
      + ` ${m.model.triangles} triangles.${m.warnings.map((w) => ` △ ${w}.`).join('')}`).join(' ');
    drawAll = () => {
      facts.textContent = room.levels.some((l) => l.id === level && l.lamp) ? `${measures} Lit by the level's sky and one of its lamps, two metres away.` : measures;
      const seconds = playing ? (performance.now() - from) / 1000 : 0;
      for (const { model } of models) model.pose(state, seconds, loops(state));
      for (const job of jobs) job();
    };
  }

  function turnByDragging(canvas: HTMLCanvasElement): void {
    canvas.style.cursor = 'grab';
    canvas.style.touchAction = 'pan-y';
    canvas.addEventListener('pointerdown', (e) => canvas.setPointerCapture(e.pointerId));
    canvas.addEventListener('pointermove', (e) => {
      if (!canvas.hasPointerCapture(e.pointerId)) return;
      chosen.turn = (((chosen.turn + e.movementX * 0.6) % 360) + 360) % 360;
      drawControls();
      if (!playing) drawAll();
    });
  }

  function drawControls(): void {
    const states = item.states.map((name) => {
      const button = el('button', { textContent: name, onclick: () => { state = name; from = performance.now(); drawControls(); if (!playing) drawAll(); } });
      button.ariaPressed = String(name === state);
      return button;
    });
    const play = item.states.length === 0 ? [] : [el('button', {
      textContent: playing ? 'Stop' : 'Play', onclick: () => { playing = !playing; from = performance.now(); drawControls(); if (playing) run(); else drawAll(); },
    })];
    const count = Math.min(...models.map((m) => (m.title === title.before ? variantsOf(older) : variantsOf(item.kept))), variantsOf(item.kept));
    const pick = el('select', { ariaLabel: 'Variant', onchange: () => { variant = Number(pick.value); void show(); } },
      ...Array.from({ length: count + 1 }, (_, i) => el('option', { textContent: String(i), value: String(i), selected: i === variant })));
    const light = el('select', { ariaLabel: 'Light', onchange: () => { chosen.level = level = light.value; drawAll(); } },
      ...room.levels.map(({ id }) => el('option', { textContent: `Level ${id}`, value: id, selected: id === level })),
      el('option', { textContent: 'Plain light', value: '', selected: level === '' }));
    const turn = el('input', { type: 'range', min: '0', max: '359', value: String(Math.round(chosen.turn)), ariaLabel: 'Turn' });
    turn.oninput = () => { chosen.turn = Number(turn.value); if (!playing) drawAll(); };
    controls.replaceChildren(...states, ...play, ...(count > 0 ? [el('label', {}, 'Variant ', pick)] : []),
      el('label', {}, 'Light ', light), el('label', {}, 'Turn ', turn));
  }

  function run(): void {
    if (!playing || gone) return;
    drawAll();
    requestAnimationFrame(run);
  }

  function drop(): void {
    for (const { model } of models) model.dispose();
    models = [];
  }

  async function show(): Promise<void> {
    const mine = ++turnOf;
    pictures.replaceChildren(el('p', { className: 'soft', textContent: 'Making the model…' }));
    drawAll = () => {};
    const versions = [{ title: older === undefined ? 'Model' : title.now, kept: item.kept, old: false },
      ...(older === undefined ? [] : [{ title: title.before, kept: older as KeptArt, old: true }])];
    const loaded = await Promise.all(versions.map(async ({ title: name, kept, old }) => {
      try {
        return { title: name, ...await load(room, kept, variant) };
      } catch (err) {
        if (mine === turnOf && !gone) {
          say(`${old ? 'The approved version' : 'The model'} cannot be shown: ${err instanceof Error ? err.message : String(err)}.`);
        }
        return undefined;
      }
    }));
    const found = loaded.filter((m) => m !== undefined);
    if (gone || mine !== turnOf) {
      for (const { model } of found) model.dispose();
      return;
    }
    drop();
    models = found;
    if (models.length === 0) { pictures.replaceChildren(); return; }
    framing = frame(models.map((m) => m.model));
    layOut();
    drawControls();
    drawAll();
  }

  return {
    about: [], sections: [root], details: [], ready: show(), redraw: () => {},
    dispose: () => { gone = true; playing = false; drop(); },
  };
}
