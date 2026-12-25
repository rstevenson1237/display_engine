/** Struck bodies (docs/handoff/image_tools-soundgen-S1-S3.md A.4): a short contact pulse drives the modes of a material, and a burst of noise adds the contact itself. */
import { both, topOf, type Random } from './dsp.ts';
import type { Material } from './materials.ts';
import { cos, exp, ln, sin, TAU } from './maths.ts';

/** ln 1000: a mode falls by 60 dB in its ring time. */
const FALL = 6.907755278982137;
/** A mode stops where it is this quiet against a full blow (-66 dB). */
const FLOOR = 0.0005;

/** Seconds until a mode of loudness `g` that rings for `ring` is too quiet to matter. */
const ringOut = (g: number, ring: number): number => (g <= FLOOR ? 0 : (ring * ln(g / FLOOR)) / FALL);

/** Seconds a full blow on a material lasts. */
export function bodyLength(m: Material, ring: number): number {
  return Math.max(m.burst, ...m.modes.map(([, g, t]) => ringOut(g, t * ring)));
}

/** One body: its modes, moved from the material's by what varies. */
export interface Body { modes: { hz: number; gain: number; ring: number }[]; contact: number; noise: number }

/**
 * A body of base pitch `hz`. `loose` moves the pitch of every mode above the first (rough tuning), `vary` its loudness,
 * ring time and contact. The random stream is read the same number of times whatever the values are.
 */
export function makeBody(m: Material, hz: number, ring: number, loose: number, vary: number, r: Random): Body {
  const contact = 1 + both(r) * vary, noise = 1 + both(r) * vary;
  const modes = m.modes.map(([ratio, gain, t], i) => {
    const a = both(r), b = both(r), c = both(r);
    return { hz: hz * ratio * (i ? 1 + a * loose : 1), gain: gain * (1 + b * vary * (i ? 1.6 : 0.6)), ring: t * ring * (1 + c * vary * 0.3) };
  }).filter(x => x.gain > 0);
  return { modes, contact: Math.max(0.2, contact), noise: Math.max(0, noise) };
}

/** The contact pulse: a rough triangle, shorter for a harder body and a harder blow, scaled so its push is always the same. */
export function pulse(m: Material, body: Body, force: number, rate: number, r: Random): Float64Array {
  const n = Math.max(2, Math.round(((1.05 - m.hard) * 0.004 * rate * body.contact) / (0.5 + 0.5 * force)));
  const p = new Float64Array(n);
  for (let i = 0; i < n; i++) p[i] = (1 - Math.abs((2 * i) / n - 1)) * (4 / n) * (0.75 + 0.5 * r());
  return p;
}

/** Drive one mode with `drive` from sample `at`, and add what rings to `out`. */
export function ringMode(out: Float64Array, at: number, drive: Float64Array, hz: number, amp: number, ring: number, rate: number, n: number): void {
  if (hz > topOf(rate)) return;
  const w = (TAU * hz) / rate, d = exp(-FALL / (ring * rate)), c = 2 * d * cos(w), d2 = d * d, s = sin(w) * amp;
  const end = Math.min(out.length, at + n), push = Math.min(end, at + drive.length);
  let y1 = 0, y2 = 0, i = at;
  for (let k = 0; i < push; i++, k++) { const y = drive[k]! * s + c * y1 - d2 * y2; y2 = y1; y1 = y; out[i]! += y; }
  for (; i < end; i++) { const y = c * y1 - d2 * y2; y2 = y1; y1 = y; out[i]! += y; }
}

/** The contact noise: noise through a low-pass that a harder body leaves more open, falling over `seconds`. */
export function burst(out: Float64Array, at: number, m: Material, amp: number, seconds: number, rate: number, r: Random): void {
  const n = Math.max(1, Math.round(seconds * rate)), k = m.hard >= 1 ? 1 : 1 - exp((ln(1 - m.hard) * 44100) / rate);
  let y = 0;
  for (let i = 0; i < n; i++) {
    const u = 1 - i / n;
    y += k * (both(r) - y);
    if (at + i < out.length) out[at + i]! += y * amp * u * u;
  }
}

/** One blow. `amp` is its loudness (1 a full blow), `force` how hard it is, which shortens the contact; `rough` multiplies the noise. */
export function blow(out: Float64Array, seconds: number, m: Material, body: Body, amp: number, force: number, rough: number, size: number, rate: number, r: Random): void {
  const at = Math.round(seconds * rate), drive = pulse(m, body, force, rate, r);
  for (const x of body.modes) ringMode(out, at, drive, x.hz, x.gain * amp, x.ring, rate, Math.round(ringOut(x.gain * amp, x.ring) * rate) + drive.length);
  burst(out, at, m, 0.35 * m.noise * rough * body.noise * amp * Math.min(2, 0.5 + 0.5 * force), m.burst * Math.min(1, 0.4 + 0.6 * size), rate, r);
}
