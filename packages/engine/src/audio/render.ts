// Rendering a sound from its record (docs/design/E18-sound-playback.md section 3, docs/design/E19-generated-sound.md): the one call that a worker, the page
// and the tests share. Samples depend only on the request, and so does its key.

import {
  checkSound, checkTune, renderSound as makeSound, renderTune, soundKey as librarySoundKey, tuneKey, type Check, type SoundSpec,
  type StyleSpec, type TuneSpec,
} from '../soundgen/index.ts';
import { canonicalJson, fnv64, type DataOf } from '../core/index.ts';
import { soundSpec, tuneSpec, type SoundRecord, type TuneRecord } from './generated.ts';
import { type EchoKind } from './kinds.ts';
import { randomStream, renderCue, seedOf, SYNTH_VERSION, type CueSamples } from './synth.ts';

export type EchoRecord = DataOf<typeof EchoKind.schema>;
/** What an echo renders from: its other fields only say how it is mixed. */
export type EchoSamples = Pick<EchoRecord, 'seconds' | 'delay' | 'cutoff'>;

/**
 * A sound to render: a cue or a variant of a generated sound to one channel, an echo's impulse response to two, a tune to one
 * for each layer. Plain data, so a worker can take it.
 */
export type SoundRequest =
  | { type: 'cue'; id: string; rate: number; data: CueSamples }
  | { type: 'echo'; id: string; rate: number; data: EchoSamples }
  | { type: 'sound'; id: string; rate: number; data: SoundSpec; style: StyleSpec; variant: number }
  | { type: 'tune'; id: string; rate: number; data: TuneSpec; style: StyleSpec };

/** The request for a cue: only the fields its samples depend on. */
export function cueRequest(id: string, cue: CueSamples, rate: number): SoundRequest {
  return { type: 'cue', id, rate, data: { synth: cue.synth, volume: cue.volume } };
}

/** The request for an echo. A convolver takes only its context's own sample rate, so `rate` must be that. */
export function echoRequest(id: string, echo: EchoSamples, rate: number): SoundRequest {
  return { type: 'echo', id, rate, data: { seconds: echo.seconds, delay: echo.delay, cutoff: echo.cutoff } };
}

/** The requests for every variant of a `sound` record, in order. */
export function soundRequests(id: string, sound: SoundRecord, style: StyleSpec, rate: number): SoundRequest[] {
  const data = soundSpec(sound);
  return Array.from({ length: Math.max(1, data.variants ?? 1) }, (_, variant) => ({ type: 'sound', id, rate, data, style, variant }));
}

/** The request for a `tune` record. */
export function tuneRequest(id: string, tune: TuneRecord, style: StyleSpec, rate: number): SoundRequest {
  return { type: 'tune', id, rate, data: tuneSpec(tune), style };
}

/**
 * The key of a request: the same samples always have the same key, and an edited record has another. Generated sounds and
 * tunes have the library's own key, after their type. Throws when the library refuses the request.
 */
export function soundKey(r: SoundRequest): string {
  if (r.type === 'sound') return `sound-${librarySoundKey(r.data, r.style, { seed: seedOf(r.id), variant: r.variant, rate: r.rate })}`;
  if (r.type === 'tune') return `tune-${tuneKey(r.data, r.style, { seed: seedOf(r.id), rate: r.rate })}`;
  return `${r.type}-${fnv64(canonicalJson([SYNTH_VERSION, r.type, r.id, r.rate, r.data]))}`;
}

/** How many channels a request renders. */
export const channelsOf = (r: SoundRequest): number => (r.type === 'echo' ? 2 : r.type === 'tune' ? r.data.layers.length : 1);

/** Natural log of 1000: a fade by 60 dB. */
const FADE_60DB = 6.907755;

/**
 * An echo's impulse response: noise that fades by 60 dB over `seconds`, after `delay`, through a low-pass. The two sides
 * have noise of their own, which is what makes the echo surround the listener. Left samples first, then right.
 */
export function renderEcho(id: string, echo: EchoSamples, rate: number): Float32Array<ArrayBuffer> {
  const start = Math.round(Math.max(0, echo.delay) * rate);
  const count = Math.max(1, Math.round(Math.max(0.01, echo.seconds) * rate));
  const side = start + count;
  const out = new Float32Array(side * 2);
  const alpha = echo.cutoff > 0 ? 1 - Math.exp((-2 * Math.PI * echo.cutoff) / rate) : 1;
  for (let channel = 0; channel < 2; channel++) {
    const random = randomStream(seedOf(`${id}#${channel}`));
    let filtered = 0;
    for (let i = 0; i < count; i++) {
      filtered += alpha * (random() * 2 - 1 - filtered);
      out[channel * side + start + i] = filtered * Math.exp((-FADE_60DB * i) / count);
    }
  }
  return out;
}

/** Renders a request's samples, one channel after the other. */
export function renderSound(r: SoundRequest): Float32Array<ArrayBuffer> {
  switch (r.type) {
    case 'cue': return renderCue(r.id, r.data, r.rate);
    case 'echo': return renderEcho(r.id, r.data, r.rate);
    case 'sound': return makeSound(r.data, r.style, { seed: seedOf(r.id), variant: r.variant, rate: r.rate }).samples;
    case 'tune': {
      const { layers } = renderTune(r.data, r.style, { seed: seedOf(r.id), rate: r.rate });
      const length = layers[0]!.samples.length;
      const out = new Float32Array(length * layers.length);
      layers.forEach((l, i) => out.set(l.samples, i * length));
      return out;
    }
  }
}

/** The library's checks of a generated sound, over all its variants, or of a tune. Cues and echoes have none. */
export function checkRequest(r: SoundRequest): Check[] {
  if (r.type === 'sound') return checkSound(r.data, r.style, { seed: seedOf(r.id), rate: r.rate });
  if (r.type === 'tune') return checkTune(r.data, r.style, { seed: seedOf(r.id), rate: r.rate });
  return [];
}
