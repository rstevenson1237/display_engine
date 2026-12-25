/** Tunes (docs/handoff/image_tools-soundgen-S1-S3.md B): layers of notes that share one length, one echo and one gain, so a game can fade each in and out. */
import { fnv1a32 } from '../primitives/key.ts';
import { rng } from '../primitives/rng.ts';
import { loudest, PEAK, removeOffset, tilt, toSamples, type Random } from './dsp.ts';
import { fillOptions, fillStyle, fillTune, type Filled, type FilledTune } from './fields.ts';
import { INSTRUMENTS, noteHz, UNPITCHED, type Note } from './instruments.ts';
import { keyOf } from './key.ts';
import { fromDb } from './maths.ts';
import { tiltGains } from './sound.ts';
import { chordNotes, chordsOf, degreeNote, degreesOf, SCALES, tonicOf } from './theory.ts';
import type { LayerSpec, RenderOptions, StyleSpec, TuneOptions, TuneResult, TuneSpec } from './types.ts';

/** The part of a tune its loudness is measured over. */
export const TUNE_WINDOW = 0.4;
/** A plain note against a loud one. */
const PLAIN = 0.7;

export interface PlayedNote extends Note { midi: number }

/** The notes of one layer. They depend on the layer, the tune's time and chords, and the style's key and scale: never on another layer. */
export function layerNotes(l: Filled<LayerSpec>, t: FilledTune, style: Filled<StyleSpec>, r: Random): PlayedNote[] {
  const chords = chordsOf(t.chords)!, tonic = tonicOf(style.key)!, steps = l.pattern.length, beat = 60 / t.tempo, out: PlayedNote[] = [];
  const degrees = ['root', 'chord', 'scale'].includes(l.notes) ? undefined : degreesOf(l.notes)!;
  // what a `scale` layer picks from: an octave and a third up from the key's note
  const low = 12 * (l.octave + 1) + tonic, inScale = [0, 12].flatMap(o => SCALES[style.scale].map(x => low + o + x)).filter(m => m <= low + 16);
  let count = 0, last: number | undefined;
  for (let bar = 0; bar < t.bars; bar++) {
    const chord = chordNotes(chords[bar % chords.length]!, tonic, style.scale, l.octave);
    for (let i = 0; i < steps; i++) {
      if (l.pattern[i] === '.') continue;
      let next = i + 1;
      while (next < steps && l.pattern[next] === '.') next++;
      const at = (bar + i / steps) * t.beats * beat, length = ((next - i) / steps) * t.beats * beat, loud = l.pattern[i] === 'X' ? 1 : PLAIN;
      let midis: number[];
      if (UNPITCHED.has(l.instrument)) midis = [60];
      else if (degrees) { const d = degrees[count++ % degrees.length]; midis = d ? [degreeNote(d, tonic, style.scale, l.octave)] : []; }
      else if (l.notes === 'root') midis = [chord[0]!];
      else if (l.notes === 'chord') midis = chord;
      else { last = pick(i === 0 ? [-24, -12, 0, 12, 24].flatMap(o => chord.map(m => m + o)).filter(m => m >= low - 2 && m <= low + 18) : inScale, last, low, r); midis = [last]; }
      for (const midi of midis) out.push({ at, length, midi, hz: noteHz(midi), loud });
    }
  }
  return out;
}

/** One of `from` within a fourth of the last note, and another note when there is one. */
function pick(from: number[], last: number | undefined, low: number, r: Random): number {
  const at = last ?? low + 5, near = from.filter(m => Math.abs(m - at) <= 5), moved = near.filter(m => m !== last), some = moved.length ? moved : near;
  return some[Math.floor(r() * some.length)]!;
}

interface Request { spec: FilledTune; style: Filled<StyleSpec>; options: Filled<RenderOptions> }
const read = (spec: TuneSpec, style?: StyleSpec, options?: TuneOptions): Request => ({ spec: fillTune(spec), style: fillStyle(style), options: fillOptions(options) });

/** Every layer with its gain, echo and brightness, before the one gain they share. */
export function renderLayers(spec: TuneSpec, style?: StyleSpec, options?: TuneOptions): Float64Array[] {
  return layersOf(read(spec, style, options));
}
function layersOf({ spec: t, style, options: { seed, rate } }: Request): Float64Array[] {
  const seconds = (t.bars * t.beats * 60) / t.tempo, n = Math.round(seconds * rate);
  return t.layers.map(l => {
    const r = rng(fnv1a32(`${seed}/tune/${l.id}`)), notes = layerNotes(l, t, style, r), out = new Float64Array(n);
    for (const note of notes) INSTRUMENTS[l.instrument]({ out, rate, seconds, ring: style.ring, r }, note);
    for (let i = 0; i < n; i++) out[i]! *= l.gain;
    echo(out, rate, style.echo);
    tilt(out, rate, true, ...tiltGains(style.brightness));
    removeOffset(out, rate, true);
    return out;
  });
}

/** The delays of the echo, in samples at 44.1 kHz. */
const ROOM = [3115, 3235, 2983, 2845, 2555, 2713];
/** Seconds of the loop's end the echo hears before the start: by then what it holds has fallen by 75 dB. */
const SETTLED = 4;
/**
 * A room: six delay lines that feed back through a low-pass. It first hears the end of the loop, then the whole loop, and
 * only the second is kept, so the end's echo is under the start.
 */
function echo(b: Float64Array, rate: number, mix: number): void {
  if (mix === 0) return;
  const n = b.length, warm = Math.round(SETTLED * rate), wet = new Float64Array(n), damp = 1 - fromDb(-6.935749724493142 * (44100 / rate));
  for (const at44 of ROOM) {
    const size = Math.max(1, Math.round((at44 * rate) / 44100)), line = new Float64Array(size);
    let j = 0, low = 0;
    for (let k = 0, i = (n - (warm % n)) % n; k < warm; k++) {
      low += damp * (line[j]! - low);
      line[j] = b[i]! * 0.2 + low * 0.86;
      if (++j === size) j = 0;
      if (++i === n) i = 0;
    }
    for (let i = 0; i < n; i++) {
      const v = line[j];
      low += damp * (v! - low);
      line[j] = b[i]! * 0.2 + low * 0.86;
      if (++j === size) j = 0;
      wet[i]! += v!;
    }
  }
  for (let i = 0; i < n; i++) b[i]! += wet[i]! * mix;
}

/** The highest value any mix of the layers can reach while each is faded between silent and full. */
export function highestMix(layers: readonly ArrayLike<number>[]): number {
  let top = 0;
  for (let i = 0; i < layers[0]!.length; i++) {
    let up = 0, down = 0;
    for (const l of layers) { const v = l[i]; if (v! > 0) up += v!; else down -= v!; }
    if (up > top) top = up;
    if (down > top) top = down;
  }
  return top;
}
export function mixOf(layers: readonly ArrayLike<number>[]): Float64Array {
  const out = new Float64Array(layers[0]!.length);
  for (const l of layers) for (let i = 0; i < out.length; i++) out[i]! += l[i]!;
  return out;
}

export function renderTune(spec: TuneSpec, style?: StyleSpec, options?: TuneOptions): TuneResult {
  const q = read(spec, style, options), { rate } = q.options, layers = layersOf(q), now = loudest(mixOf(layers), rate, TUNE_WINDOW, true);
  const gain = now > 0 ? Math.min(fromDb(q.spec.level) / now, PEAK / highestMix(layers)) : 0;
  return { key: keyOf('tune', q.spec, q.style, q.options), rate, layers: q.spec.layers.map((l, i) => ({ id: l.id, from: l.from, pan: l.pan, samples: toSamples(layers[i]!, gain) })) };
}

export function tuneKey(spec: TuneSpec, style?: StyleSpec, options?: TuneOptions): string {
  const q = read(spec, style, options);
  return keyOf('tune', q.spec, q.style, q.options);
}
