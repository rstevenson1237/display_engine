// Sound effects (docs/handoff/image_tools-soundgen-S1-S3.md A; S1 accepts 2, 5 and 6). SOUNDGEN_WRITE_BENCH=1 writes the stored hashes again: only with a rise of GENERATION
// once a version is released. The same hashes are checked in Chromium by `npm run accept:maps`.
import { describe, expect, test } from 'vitest';
import { checkRendered } from './checks.ts';
import { loudest, peakOf } from './dsp.ts';
import { FIELDS, renderSound, type Block, type SoundSpec } from './index.ts';
import { MATERIAL_NAMES } from './materials.ts';
import { fromDb, toDb } from './maths.ts';
import { stored } from './stored.testkit.ts';
import { renderBlocks } from './sound.ts';
import { sha, SOUNDS } from './testkit.ts';

const kinds = Object.keys(FIELDS.blocks) as Block['kind'][];

describe('the bench sounds', () => {
  test('at least 24, over every block, material and wave', () => {
    const blocks = SOUNDS.flatMap(s => s.spec.blocks);
    expect(SOUNDS.length).toBeGreaterThanOrEqual(24);
    expect(new Set(blocks.map(b => b.kind))).toEqual(new Set(kinds));
    expect(new Set(blocks.flatMap(b => ('material' in b ? [b.material] : [])))).toEqual(new Set(MATERIAL_NAMES));
    expect(new Set(blocks.flatMap(b => (b.kind === 'tone' ? [b.wave] : [])))).toEqual(new Set(FIELDS.blocks.tone.wave!.values));
  });

  test.each(SOUNDS)('$id: every variant has its stored samples and passes every check', ({ id, spec, style, seed }) => {
    const made = Array.from({ length: spec.variants ?? 1 }, (_, variant) => renderSound(spec, style, { seed, variant }));
    stored('sounds', id, made.map(m => sha(m.samples)));
    const checks = checkRendered({ parts: made.map((m, i) => ({ name: `variant ${i}`, samples: m.samples })), rate: 44100, loop: made[0]!.loop, level: spec.level ?? -14, what: 'sound' });
    expect(checks.filter(c => c.status === 'fail' || c.status === 'flag')).toEqual([]);
    expect(checks.map(c => c.id)).toEqual(['silent', 'clipped', 'level', 'offset', 'ends', 'seam', 'variants']);
  });
});

describe('a sound', () => {
  const spec: SoundSpec = { blocks: [{ kind: 'strike', material: 'glass' }, { kind: 'scatter', material: 'dirt' }, { kind: 'flow' }] };

  test('its samples are a buffer of their own, and the same request gives them again', () => {
    const a = renderSound(spec, {}, { seed: 5 }), b = renderSound(spec, {}, { seed: 5 });
    expect(a.samples.byteLength).toBe(a.samples.buffer.byteLength);
    expect(a.samples).toEqual(b.samples);
    expect(a.samples).not.toEqual(renderSound(spec, {}, { seed: 6 }).samples);
    expect([a.rate, a.loop]).toEqual([44100, false]);
  });

  test('changing one block leaves the samples of the others as they were (accept 5)', () => {
    const before = renderBlocks(spec), after = renderBlocks({ blocks: [spec.blocks[0]!, { kind: 'scrape', material: 'metal' }, spec.blocks[2]!] });
    expect(after[0]).toEqual(before[0]);
    expect(after[1]).not.toEqual(before[1]);
    expect(after[2]).toEqual(before[2]);
  });

  test('is as loud as its level says, unless its peak would pass -1 dB', () => {
    for (const level of [-30, -20]) expect(toDb(loudest(renderSound({ ...spec, level }).samples, 44100, 0.05, false))).toBeCloseTo(level, 1);
    const held = renderSound({ ...spec, level: 0 }).samples;
    expect(peakOf(held)).toBeCloseTo(0.89, 3);
  });

  test('a loop has exactly its own length, and a tail that passes the end comes round to the start', () => {
    const ring = { kind: 'strike', material: 'metal', delay: 0.4 } as const, r = renderSound({ loop: 0.5, blocks: [ring] });
    expect([r.loop, r.samples.length]).toEqual([true, 22050]);
    expect(loudest(r.samples.subarray(0, 4410), 44100, 0.05, false)).toBeGreaterThan(fromDb(-30));
  });

  test('variant 0 keeps the pitch as written; the others move off it', () => {
    // counts the rising zero crossings of a plain sine
    const hz = (variant: number) => { const { samples: x } = renderSound({ variants: 3, blocks: [{ kind: 'tone', pitch: 1000, hold: 1, decay: 0.01 }] }, {}, { variant }); let n = 0; for (let i = 1; i < 44100; i++) if (x[i - 1]! < 0 && x[i]! >= 0) n++; return n; };
    expect(Math.abs(hz(0) - 1000)).toBeLessThanOrEqual(1);
    expect(hz(1)).toBeGreaterThan(1030);
    expect(hz(2)).toBeLessThan(970);
  });

  test('vibrato is a fraction of the pitch, slide included, as the engine has it', () => {
    // the pitch over the 40 ms round `at`, from the rising zero crossings of a sine
    const hz = (tone: object, at: number) => {
      const { samples: x } = renderSound({ blocks: [{ kind: 'tone', attack: 0, hold: 1, decay: 0, 'vibrato-rate': 1, ...tone }] }), up: number[] = [];
      for (let i = Math.round((at - 0.02) * 44100); i < (at + 0.02) * 44100; i++) if (x[i - 1]! < 0 && x[i]! >= 0) up.push(i - x[i]! / (x[i]! - x[i - 1]!));
      return ((up.length - 1) * 44100) / (up.at(-1)! - up[0]!);
    };
    // a quarter of the way round the swing is at its top, three quarters round at its bottom
    expect(hz({ pitch: 620, vibrato: 0.04 }, 0.25)).toBeCloseTo(620 * 1.04, 0);
    expect(hz({ pitch: 620, vibrato: 0.04 }, 0.75)).toBeCloseTo(620 * 0.96, 0);
    expect(hz({ pitch: 1000, slide: 1000, vibrato: 0.1 }, 0.75)).toBeCloseTo(1750 * 0.9, -1);
  });

  test('each repeat of a tone starts afresh, its filter too, but its noise runs on', () => {
    // no gap and no fall, so a filter that ran on would carry the end of one repeat into the next
    const play = (wave: 'square' | 'noise') => {
      const [x] = renderBlocks({ blocks: [{ kind: 'tone', wave, pitch: 310, slide: 200, vibrato: 0.1, 'vibrato-rate': 7, attack: 0, hold: 0.1, decay: 0, cutoff: 400, repeat: 3 }] });
      return [0, 1, 2].map(k => [...x!.subarray(k * 4410, (k + 1) * 4410)]);
    };
    const [a, b, c] = play('square'), [d, e, f] = play('noise');
    expect(b).toEqual(a);
    expect(c).toEqual(a);
    expect(e).not.toEqual(d);
    expect(f).not.toEqual(e);
  });

  test("cutoff is the engine's one-pole filter on the raw wave, before the envelope, and the gap is silent", () => {
    const base = { kind: 'tone', wave: 'square', pitch: 300 } as const, cutoff = 900, each = 0.1 * 44100;
    const [raw] = renderBlocks({ blocks: [{ ...base, attack: 0, hold: 0.1, decay: 0 }] });
    const [made] = renderBlocks({ blocks: [{ ...base, attack: 0.02, hold: 0.03, decay: 0.05, cutoff, repeat: 2, gap: 0.05 }] });
    const alpha = 1 - Math.exp((-2 * Math.PI * cutoff) / 44100), next = each * 1.5;
    let filtered = 0, off = 0;
    for (let i = 0; i < each; i++) {
      const t = i / 44100, x = Math.max(0, (t - 0.05) / 0.05);
      filtered += alpha * (raw![i]! - filtered);
      const want = filtered * (t < 0.02 ? t / 0.02 : (1 - x) ** 2);
      off = Math.max(off, Math.abs(made![i]! - want), Math.abs(made![next + i]! - want));
    }
    expect(off).toBeLessThan(1e-9);
    expect(made!.subarray(each, next).every(v => v === 0)).toBe(true);
  });

  test('every field at either end of its range gives finite samples', () => {
    for (const kind of kinds) {
      for (const [name, f] of Object.entries({ ...FIELDS.block, ...FIELDS.blocks[kind] })) {
        if (f.type !== 'number' && f.type !== 'integer') continue;
        for (const v of [f.min!, f.max!]) {
          const b = { kind, ...('material' in FIELDS.blocks[kind] && { material: 'stone' }), ...(name === 'low' && { high: 20000 }), ...(name === 'high' && { low: 20 }), [name]: v } as Block;
          for (const loop of [0, 0.3]) {
            let r;
            try { r = renderSound({ loop, blocks: [b] }, {}, { rate: 8000 }); } catch (e) { expect((e as Error).message, `${kind}.${name} ${v}`).toMatch(/at most 30/); continue; }
            expect(r.samples.every(x => Math.abs(x) <= 0.891), `${kind}.${name} ${v} loop ${loop}`).toBe(true);
          }
        }
      }
    }
  });
});
