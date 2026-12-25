// Tunes (docs/handoff/image_tools-soundgen-S1-S3.md B; S2 accepts 1 to 5).
import { describe, expect, test } from 'vitest';
import { checkRendered } from './checks.ts';
import { peakOf } from './dsp.ts';
import { fillStyle, fillTune } from './fields.ts';
import { fft } from './fft.ts';
import { FIELDS, renderTune, type LayerSpec, type StyleSpec, type TuneSpec } from './index.ts';
import { noteHz } from './instruments.ts';
import { stored } from './stored.testkit.ts';
import { sha, TUNES } from './testkit.ts';
import { SCALES } from './theory.ts';
import { layerNotes, mixOf, renderLayers } from './tune.ts';
import { rng } from '../primitives/rng.ts';

/** The notes of a one-layer tune, as [beat, MIDI number]. */
const notes = (layer: Partial<LayerSpec>, tune: Partial<TuneSpec> = {}, style: StyleSpec = {}, seed = 1) => {
  const t = fillTune({ tempo: 60, bars: 1, ...tune, layers: [{ id: 'a', instrument: 'pluck', ...layer }] });
  return layerNotes(t.layers[0]!, t, fillStyle(style), rng(seed)).map(n => [n.at, n.midi]);
};

describe('the bench tunes', () => {
  test('at least six, over every instrument and scale', () => {
    expect(TUNES.length).toBeGreaterThanOrEqual(6);
    expect(new Set(TUNES.flatMap(t => t.spec.layers.map(l => l.instrument)))).toEqual(new Set(FIELDS.layer.instrument!.values));
    expect(new Set(TUNES.map(t => t.style.scale))).toEqual(new Set(FIELDS.style.scale!.values));
  });

  test.each(TUNES)('$id: stored samples, layers of one length, every check, and a mix at or under 0.89', ({ id, spec, style, seed }) => {
    const r = renderTune(spec, style, { seed }), n = Math.round((((spec.bars ?? 8) * (spec.beats ?? 4) * 60) / (spec.tempo ?? 90)) * 44100);
    stored('tunes', id, r.layers.map(l => sha(l.samples)));
    for (const l of r.layers) { expect(l.samples.length).toBe(n); expect(l.samples.byteLength).toBe(l.samples.buffer.byteLength); }
    expect(peakOf(mixOf(r.layers.map(l => l.samples)))).toBeLessThanOrEqual(0.8901);
    const checks = checkRendered({ parts: r.layers.map(l => ({ name: l.id, samples: l.samples })), rate: 44100, loop: true, level: spec.level ?? -18, what: 'tune' });
    expect(checks.filter(c => c.status === 'fail' || c.status === 'flag')).toEqual([]);
  });

  test('the worked example of the design lasts 22.857 seconds; from and pan come back as given', () => {
    const { spec, style } = TUNES.find(t => t.id === 'deep-hall')!, r = renderTune(spec, style);
    expect(r.layers[0]!.samples.length / r.rate).toBeCloseTo(22.857, 3);
    expect(r.layers.map(l => [l.id, l.from, l.pan])).toEqual([['pad', 'calm', 0], ['lute', 'explore', -0.3], ['drums', 'fight', 0]]);
  });
});

describe('the notes', () => {
  test('root and chord follow the chords, one a bar, repeated; lower case is minor', () => {
    expect(notes({ notes: 'root' }, { bars: 3, chords: 'I vi' })).toEqual([[0, 60], [4, 69], [8, 60]]);
    expect(notes({ notes: 'chord' }, { bars: 2, chords: 'i VI' }, { key: 'D', scale: 'minor' })).toEqual([[0, 62], [0, 65], [0, 69], [4, 70], [4, 74], [4, 77]]);
  });
  test('degrees count up the scale from the key, one for each x, and repeat; a dot among them rests', () => {
    expect(notes({ notes: '1 3 . 8', pattern: 'x.xxXx' }, { beats: 6 })).toEqual([[0, 60], [2, 64], [4, 72], [5, 60]]);
    expect(notes({ notes: '1 5 6', pattern: 'xxx.' }, {}, { scale: 'minor-pentatonic' })).toEqual([[0, 60], [1, 70], [2, 72]]);
  });
  test('scale stays in the scale, moves a fourth at most, and lands on a chord note on the first beat', () => {
    const chords = [[0, 4, 7], [5, 9, 0], [7, 11, 2], [9, 0, 4]];
    for (const scale of ['major', 'major-pentatonic'] as const) {
      for (let seed = 1; seed <= 30; seed++) {
        const line = notes({ notes: 'scale', pattern: 'xx.xxxxx' }, { bars: 8, chords: 'I IV V vi' }, { scale }, seed);
        line.forEach(([at, m], i) => {
          if (at! % 4 === 0) expect(chords[(at! / 4) % 4]).toContain(m! % 12); else expect(SCALES[scale]).toContain(m! % 12);
          if (i) expect(Math.abs(m! - line[i - 1]![1]!)).toBeLessThanOrEqual(5);
        });
      }
    }
  });
  test('each note starts at its own exact time, so rounding never adds up', () => {
    const at = notes({ pattern: 'x'.repeat(7) }, { tempo: 97, bars: 9, beats: 5 }).map(n => n[0]).filter((_, i) => i % 3 === 0);
    at.forEach((t, i) => expect(t).toBeCloseTo((i / 7) * 5 * (60 / 97), 9));
  });
});

describe('layers in step', () => {
  const base: TuneSpec = { bars: 1, tempo: 120, layers: [{ id: 'a', instrument: 'pluck', pattern: 'xxxx', notes: 'scale' }, { id: 'b', instrument: 'shaker', pattern: 'xx' }, { id: 'c', instrument: 'bell' }] };

  test('adding, removing or changing a layer leaves the others as they were, before the shared gain (accept 5)', () => {
    const [a, b, c] = renderLayers(base), [, x, y] = base.layers;
    expect(renderLayers({ ...base, layers: [y!, base.layers[0]!] })).toEqual([c, a]);
    const changed = renderLayers({ ...base, layers: [{ ...base.layers[0]!, instrument: 'drum' }, x!, y!, { id: 'd', instrument: 'pad' }] });
    expect(changed[1]).toEqual(b);
    expect(changed[2]).toEqual(c);
    expect(changed[0]).not.toEqual(a);
  });

  test('one gain for all: the balance between two layers is the same alone and in the mix', () => {
    const made = renderTune(base).layers, before = renderLayers(base), gains = made.map((l, i) => peakOf(l.samples) / peakOf(before[i]!));
    for (const g of gains) expect(g / gains[0]!).toBeCloseTo(1, 5);
  });

  test('no mix of faded layers can pass the limit, even at full level', () => {
    const { layers } = renderTune({ ...base, level: 0 });
    for (const on of [[1, 1, 1], [1, 0, 1], [0, 1, 0], [0.5, 1, 0.2]]) expect(peakOf(mixOf(layers.map((l, i) => l.samples.map(v => v * on[i]!))))).toBeLessThanOrEqual(0.8901);
  });

  test('a note that passes the end comes round to the start, and a tune shorter than its echo still joins', () => {
    const [ring] = renderLayers({ bars: 1, tempo: 240, layers: [{ id: 'a', instrument: 'bell', pattern: '...x' }] }, { echo: 0 });
    expect(peakOf(ring!.subarray(0, 4410))).toBeGreaterThan(0.01);
    // two turns of a half as long tune are one turn of the whole
    const l: LayerSpec = { id: 'a', instrument: 'bass', notes: 'root' }, [one] = renderLayers({ bars: 1, tempo: 240, layers: [l] }), [two] = renderLayers({ bars: 2, tempo: 240, layers: [l] });
    for (let i = 0; i < one!.length; i += 97) expect(Math.abs(one![i]! - two![i]!)).toBeLessThan(1e-4);
  });
});

/** The pitch of a steady note near `hz`: the peak of its spectrum round the fundamental, placed between bins by the heights beside it. */
function pitchNear(x: Float64Array, hz: number): number {
  const N = 131072, re = new Float64Array(N), im = new Float64Array(N), n = Math.min(x.length, N / 2);
  for (let i = 0; i < n; i++) { const w = Math.sin((Math.PI * i) / n); re[i] = x[i]! * w * w; }
  fft(N)(re, im);
  const bin = 44100 / N, size = (k: number) => Math.log(Math.hypot(re[k]!, im[k]!));
  let top = Math.floor((hz * 0.95) / bin);
  for (let k = top; k < (hz * 1.05) / bin; k++) if (size(k) > size(top)) top = k;
  const a = size(top - 1), b = size(top), c = size(top + 1);
  return (top + (a - c) / (2 * (a - 2 * b + c))) * bin;
}

describe('tuning', () => {
  test.each(['pluck', 'bass', 'lead'] as const)('%s is within 5 cents from C2 to C6 (accept 4)', instrument => {
    for (let midi = 36; midi <= 84; midi += 1) {
      const octave = Math.floor(midi / 12) - 1, key = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'][midi % 12];
      const [x] = renderLayers({ bars: 1, tempo: 80, layers: [{ id: 'a', instrument, notes: '1', octave }] }, { key: key!, echo: 0 });
      expect(Math.abs(1200 * Math.log2(pitchNear(x!, noteHz(midi)) / noteHz(midi))), `${key}${octave}`).toBeLessThan(5);
    }
  });
});
