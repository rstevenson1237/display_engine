/** The five sound blocks (docs/handoff/image_tools-soundgen-S1-S3.md A.4). Each renders alone into a buffer of its own from its own random stream, so changing one leaves the others as they were. */
import { blow, bodyLength, burst, makeBody, pulse, ringMode } from './body.ts';
import { both, Filter, saw, square, topOf, type Random } from './dsp.ts';
import type { Filled } from './fields.ts';
import { MATERIALS } from './materials.ts';
import { exp, ln, PI, sin, sqrt, TAU } from './maths.ts';
import type { Block, FlowBlock, ScatterBlock, ScrapeBlock, StrikeBlock, StyleSpec, ToneBlock } from './types.ts';

type Style = Filled<StyleSpec>;
/** What a block needs beside its own fields. `loop`: seconds, 0 for a sound that ends. */
export interface Setting { style: Style; rate: number; variant: number; variants: number; loop: number }

/** Contact noise at a roughness: 1 at the default 0.3. */
const noiseOf = (s: Style) => 0.4 + 2 * s.roughness;
/** How far each mode's tuning may be off. */
const looseOf = (s: Style, vary: number) => 0.1 * s.roughness + 0.1 * vary;
/**
 * The pitch of a variant against the pitch as written: evenly spaced up to `range` times `vary` either way, so no two are close.
 * The first keeps the pitch as written; the rest go outward, above and below in turn.
 */
function pitchOf(s: Setting, vary: number, range: number): number {
  const step = Math.floor((s.variant + 1) / 2) * (s.variant % 2 ? 1 : -1), steps = Math.max(1, Math.floor(s.variants / 2));
  return 1 + (step / steps) * vary * range;
}

/** True when a block lasts as long as its loop, so it goes round without a start or an end. */
const fills = (seconds: number, loop: number) => loop > 0 && seconds >= loop;

/** Seconds a block lasts after its delay. The same for every variant. */
export function blockLength(b: Filled<Block>, s: Setting): number {
  switch (b.kind) {
    case 'strike': return bodyLength(MATERIALS[b.material], b.damp * s.style.ring);
    case 'scatter': return (fills(b.over, s.loop) ? s.loop : b.over) + bodyLength(MATERIALS[b.material], s.style.ring);
    case 'scrape': return b.length + bodyLength(MATERIALS[b.material], s.style.ring);
    case 'flow': return fills(b.length, s.loop) ? s.loop : b.length;
    case 'tone': return b.repeat * (b.attack + b.hold + b.decay) + (b.repeat - 1) * b.gap;
  }
}

/** A block's samples, `n` of them, before its gain. */
export function renderBlock(b: Filled<Block>, n: number, s: Setting, r: Random): Float64Array {
  const out = new Float64Array(n);
  switch (b.kind) {
    case 'strike': strike(out, b, s, r); break;
    case 'scatter': scatter(out, b, s, r); break;
    case 'scrape': scrape(out, b, s, r); break;
    case 'flow': flow(out, b, s, r); break;
    case 'tone': tone(out, b, s, r); break;
  }
  return out;
}

function strike(out: Float64Array, b: Filled<StrikeBlock>, s: Setting, r: Random): void {
  const m = MATERIALS[b.material], hz = (b.pitch || m.pitch / b.size) * pitchOf(s, b.vary, 0.2);
  const body = makeBody(m, hz, b.damp * s.style.ring, looseOf(s.style, b.vary), b.vary, r);
  // loudness is the force; the body is told the loudness against its own full blow, so a soft one rings out as fully
  blow(out, 0, m, body, 1, b.force, noiseOf(s.style), b.size, s.rate, r);
  for (let i = 0; i < out.length; i++) out[i]! *= b.force;
}

function scatter(out: Float64Array, b: Filled<ScatterBlock>, s: Setting, r: Random): void {
  const m = MATERIALS[b.material], round = fills(b.over, s.loop), over = round ? s.loop : b.over;
  const shift = pitchOf(s, b.vary, 0.2), loose = looseOf(s.style, b.vary), rough = noiseOf(s.style);
  for (let i = 0; i < b.count; i++) {
    const t = r(), u = r(), size = b.size * exp(both(r) * b.spread * 1.3862943611198906);
    // small and soft pieces are the most common; the fall takes the later ones down
    const at = round ? t : t * t, amp = (0.2 + 0.8 * u * u) * (round ? 1 : 1 - b.fall * at);
    blow(out, at * over, m, makeBody(m, (m.pitch / size) * shift, s.style.ring, loose, b.vary, r), amp, b.force * (0.5 + 0.5 * u), rough, size, s.rate, r);
  }
  for (let i = 0; i < out.length; i++) out[i]! *= b.force;
}

function scrape(out: Float64Array, b: Filled<ScrapeBlock>, s: Setting, r: Random): void {
  const m = MATERIALS[b.material], hz = (m.pitch / b.size) * pitchOf(s, b.vary, 0.2);
  const body = makeBody(m, hz, s.style.ring, looseOf(s.style, b.vary), b.vary, r), pace = 1 + both(r) * b.vary * 0.4;
  const drive = new Float64Array(Math.min(out.length, Math.round(b.length * s.rate) + 1)), rough = noiseOf(s.style) * body.noise;
  // every blow lands on the same body, so one set of modes takes them all
  for (let t = 0; t < b.length;) {
    const arc = sin((PI * t) / b.length), amp = (0.3 + 0.7 * arc) * (0.75 + 0.5 * r()), at = Math.round(t * s.rate), p = pulse(m, body, b.force, s.rate, r);
    for (let i = 0; i < p.length && at + i < drive.length; i++) drive[at + i]! += p[i]! * amp;
    burst(out, at, m, 0.15 * m.noise * rough * amp, Math.min(m.burst, 0.006), s.rate, r);
    t += (1 + both(r) * 0.2) / Math.max(1, (b.rate + (b.peak - b.rate) * arc) * pace);
  }
  for (const x of body.modes) ringMode(out, 0, drive, x.hz, x.gain, x.ring, s.rate, out.length);
  for (let i = 0; i < out.length; i++) out[i]! *= b.force;
}

/** Samples between the moments a moving filter is retuned. */
const STEP = 32;

function flow(out: Float64Array, b: Filled<FlowBlock>, s: Setting, r: Random): void {
  const n = out.length, round = fills(b.length, s.loop), { rate } = s;
  const p1 = r(), p2 = r(), p3 = r(), p4 = r(), shift = pitchOf(s, b.vary, 0.4);
  // round a loop, the movement makes a whole number of turns
  const turns = (hz: number) => (round && hz > 0 ? Math.max(1, Math.round(hz * s.loop)) / s.loop : hz);
  const f1 = turns(b['sway-rate']), f2 = turns(b['sway-rate'] * 1.7), moves = b['sway-rate'] > 0 ? b.sway : 0;
  const mid = sqrt(b.low * b.high) * shift, half = ln(b.high / b.low) / 2, q = Math.max(0.5, Math.min(8, (1.5 * sqrt(b.low * b.high)) / Math.max(1, b.high - b.low)));
  const one = new Filter(rate, mid, q), two = new Filter(rate, mid, q);
  const noise = new Float64Array(n);
  for (let i = 0; i < n; i++) noise[i] = both(r);
  const loud = (t: number) => 1 - moves * 0.45 * (1 + 0.6 * sin(TAU * (f1 * t + p3)) + 0.4 * sin(TAU * (f2 * t + p4)));
  const squeeze = Math.min(1, b.length / Math.max(b.length, b.attack + b.decay)), rise = b.attack * squeeze * rate, fall = b.decay * squeeze * rate, end = b.length * rate;
  // a flow that goes round runs over its own noise twice and keeps the second time, so its filters meet at the seam
  for (let pass = round ? 0 : 1; pass < 2; pass++) {
    for (let i = 0; i < n; i += STEP) {
      const t = i / rate, m = Math.min(STEP, n - i), a = loud(t), z = loud(t + m / rate);
      const hz = mid * exp(half * moves * (0.6 * sin(TAU * (f1 * t + p1)) + 0.4 * sin(TAU * (f2 * t + p2))));
      one.tune(hz, q); two.tune(hz, q);
      for (let j = 0; j < m; j++) {
        const y = two.step(one.step(noise[i + j]!));
        if (pass === 0) continue;
        let g = a + ((z - a) * j) / m;
        if (!round) {
          const k = i + j, x = (end - k) / fall;
          if (k < rise) g *= k / rise;
          if (k >= end) g = 0; else if (x < 1) g *= x * x;
        }
        out[i + j] = y * g;
      }
    }
  }
}

function tone(out: Float64Array, b: Filled<ToneBlock>, s: Setting, r: Random): void {
  const { rate } = s, one = b.attack + b.hold + b.decay, shift = pitchOf(s, b.vary, 0.15), top = topOf(rate);
  const loud = 1 - r() * b.vary * 0.2 * (s.variant ? 1 : 0);
  // the engine's own filter: one pole on the raw wave, before the envelope. At 1 it passes the wave as it is
  const alpha = b.cutoff > 0 ? 1 - exp((-TAU * b.cutoff) / rate) : 1;
  // every repeat starts afresh, its filter too, and writes nothing in the gap; only the random stream runs on, so no two repeats have the same noise
  for (let k = 0; k < b.repeat; k++) {
    const from = Math.round(k * (one + b.gap) * rate), n = Math.round(one * rate);
    let p = 0, filtered = 0;
    for (let i = 0; i < n && from + i < out.length; i++) {
      const t = i / rate, x = b.decay > 0 ? Math.max(0, (t - b.attack - b.hold) / b.decay) : 0;
      const e = t < b.attack ? t / b.attack : (1 - x) * (1 - x);
      const hz = (b.pitch + (b.slide * t) / one) * shift * (b.vibrato ? 1 + b.vibrato * sin(TAU * b['vibrato-rate'] * t) : 1), d = Math.max(0, Math.min(hz, top)) / rate;
      const v = b.wave === 'noise' ? both(r) : b.wave === 'sine' ? sin(TAU * p) : b.wave === 'triangle' ? (p < 0.25 ? 4 * p : p < 0.75 ? 2 - 4 * p : 4 * p - 4)
        : d === 0 ? 0 : b.wave === 'saw' ? saw(p, d) : square(p, d);
      filtered = alpha === 1 ? v : filtered + alpha * (v - filtered);
      out[from + i]! += filtered * e * loud;
      p += d; if (p >= 1) p -= 1;
    }
  }
}
