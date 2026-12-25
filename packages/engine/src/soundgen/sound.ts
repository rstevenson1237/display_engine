/** Sound effects: the blocks of a spec summed and finished (docs/handoff/image_tools-soundgen-S1-S3.md A.4, A.5). */
import { fnv1a32 } from '../primitives/key.ts';
import { rng } from '../primitives/rng.ts';
import { blockLength, renderBlock, type Setting } from './blocks.ts';
import { addWrapped, loudest, PEAK, peakOf, removeOffset, tilt, toSamples } from './dsp.ts';
import { fillOptions, fillSound, fillStyle, MAX_SOUND, type Filled, type FilledSound } from './fields.ts';
import { keyOf } from './key.ts';
import { fromDb } from './maths.ts';
import type { RenderOptions, SoundResult, SoundSpec, StyleSpec } from './types.ts';

/** Seconds added after the last block, for the offset filter to settle. */
const SETTLE = 0.03;
/** Seconds a sound that ends fades over. */
const FADE = 0.002;
/** The part of a sound its loudness is measured over. */
export const SOUND_WINDOW = 0.05;

/** The gains below and above 1 kHz that a brightness stands for. */
export const tiltGains = (brightness: number): [number, number] => { const db = (brightness - 0.5) * 6; return [fromDb(-db), fromDb(db)]; };

interface Request { spec: FilledSound; style: Filled<StyleSpec>; options: Filled<RenderOptions>; lengths: number[]; samples: number }

/** Check a request, fill its defaults in and work out how long it is. */
function read(spec: SoundSpec, style?: StyleSpec, options?: RenderOptions): Request {
  const s = fillSound(spec), st = fillStyle(style), o = fillOptions(options, s.variants), set: Setting = { style: st, rate: o.rate, variant: o.variant, variants: s.variants, loop: s.loop };
  const lengths = s.blocks.map((b, i) => {
    const n = blockLength(b, set), end = b.delay + n;
    if (end > MAX_SOUND) throw new Error(`blocks[${i}]: the ${b.kind} would end after ${end.toFixed(1)} seconds, and a sound may last at most ${MAX_SOUND}`);
    return n;
  });
  const seconds = s.loop || Math.max(...s.blocks.map((b, i) => b.delay + lengths[i]!)) + SETTLE;
  return { spec: s, style: st, options: o, lengths, samples: Math.round(seconds * o.rate) };
}

/** Each block's samples before the finish, with its gain and without its delay. */
export function renderBlocks(spec: SoundSpec, style?: StyleSpec, options?: RenderOptions): Float64Array[] {
  return blocksOf(read(spec, style, options));
}
function blocksOf({ spec, style, options: { seed, variant, rate }, lengths, samples }: Request): Float64Array[] {
  const set: Setting = { style, rate, variant, variants: spec.variants, loop: spec.loop };
  return spec.blocks.map((b, i) => {
    // a block that fills the loop has exactly the loop's samples
    const n = b.kind === 'flow' && spec.loop > 0 && b.length >= spec.loop ? samples : Math.round(lengths[i]! * rate);
    const out = renderBlock(b, n, set, rng(fnv1a32(`${seed}/${variant}/${i}`)));
    for (let j = 0; j < n; j++) out[j]! *= b.gain;
    return out;
  });
}

export function renderSound(spec: SoundSpec, style?: StyleSpec, options?: RenderOptions): SoundResult {
  const q = read(spec, style, options), { rate } = q.options, loop = q.spec.loop > 0, out = new Float64Array(q.samples);
  blocksOf(q).forEach((b, i) => {
    const at = Math.round(q.spec.blocks[i]!.delay * rate);
    if (loop) addWrapped(out, b, at);
    else for (let j = 0, n = Math.min(b.length, out.length - at); j < n; j++) out[at + j]! += b[j]!;
  });
  tilt(out, rate, loop, ...tiltGains(q.style.brightness));
  removeOffset(out, rate, loop);
  const now = loudest(out, rate, SOUND_WINDOW, loop), peak = peakOf(out);
  const gain = now > 0 ? Math.min(fromDb(q.spec.level) / now, PEAK / peak) : 0;
  if (!loop) { const n = Math.round(FADE * rate); for (let i = 0; i < n && i < out.length; i++) out[out.length - 1 - i]! *= i / n; }
  return { key: keyOf('sound', q.spec, q.style, q.options), rate, samples: toSamples(out, gain), loop };
}

export function soundKey(spec: SoundSpec, style?: StyleSpec, options?: RenderOptions): string {
  const q = read(spec, style, options);
  return keyOf('sound', q.spec, q.style, q.options);
}
