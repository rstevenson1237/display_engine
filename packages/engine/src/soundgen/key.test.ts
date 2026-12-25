// The key (docs/handoff/image_tools-soundgen-S1-S3.md A.3; S1 accept 3): a stored table of requests and keys must not change. A change here empties every
// cache, so it needs a rise of GENERATION. SOUNDGEN_WRITE_BENCH=1 writes the table again.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { fnv1a32 } from '../primitives/key.ts';
import { describe, expect, test } from 'vitest';
import { GENERATION, renderSound, renderTune, soundKey, tuneKey, type SoundSpec, type TuneSpec } from './index.ts';
import { partsKey } from './key.ts';

const TABLE = fileURLToPath(new URL('./keys.json', import.meta.url));
const hit: SoundSpec = { blocks: [{ kind: 'strike', material: 'metal' }] };
const tune: TuneSpec = { layers: [{ id: 'pad', instrument: 'pad' }] };
const ROWS: Record<string, string> = {
  'sound, all defaults': soundKey(hit),
  'sound, defaults written out': soundKey({ level: -14, loop: 0, variants: 1, blocks: [{ material: 'metal', kind: 'strike', vary: 0.3, gain: 1, delay: 0, damp: 1, force: 1, pitch: 0, size: 1 }] }, { echo: 0.3, brightness: 0.5, key: 'C', scale: 'major', ring: 1, roughness: 0.3 }, { rate: 44100, variant: 0, seed: 1 }),
  'sound, seed 7': soundKey(hit, {}, { seed: 7 }),
  'sound, variant 2': soundKey({ ...hit, variants: 3 }, {}, { variant: 2 }),
  'sound, rate 48000': soundKey(hit, {}, { rate: 48000 }),
  'sound, brighter': soundKey(hit, { brightness: 0.7 }),
  'sound, every kind': soundKey({ loop: 2, blocks: [{ kind: 'strike', material: 'wood' }, { kind: 'scatter', material: 'ice' }, { kind: 'scrape', material: 'bone' }, { kind: 'flow' }, { kind: 'tone' }] }),
  'tune, all defaults': tuneKey(tune),
  'tune, two layers in D minor': tuneKey({ tempo: 84, chords: 'i VI iv v', layers: [{ id: 'a', from: 'calm', instrument: 'pad' }, { id: 'b', instrument: 'pluck', pattern: 'x.x.', notes: '1 3 5', pan: -1 }] }, { key: 'D', scale: 'minor' }),
};

describe('keys and seeds', () => {
  test('the hashing alone gives the values the design states', () => {
    const parts = ['{"a":"x","b":2}', '{}', '7', '0', '44100'];
    expect(partsKey(['1', 'sound', ...parts])).toBe('5c89c8049d19c80c');
    expect(partsKey(['1', 'tune', ...parts])).toBe('e2baddc67f26ba6b');
    expect(fnv1a32('7/0/0')).toBe(1420893118);
    expect(fnv1a32('sword-hit')).toBe(1022581974);
  });

  test('the stored table of requests and keys does not change', () => {
    if (process.env.SOUNDGEN_WRITE_BENCH) writeFileSync(TABLE, JSON.stringify({ generation: GENERATION, keys: ROWS }, null, 2) + '\n');
    expect({ generation: GENERATION, keys: ROWS }).toEqual(JSON.parse(readFileSync(TABLE, 'utf8')));
  });

  test('defaults written out, or fields in another order, keep the key; every part that decides the samples changes it', () => {
    expect(ROWS['sound, defaults written out']).toBe(ROWS['sound, all defaults']);
    const others = Object.entries(ROWS).filter(([k]) => k !== 'sound, defaults written out').map(([, v]) => v);
    expect(new Set(others).size).toBe(others.length);
    for (const k of others) expect(k).toMatch(/^[0-9a-f]{16}$/);
  });

  test('a result carries the key the key call gives', () => {
    expect(renderSound(hit, { ring: 0.5 }, { seed: 3 }).key).toBe(soundKey(hit, { ring: 0.5 }, { seed: 3 }));
    const small: TuneSpec = { ...tune, bars: 1 };
    expect(renderTune(small, {}, { seed: 3, rate: 8000 }).key).toBe(tuneKey(small, {}, { seed: 3, rate: 8000 }));
  });
});
