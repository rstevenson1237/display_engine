// One version of a sound or tune on the review page: its buttons, its waveform and its frequency picture
// (docs/design/E20-listening-page.md section 4). The page shows one for the sound as it is now, and one for the approved
// version when that is another.

import { type SoundSpec, type TuneSpec } from '../soundgen/index.ts';
import { recipeRequest, type ListenType, type Recipe } from '../audio/approvals.ts';
import { type SoundBank } from '../audio/bank.ts';
import { type SoundRequest } from '../audio/render.ts';
import { layersAt, startTune } from '../audio/tune.ts';
import { el } from './dom.ts';
import { frequencyAt, heightOf, mix, peaks, spectrum } from './sound-picture.ts';
import { type Player } from './player.ts';

/** The pictures' size in canvas pixels. The page stretches them to its width. */
const COLUMNS = 800;
const WAVE_HEIGHT = 90;
const ROWS = 160;

/** One hue from the page to full strength, for each colour scheme: weak frequencies fade into the page. */
const RAMP = {
  light: ['#ffffff', '#cce3fd', '#84b9f3', '#338ced', '#1b64be', '#0e3d7e'],
  dark: ['#191919', '#0e3d7e', '#1b64be', '#338ced', '#84b9f3', '#cce3fd'],
};

export interface VersionOptions {
  title: string;
  type: ListenType;
  id: string;
  recipe: Recipe;
  bank: SoundBank<AudioBuffer>;
  player: Player;
  /** The intensities a tune's layers may join at, with their levels. */
  intensities: ReadonlyMap<string, number>;
}

const channelsOf = (buffer: AudioBuffer): Float32Array[] =>
  Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i));

/** The requests for everything a version plays: every variant of a sound, or the one tune. */
export function versionRequests(type: ListenType, id: string, recipe: Recipe): SoundRequest[] {
  const variants = type === 'sound' ? Math.max(1, (recipe.spec as SoundSpec).variants ?? 1) : 1;
  return Array.from({ length: variants }, (_, variant) => recipeRequest(type, id, recipe, variant));
}

export class VersionView {
  readonly root: HTMLElement;
  readonly #o: VersionOptions;
  readonly #buffers: AudioBuffer[];
  /** The tune's layers that play. */
  readonly #on: boolean[];
  readonly #layers: { id: string; from: string; pan: number }[];
  readonly #loop: boolean;
  #variant = 0;
  #span: number;
  #setLayers: ((on: readonly boolean[]) => void) | undefined;
  #frame = 0;
  readonly #wave = el('canvas', { width: COLUMNS, height: WAVE_HEIGHT, ariaLabel: 'Waveform', role: 'img' });
  readonly #picture = el('canvas', { width: COLUMNS, height: ROWS, ariaLabel: 'Frequency picture', role: 'img' });
  readonly #now = el('div', { className: 'now', hidden: true });
  readonly #length = el('span');
  readonly #where = el('span');
  readonly #controls = el('div', { className: 'row' });

  /** The bank must have prepared `versionRequests` first. */
  constructor(options: VersionOptions) {
    this.#o = options;
    const { type, id, recipe, bank, title } = options;
    this.#buffers = versionRequests(type, id, recipe).map((r) => bank.get(r));
    this.#layers = type === 'tune' ? (recipe.spec as TuneSpec).layers.map((l) => ({ id: l.id, from: l.from ?? '', pan: l.pan ?? 0 })) : [];
    this.#on = this.#layers.map(() => true);
    this.#loop = type === 'tune' || ((recipe.spec as SoundSpec).loop ?? 0) > 0;
    this.#span = this.duration;

    const ticks = [100, 1000, 10_000].map((hz) => {
      const tick = el('span', { className: 'tick', textContent: hz < 1000 ? `${hz} Hz` : `${hz / 1000} kHz` });
      tick.style.bottom = `${heightOf(hz) * 100}%`;
      return tick;
    });
    const picture = el('div', { className: 'picture' }, this.#picture, ...ticks);
    const pictures = el('div', { className: 'picture' }, this.#wave, picture, this.#now);
    this.#picture.addEventListener('pointermove', (e) => {
      const box = this.#picture.getBoundingClientRect();
      const seconds = ((e.clientX - box.left) / box.width) * this.#span;
      this.#where.textContent = `${seconds.toFixed(3)} s, ${Math.round(frequencyAt(1 - (e.clientY - box.top) / box.height))} Hz`;
    });
    this.#picture.addEventListener('pointerleave', () => { this.#where.textContent = ''; });
    this.root = el('section', { ariaLabel: title }, el('h3', { textContent: title }), this.#controls, pictures,
      el('div', { className: 'under' }, el('span', { textContent: '0 s' }), this.#where, this.#length));
    this.#drawControls();
  }

  /** Seconds of the longest variant. */
  get duration(): number { return Math.max(...this.#buffers.map((b) => b.duration)); }

  /** Draws the pictures with `span` seconds across them, so that two versions can share a scale. */
  draw(span: number): void {
    this.#span = span;
    const buffer = this.#buffers[this.#variant]!;
    const samples = mix(channelsOf(buffer), this.#on.map(Number));
    const style = getComputedStyle(document.documentElement);

    const wave = this.#wave.getContext('2d')!;
    wave.clearRect(0, 0, COLUMNS, WAVE_HEIGHT);
    const reach = peaks(samples, buffer.sampleRate, COLUMNS, span);
    const middle = WAVE_HEIGHT / 2;
    wave.fillStyle = style.getPropertyValue('--mark');
    for (let c = 0; c < COLUMNS; c++) {
      const top = middle - reach[c * 2 + 1]! * middle;
      wave.fillRect(c, top, 1, Math.max(1, middle - reach[c * 2]! * middle - top));
    }

    const ramp = RAMP[matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light']
      .map((hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)));
    const picture = this.#picture.getContext('2d')!;
    const image = picture.createImageData(COLUMNS, ROWS);
    const strength = spectrum(samples, buffer.sampleRate, COLUMNS, ROWS, span);
    for (let c = 0; c < COLUMNS; c++) {
      for (let r = 0; r < ROWS; r++) {
        const at = strength[c * ROWS + r]! * (ramp.length - 1);
        const step = Math.min(ramp.length - 2, Math.floor(at));
        const pixel = ((ROWS - 1 - r) * COLUMNS + c) * 4;
        for (let i = 0; i < 3; i++) image.data[pixel + i] = ramp[step]![i]! + (ramp[step + 1]![i]! - ramp[step]![i]!) * (at - step);
        image.data[pixel + 3] = 255;
      }
    }
    picture.putImageData(image, 0, 0);
    this.#length.textContent = `${span.toFixed(2)} s`;
  }

  #drawControls(playing: 'one' | 'all' | null = null): void {
    const stop = el('button', { textContent: 'Stop', disabled: playing === null, onclick: () => this.#o.player.stop() });
    if (this.#o.type === 'tune') {
      const ticks = this.#layers.map((layer, i) => el('label', {},
        el('input', { type: 'checkbox', checked: this.#on[i]!, onchange: () => this.#choose(this.#on.map((on, n) => (n === i ? !on : on))) }),
        layer.from === '' ? layer.id : `${layer.id} (from ${layer.from})`));
      const levels = [...this.#o.intensities].filter(([id]) => this.#layers.some((l) => l.from === id)).sort((a, b) => a[1] - b[1]);
      const intensities = levels.map(([id]) => el('button', {
        textContent: `As in ${id}`, onclick: () => this.#choose(layersAt(this.#layers, id, (i) => this.#o.intensities.get(i) ?? 0)),
      }));
      this.#controls.replaceChildren(el('button', { className: 'main', textContent: 'Play', onclick: () => this.#playTune() }), stop,
        ...intensities, ...ticks);
      return;
    }
    const many = this.#buffers.length > 1;
    const variants = this.#buffers.map((_, i) => {
      const button = el('button', {
        textContent: many ? `Variant ${i + 1}` : 'Play', className: many ? '' : 'main', onclick: () => this.#playSound(i, false),
      });
      if (many) button.ariaPressed = String(i === this.#variant);
      return button;
    });
    this.#controls.replaceChildren(
      ...(many ? [el('button', { className: 'main', textContent: 'Play all', onclick: () => this.#playSound(0, true) })] : []), ...variants, stop);
  }

  #choose(on: readonly boolean[]): void {
    on.forEach((v, i) => { this.#on[i] = v; });
    this.#setLayers?.(on);
    this.draw(this.#span);
    this.#drawControls(this.#setLayers === undefined ? null : 'one');
  }

  /** Plays a variant, and with `all` the ones after it. A loop goes round until it is stopped, unless others wait. */
  #playSound(variant: number, all: boolean): void {
    const { player } = this.#o;
    const next = all && variant + 1 < this.#buffers.length;
    let finished = false;
    player.play((ctx, out, ended) => {
      const source = ctx.createBufferSource();
      source.buffer = this.#buffers[variant]!;
      source.loop = this.#loop && !all;
      source.connect(out);
      const started = ctx.currentTime;
      source.onended = () => { finished = true; ended(); };
      source.start(started);
      const { duration } = source.buffer;
      return {
        at: () => { const t = Math.max(0, ctx.currentTime - started); return source.loop ? t % duration : Math.min(t, duration); },
        stop: () => { source.onended = null; source.stop(); source.disconnect(); },
      };
    }, () => { this.#stopped(); if (finished && next) this.#playSound(variant + 1, true); });
    if (variant !== this.#variant) {
      this.#variant = variant;
      this.draw(this.#span);
    }
    this.#started(all ? 'all' : 'one');
  }

  #playTune(): void {
    this.#o.player.play((ctx, out) => {
      const tune = startTune(ctx, this.#buffers[0]!, this.#layers, this.#on, true, out);
      tune.gain.gain.value = 1;
      this.#setLayers = (on) => tune.set(on, 0.1);
      return { at: () => tune.at(), stop: () => { tune.source.stop(); tune.disconnect(); } };
    }, () => { this.#setLayers = undefined; this.#stopped(); });
    this.#started('one');
  }

  #started(how: 'one' | 'all'): void {
    this.#drawControls(how);
    this.#now.hidden = false;
    const follow = (): void => {
      const at = this.#o.player.playing?.at() ?? 0;
      this.#now.style.left = `${Math.min(100, (at / this.#span) * 100)}%`;
      this.#frame = requestAnimationFrame(follow);
    };
    cancelAnimationFrame(this.#frame);
    follow();
  }

  #stopped(): void {
    cancelAnimationFrame(this.#frame);
    this.#now.hidden = true;
    this.#drawControls();
  }
}
