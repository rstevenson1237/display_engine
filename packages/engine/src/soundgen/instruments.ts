/**
 * The instruments of a tune (docs/handoff/image_tools-soundgen-S1-S3.md B.2). Each adds one note to a loop from its own sample, and carries what
 * passes the end round to the start.
 */
import { bodyLength, blow, makeBody } from './body.ts';
import { addWrapped, both, Filter, saw, square, type Random } from './dsp.ts';
import { MATERIALS } from './materials.ts';
import { exp, semitones, sin, sqrt, TAU } from './maths.ts';
import type { InstrumentName } from './types.ts';

export interface Note {
  /** Seconds from the start of the tune, exact. */
  at: number;
  /** Seconds until the layer's next note, or the end of the bar. */
  length: number;
  /** Hz. */
  hz: number;
  /** 1 for a loud note, less for a plain one. */
  loud: number;
}
/** What an instrument plays into. `seconds`: the tune's length; `ring`: the style's. */
export interface Stage { out: Float64Array; rate: number; seconds: number; ring: number; r: Random }

export const noteHz = (midi: number): number => 440 * semitones(midi - 69);

/** A rise, a steady part and a fall that starts at the note's end and overlaps the next one. */
function envelope(t: number, rise: number, end: number, fall: number): number {
  const up = t < rise ? t / rise : 1;
  if (t <= end) return up;
  const x = 1 - (t - end) / fall;
  return x > 0 ? up * x * x : 0;
}
/** Render a note alone, then add it round the loop. */
function play(s: Stage, note: Note, seconds: number, fill: (b: Float64Array) => void, gain: number): void {
  const b = new Float64Array(Math.max(1, Math.round(seconds * s.rate)));
  fill(b);
  addWrapped(s.out, b, Math.round(note.at * s.rate), gain * note.loud);
}

/** Saws side by side, a little apart in pitch, through a low-pass that may move. */
function saws(b: Float64Array, s: Stage, hz: number, apart: readonly number[], cutoff: (t: number) => number, loud: (t: number) => number): void {
  const steps = apart.map(a => (hz * a) / s.rate), phase = apart.map((_, i) => (i * 0.37) % 1), f = new Filter(s.rate, cutoff(0));
  for (let i = 0; i < b.length; i++) {
    const t = i / s.rate;
    if (i % 32 === 0) f.tune(cutoff(t));
    let v = 0;
    for (let k = 0; k < steps.length; k++) { v += saw(phase[k]!, steps[k]!); phase[k]! += steps[k]!; if (phase[k]! >= 1) phase[k]! -= 1; }
    f.step(v);
    b[i] = f.low * loud(t);
  }
}

function pad(s: Stage, n: Note): void {
  const rise = Math.min(0.5, n.length * 0.3), fall = 0.7, cutoff = Math.min(3000, 300 + n.hz * 1.5);
  play(s, n, n.length + fall, b => saws(b, s, n.hz, [0.996, 1, 1.004], () => cutoff, t => envelope(t, rise, n.length, fall)), 0.12);
}

function drone(s: Stage, n: Note): void {
  const rise = Math.min(1.2, n.length * 0.4), fall = 1.5;
  // the filter moves in time with the whole tune, so it meets itself at the seam
  const turns = Math.max(1, Math.round(s.seconds * 0.12)), start = s.r();
  const cutoff = (t: number) => (220 + n.hz) * (1.6 + 1.1 * sin(TAU * (((n.at + t) / s.seconds) * turns + start)));
  play(s, n, n.length + fall, b => saws(b, s, n.hz, [0.997, 1, 1.0025, 0.5], cutoff, t => envelope(t, rise, n.length, fall)), 0.1);
}

function bass(s: Stage, n: Note): void {
  const fall = 0.08;
  play(s, n, n.length + fall, b => saws(b, s, n.hz, [1], t => n.hz * (2 + 6 * exp(-t * 7)) + 60, t => envelope(t, 0.006, n.length, fall) * (0.45 + 0.55 * exp(-t * 2.5))), 0.5);
}

function lead(s: Stage, n: Note): void {
  const fall = 0.12, d = n.hz / s.rate, f = new Filter(s.rate, 1000);
  play(s, n, n.length + fall, b => {
    let p = 0;
    for (let i = 0; i < b.length; i++) {
      const t = i / s.rate;
      if (i % 32 === 0) f.tune(n.hz * (3 + 3 * exp(-t * 5)) + 200);
      f.step(0.6 * saw(p, d) - 0.4 * square(p, d));
      b[i] = f.low * envelope(t, 0.015, n.length, fall) * (0.7 + 0.3 * exp(-t * 4));
      p += d; if (p >= 1) p -= 1;
    }
  }, 0.28);
}

/**
 * A plucked string: a burst of noise goes round a delay line that softens it a little each time (Karplus-Strong). The line
 * is a whole number of samples; an all-pass filter adds the rest of the period, so high notes are in tune.
 */
function pluck(s: Stage, n: Note): void {
  const { rate, r } = s, period = rate / n.hz, whole = Math.max(2, Math.floor(period - 0.6)), rest = period - 0.5 - whole, c = (1 - rest) / (1 + rest);
  const ring = 2.4 * s.ring, line = new Float64Array(whole), keep = exp((-6.907755278982137 * period) / (rate * ring));
  for (let i = 0; i < whole; i++) line[i] = both(r);
  for (let k = 0; k < 2; k++) for (let i = 1; i < whole; i++) line[i] = (line[i]! + line[i - 1]!) / 2;
  // no constant part, and the same energy for every note
  let mean = 0, energy = 0;
  for (const v of line) mean += v / whole;
  for (let i = 0; i < whole; i++) { line[i]! -= mean; energy += line[i]! * line[i]!; }
  const scale = energy > 0 ? 1 / sqrt(energy / whole) : 0, rise = 0.001 * rate;
  play(s, n, ring, b => {
    let j = 0, last = 0, x1 = 0, y1 = 0;
    for (let i = 0; i < b.length; i++) {
      const v = line[j], soft = ((v! + last) / 2) * keep, y = c * (soft - y1) + x1;
      last = v!; x1 = soft; y1 = y; line[j] = y;
      if (++j === whole) j = 0;
      b[i] = v! * scale * (i < rise ? i / rise : 1) * Math.min(1, (b.length - i) / (0.02 * rate));
    }
  }, 0.36);
}

function bell(s: Stage, n: Note): void {
  const m = MATERIALS.metal, ring = 1.8 * s.ring;
  play(s, n, bodyLength(m, ring), b => blow(b, 0, m, makeBody(m, n.hz, ring, 0, 0, s.r), 1, 0.4, 0.15, 1, s.rate, s.r), 0.13);
}

function drum(s: Stage, n: Note): void {
  play(s, n, 0.45, b => {
    let p = 0;
    for (let i = 0; i < b.length; i++) {
      const u = 1 - i / b.length, u2 = u * u, u4 = u2 * u2, u12 = u4 * u4 * u4;
      p += (52 + 70 * u12) / s.rate;
      b[i] = sin(TAU * p) * u2 + both(s.r) * 0.12 * u12 * u12 * u12 * Math.min(1, i / (0.0005 * s.rate));
    }
  }, 0.6);
}

function shaker(s: Stage, n: Note): void {
  const f = new Filter(s.rate, 6000, 1.2);
  play(s, n, 0.11, b => {
    for (let i = 0; i < b.length; i++) { const u = i / b.length, e = u < 0.15 ? u / 0.15 : (1 - u) / 0.85; b[i] = f.step(both(s.r)) * e * e; }
  }, 2);
}

export const INSTRUMENTS: Readonly<Record<InstrumentName, (s: Stage, n: Note) => void>> = { pad, pluck, bass, bell, lead, drone, drum, shaker };
/** These play a noise, not a note, so a layer of them ignores `notes`. */
export const UNPITCHED: ReadonlySet<InstrumentName> = new Set<InstrumentName>(['drum', 'shaker']);
