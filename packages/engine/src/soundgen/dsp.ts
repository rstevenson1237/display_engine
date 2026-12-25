/** Signal pieces the sounds and the instruments share: filters, oscillators, loudness and the finishing steps. */
import { cos, exp, PI, sin, sqrt, TAU } from './maths.ts';

export type Random = () => number;
/** -1 to 1. */
export const both = (r: Random): number => r() * 2 - 1;
/** The highest frequency worth making: above it a tone would fold back as a false one. */
export const topOf = (rate: number): number => rate * 0.45;

/** The share of the way a one-pole low-pass at `hz` moves toward its input each sample. */
export const pole = (hz: number, rate: number): number => 1 - exp((-TAU * hz) / rate);

/**
 * A two-pole filter whose frequency may move while it runs (the trapezoidal state-variable form). `step` returns the
 * band-pass; `low` and `high` hold the other two outputs of the same step.
 */
export class Filter {
  private a1 = 0; private a2 = 0; private a3 = 0; private k = 1; private s1 = 0; private s2 = 0; private at = -1; private q = 0;
  low = 0; high = 0;
  private readonly rate: number;
  constructor(rate: number, hz: number, q = 0.7071067811865476) { this.rate = rate; this.tune(hz, q); }
  tune(hz: number, q = 0.7071067811865476): void {
    if (hz === this.at && q === this.q) return;
    this.at = hz; this.q = q;
    const w = (PI * Math.min(hz, topOf(this.rate))) / this.rate, g = sin(w) / cos(w);
    this.k = 1 / q; this.a1 = 1 / (1 + g * (g + this.k)); this.a2 = g * this.a1; this.a3 = g * this.a2;
  }
  step(x: number): number {
    const v3 = x - this.s2, v1 = this.a1 * this.s1 + this.a2 * v3, v2 = this.s2 + this.a2 * this.s1 + this.a3 * v3;
    this.s1 = 2 * v1 - this.s1; this.s2 = 2 * v2 - this.s2;
    this.low = v2; this.high = x - this.k * v1 - v2;
    return this.k * v1;
  }
}

/** The correction that rounds a saw's jump off, so it does not fold back as false tones. `p`: phase, `d`: phase a sample. */
function blep(p: number, d: number): number {
  if (p < d) { const t = p / d; return t + t - t * t - 1; }
  if (p > 1 - d) { const t = (p - 1) / d; return t * t + t + t + 1; }
  return 0;
}
export const saw = (p: number, d: number): number => 2 * p - 1 - blep(p, d);
export const square = (p: number, d: number): number => { const q = p + 0.5 >= 1 ? p - 0.5 : p + 0.5; return saw(q, d) - saw(p, d); };

/** Run `step` over a buffer in place. For a loop it first runs over the end, so its state at the start is what the end leaves. */
export function filterBuffer(b: Float64Array, rate: number, loop: boolean, step: (x: number) => number): void {
  const n = b.length;
  if (loop && n) {
    const warm = Math.round(0.5 * rate);
    for (let i = 0, j = (n - (warm % n)) % n; i < warm; i++) { step(b[j]!); if (++j === n) j = 0; }
  }
  for (let i = 0; i < n; i++) b[i] = step(b[i]!);
}

/** Turn the balance of high to low: `db` more above about 1 kHz than below it, half added above and half taken below. */
export function tilt(b: Float64Array, rate: number, loop: boolean, lowGain: number, highGain: number): void {
  if (lowGain === highGain) return;
  const k = pole(1000, rate);
  let y = 0;
  filterBuffer(b, rate, loop, x => { y += k * (x - y); return y * lowGain + (x - y) * highGain; });
}

/** Remove what lies below 20 Hz, a constant offset with it. */
export function removeOffset(b: Float64Array, rate: number, loop: boolean): void {
  const f = new Filter(rate, 20);
  filterBuffer(b, rate, loop, x => { f.step(x); return f.high; });
}

/** Loudness: the root mean square of the loudest `seconds`. A shorter sound counts as if silence followed; a loop is measured round its seam. */
export function loudest(b: ArrayLike<number>, rate: number, seconds: number, loop: boolean): number {
  const n = b.length, w = Math.max(1, Math.round(seconds * rate));
  if (!n) return 0;
  if (n <= w) { let e = 0; for (let i = 0; i < n; i++) e += b[i]! * b[i]!; return sqrt(e / (loop ? n : w)); }
  let e = 0, top = 0;
  for (let i = 0; i < w; i++) e += b[i]! * b[i]!;
  top = e;
  for (let i = w, end = loop ? n + w : n; i < end; i++) {
    const x = b[i < n ? i : i - n], y = b[i - w];
    e += x! * x! - y! * y!;
    if (e > top) top = e;
  }
  return sqrt(top / w);
}

export function peakOf(b: ArrayLike<number>): number {
  let p = 0;
  for (let i = 0; i < b.length; i++) { const v = Math.abs(b[i]!); if (v > p) p = v; }
  return p;
}

/** The highest peak a finished sound may have: -1 dB. */
export const PEAK = 0.89;

/** Add `src` into a loop, from sample `at`, carrying what passes the end round to the start. */
export function addWrapped(out: Float64Array, src: Float64Array, at: number, gain = 1): void {
  const n = out.length;
  for (let i = 0, j = at % n; i < src.length; i++) { out[j]! += src[i]! * gain; if (++j === n) j = 0; }
}

/** The samples to hand out, in a buffer of their own. */
export function toSamples(b: Float64Array, gain: number): Float32Array<ArrayBuffer> {
  const out = new Float32Array(b.length);
  for (let i = 0; i < b.length; i++) out[i] = b[i]! * gain;
  return out;
}
