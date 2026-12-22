// Sounds generated from parameters (docs/design/E9-audio.md decision 1). A cue renders to samples in plain
// TypeScript, with noise from a stream seeded by the cue's id, so the same cue gives the same samples everywhere.

import { type DataOf } from '../core/index.ts';
import { type CueKind } from './kinds.ts';

export type CueRecord = DataOf<typeof CueKind.schema>;
/** What a cue renders from: its other fields only say how it plays. */
export type CueSamples = Pick<CueRecord, 'synth' | 'volume'>;
export type SynthLayer = CueRecord['synth'][number];

/** Bump it when the same cue would render to other samples: it is part of every rendered sound's key. */
export const SYNTH_VERSION = 1;
/** Changes of a noise layer's value per period of its pitch. */
const NOISE_STEPS = 32;
/** Shortest envelope stage, in seconds, so a zero attack or decay does not click. */
const MIN_STAGE = 0.001;

/** FNV-1a of a string: the seed of a cue's noise. */
export function seedOf(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Mulberry32: a small seeded random stream, 0 to 1. */
export function randomStream(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let x = a;
    x = Math.imul(x ^ (x >>> 15), x | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

/** Seconds one play of a layer lasts, from its start to the end of its decay. */
export function layerLength(layer: SynthLayer): number {
  return Math.max(MIN_STAGE, layer.attack) + Math.max(0, layer.hold) + Math.max(MIN_STAGE, layer.decay);
}

/** Seconds a whole layer lasts, with its delay and repeats. */
export function layerSpan(layer: SynthLayer): number {
  const n = Math.max(1, layer.repeat);
  return Math.max(0, layer.delay) + n * layerLength(layer) + (n - 1) * Math.max(0, layer.gap);
}

/** Seconds a cue lasts: its longest layer. */
export function cueLength(cue: Pick<CueRecord, 'synth'>): number {
  return cue.synth.reduce((m, l) => Math.max(m, layerSpan(l)), 0);
}

/** The envelope of one play at `t` seconds from its start: up, hold, then down on a curve. */
function envelope(layer: SynthLayer, t: number): number {
  const a = Math.max(MIN_STAGE, layer.attack), h = Math.max(0, layer.hold), d = Math.max(MIN_STAGE, layer.decay);
  if (t < 0) return 0;
  if (t < a) return t / a;
  if (t < a + h) return 1;
  const x = (t - a - h) / d;
  return x >= 1 ? 0 : (1 - x) * (1 - x);
}

function renderLayer(layer: SynthLayer, out: Float32Array, rate: number, seed: number): void {
  const length = layerLength(layer);
  const plays = Math.max(1, layer.repeat);
  const random = randomStream(seed);
  const alpha = layer.cutoff > 0 ? 1 - Math.exp((-2 * Math.PI * layer.cutoff) / rate) : 1;
  for (let p = 0; p < plays; p++) {
    const start = Math.round((Math.max(0, layer.delay) + p * (length + Math.max(0, layer.gap))) * rate);
    const count = Math.round(length * rate);
    let phase = 0;
    let noise = random() * 2 - 1;
    let step = 0;
    let filtered = 0;
    for (let i = 0; i < count && start + i < out.length; i++) {
      const t = i / rate;
      let f = layer.pitch + layer.slide * (t / length);
      if (layer.vibrato !== 0) f *= 1 + layer.vibrato * Math.sin(2 * Math.PI * layer.vibratoRate * t);
      f = Math.max(1, f);
      let v: number;
      switch (layer.wave) {
        case 'sine': v = Math.sin(2 * Math.PI * phase); break;
        case 'square': v = phase < 0.5 ? 1 : -1; break;
        case 'triangle': v = 1 - 4 * Math.abs(phase - 0.5); break;
        case 'saw': v = 2 * phase - 1; break;
        case 'noise': {
          const s = Math.floor(phase * NOISE_STEPS);
          if (s !== step) { step = s; noise = random() * 2 - 1; }
          v = noise;
          break;
        }
      }
      filtered += alpha * (v - filtered);
      out[start + i]! += filtered * envelope(layer, t) * layer.volume;
      phase += f / rate;
      if (phase >= 1) phase -= Math.floor(phase);
    }
  }
}

/**
 * Renders a cue's layers to mono samples at `rate`, clamped to -1 to 1. `id` seeds the noise, so two cues with the
 * same layers differ and one cue is the same every time.
 */
export function renderCue(id: string, cue: CueSamples, rate: number): Float32Array<ArrayBuffer> {
  const out = new Float32Array(Math.max(1, Math.ceil(cueLength(cue) * rate)));
  cue.synth.forEach((layer, i) => renderLayer(layer, out, rate, seedOf(`${id}#${i}`)));
  const gain = cue.volume;
  for (let i = 0; i < out.length; i++) out[i] = Math.max(-1, Math.min(1, out[i]! * gain));
  return out;
}

/** Root mean square of samples: 0 for silence. */
export function rms(samples: ArrayLike<number>): number {
  let sum = 0;
  for (let i = 0; i < samples.length; i++) sum += samples[i]! * samples[i]!;
  return samples.length === 0 ? 0 : Math.sqrt(sum / samples.length);
}

/** A short stable hash of samples, for tests: FNV-1a over the samples rounded to 16 bits. */
export function samplesHash(samples: Float32Array): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < samples.length; i++) {
    const s = Math.round(samples[i]! * 32767) & 0xffff;
    h ^= s & 0xff; h = Math.imul(h, 0x01000193);
    h ^= s >>> 8; h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}
