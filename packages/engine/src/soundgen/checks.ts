/** The automatic checks (docs/handoff/image_tools-soundgen-S1-S3.md C.1). They find faults; whether a sound is good is judged by listening. */
import { loudest, PEAK, peakOf } from './dsp.ts';
import { fillSound, fillTune } from './fields.ts';
import { toDb } from './maths.ts';
import { similarities } from './similarity.ts';
import { renderSound, SOUND_WINDOW } from './sound.ts';
import { highestMix, mixOf, renderTune, TUNE_WINDOW } from './tune.ts';
import type { Check, RenderOptions, SoundSpec, StyleSpec, TuneOptions, TuneSpec } from './types.ts';

/** The limits. Starting values: change one only with a note of the sound that showed it was wrong. */
export const LIMITS = { silent: -50, clipped: 0.891, level: 1, offset: 0.005, ends: 0.001, variants: 0.97 } as const;

/** One rendered part: a variant of a sound, or a layer of a tune. */
export interface Part { name: string; samples: ArrayLike<number> }
export interface Rendered {
  parts: Part[]; rate: number; loop: boolean;
  /** The loudness asked for. */
  level: number;
  what: 'sound' | 'tune';
}

/** The part with the highest `of`, and its value. */
function worst(parts: readonly Part[], of: (p: Part) => number): { name: string; value: number } {
  let out = { name: parts[0]!.name, value: -Infinity };
  for (const p of parts) { const v = of(p); if (v > out.value) out = { name: p.name, value: v }; }
  return out;
}

/** The checks on samples already rendered. */
export function checkRendered({ parts, rate, loop, level, what }: Rendered): Check[] {
  const out: Check[] = [], add = (id: string, ok: boolean, detail: string) => out.push({ id, status: ok ? 'pass' : 'fail', detail });
  const skip = (id: string, detail: string) => out.push({ id, status: 'skip', detail });

  const quiet = worst(parts, p => -toDb(loudest(p.samples, rate, SOUND_WINDOW, loop)));
  add('silent', -quiet.value >= LIMITS.silent, `loudest 50 ms of ${quiet.name}: ${-quiet.value === -Infinity ? 'silence' : `${(-quiet.value).toFixed(1)} dB`} (at least ${LIMITS.silent})`);

  // the comparison is written so that a value that is not a number fails it
  const broken = parts.find(p => { for (let i = 0; i < p.samples.length; i++) if (!(Math.abs(p.samples[i]!) <= LIMITS.clipped)) return true; return false; });
  const high = what === 'tune' ? { name: 'all layers together', value: highestMix(parts.map(p => p.samples)) } : worst(parts, p => peakOf(p.samples));
  const clipped = !!broken || !(high.value <= LIMITS.clipped);
  add('clipped', !clipped, broken ? `${broken.name} has a sample over ${LIMITS.clipped} or not a number` : `highest ${high.value.toFixed(3)} in ${high.name} (at most ${LIMITS.clipped})`);

  const measured = what === 'tune' ? [{ name: 'all layers together', samples: mixOf(parts.map(p => p.samples)) }] : parts, seconds = what === 'tune' ? TUNE_WINDOW : SOUND_WINDOW;
  const levels = measured.map(p => {
    const now = toDb(loudest(p.samples, rate, seconds, loop)), off = Math.abs(now - level), top = what === 'tune' ? high.value : peakOf(p.samples);
    return { name: p.name, now, off, held: now < level && top >= PEAK - 0.005 };
  });
  const over = levels.filter(l => !(l.off <= LIMITS.level)), shown = (over.filter(l => !l.held)[0] ?? over[0] ?? levels[0]);
  const detail = `${shown!.name}: ${shown!.now === -Infinity ? 'silence' : `${shown!.now.toFixed(1)} dB`} (target ${level})`;
  if (over.length && over.every(l => l.held)) out.push({ id: 'level', status: 'flag', detail: `${detail}, held down by the peak limit` });
  else add('level', !over.length, detail);

  const mean = worst(parts, p => { let s = 0; for (let i = 0; i < p.samples.length; i++) s += p.samples[i]!; return Math.abs(s / Math.max(1, p.samples.length)); });
  add('offset', mean.value <= LIMITS.offset, `average ${mean.value.toFixed(5)} in ${mean.name} (at most ${LIMITS.offset})`);

  if (loop) {
    skip('ends', 'it loops');
    const jump = worst(parts, p => {
      const x = p.samples, n = x.length;
      let top = 0;
      for (let i = 1; i < n; i++) top = Math.max(top, Math.abs(x[i]! - x[i - 1]!));
      const seam = n ? Math.abs(x[0]! - x[n - 1]!) : 0;
      return top > 0 ? seam / top : seam > 0 ? Infinity : 0;
    });
    add('seam', jump.value <= 1, `the jump at the seam of ${jump.name} is ${jump.value.toFixed(2)} of the largest inside it (at most 1)`);
  } else {
    const tail = worst(parts, p => { const n = p.samples.length; let top = 0; for (let i = Math.max(0, n - Math.round(0.001 * rate)); i < n; i++) top = Math.max(top, Math.abs(p.samples[i]!)); return top; });
    add('ends', tail.value <= LIMITS.ends, `last millisecond of ${tail.name}: ${tail.value.toFixed(5)} (at most ${LIMITS.ends})`);
    skip('seam', 'it does not loop');
  }

  if (what === 'tune') skip('variants', 'a tune has none');
  else if (parts.length < 2) skip('variants', 'there is one');
  else {
    const pairs = similarities(parts.map(p => p.samples), rate), top = pairs.reduce((a, b) => (b[2] > a[2] ? b : a));
    add('variants', top[2] <= LIMITS.variants, `the most alike, ${parts[top[0]]!.name} and ${parts[top[1]]!.name}: ${top[2].toFixed(3)} (at most ${LIMITS.variants})`);
  }
  return out;
}

/** Render every variant of a sound and check them. */
export function checkSound(spec: SoundSpec, style?: StyleSpec, options?: Omit<RenderOptions, 'variant'>): Check[] {
  const { variants, level } = fillSound(spec), made = Array.from({ length: variants }, (_, variant) => renderSound(spec, style, { ...options, variant }));
  return checkRendered({ parts: made.map((m, i) => ({ name: `variant ${i}`, samples: m.samples })), rate: made[0]!.rate, loop: made[0]!.loop, level, what: 'sound' });
}

/** Render every layer of a tune and check them. */
export function checkTune(spec: TuneSpec, style?: StyleSpec, options?: TuneOptions): Check[] {
  const { level } = fillTune(spec), made = renderTune(spec, style, options);
  return checkRendered({ parts: made.layers.map(l => ({ name: `layer ${l.id}`, samples: l.samples })), rate: made.rate, loop: true, level, what: 'tune' });
}
