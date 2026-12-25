// The specs as data (docs/handoff/image_tools-soundgen-S1-S3.md A.2; S1 accept 4): a bad value of every field in FIELDS is refused with the field's name,
// the value and what is allowed in the message.
import { describe, expect, test } from 'vitest';
import { FIELDS, renderSound, soundKey, tuneKey, type Field, type SoundSpec, type TuneSpec } from './index.ts';

const REQUIRED: Record<string, unknown> = { material: 'wood', instrument: 'pad', id: 'a' };
/** Fields whose loose text is not refused: `from` takes any text. */
const badOf = (name: string, f: Field): unknown[] => [
  ...(f.type === 'number' || f.type === 'integer' ? [f.min! - 1, f.max! + 1, 'loud', NaN, Infinity] : []), ...(f.type === 'integer' ? [1.5] : []),
  ...(f.type === 'choice' ? ['nonsense', 3] : []), ...(f.type === 'list' ? [[], 'x', Array.from({ length: f.max! + 1 }, () => ({}))] : []),
  ...(f.type === 'text' ? [5, ...(name === 'from' ? [] : ['??'])] : []), null,
];
const TABLES: [string, Record<string, Field>, (name: string, v: unknown) => unknown, string][] = [
  ['sound', FIELDS.sound, (k, v) => soundKey({ blocks: [{ kind: 'tone' }], [k]: v } as SoundSpec), ''],
  ...Object.entries(FIELDS.blocks).map(([kind, own]): (typeof TABLES)[number] => [
    kind, { ...FIELDS.block, ...own }, (k, v) => soundKey({ blocks: [{ kind: 'tone' }, { kind, ...('material' in own && { material: 'wood' }), [k]: v }] } as SoundSpec), 'blocks[1].',
  ]),
  ['tune', FIELDS.tune, (k, v) => tuneKey({ layers: [{ id: 'a', instrument: 'pad' }], [k]: v } as TuneSpec), ''],
  ['layer', FIELDS.layer, (k, v) => tuneKey({ layers: [{ id: 'a', instrument: 'pad', [k]: v }] } as TuneSpec), 'layers[0].'],
  ['style', FIELDS.style, (k, v) => soundKey({ blocks: [{ kind: 'tone' }] }, { [k]: v }), 'style.'],
  ['options', FIELDS.options, (k, v) => soundKey({ blocks: [{ kind: 'tone' }] }, {}, { [k]: v }), ''],
];

describe('FIELDS', () => {
  for (const [what, fields, call, at] of TABLES) {
    test.each(Object.entries(fields))(`${what}: a bad %s is refused by name`, (name, f) => {
      expect(f.help).toMatch(/\.$/);
      for (const v of badOf(name, f)) {
        const shown = typeof v === 'string' ? `"${v}"` : typeof v === 'number' || v === null ? String(v) : '[';
        expect(() => call(name, v), `${name} ${shown}`).toThrow(new RegExp(`^${(at + name + ': ' + shown).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}.* is not allowed; .+`));
      }
    });
    test(`${what}: every default is itself allowed, and a field without one is required`, () => {
      for (const [name, f] of Object.entries(fields)) {
        if (f.default !== undefined) expect(() => call(name, f.default), name).not.toThrow();
        else if (REQUIRED[name] !== undefined) expect(() => call(name, undefined), name).toThrow(`${at}${name}: missing`);
      }
    });
  }

  test('an unknown field is an error that lists the known ones', () => {
    expect(() => soundKey({ blocks: [{ kind: 'strike', material: 'wood', sise: 2 }] } as never)).toThrow(/^blocks\[0\]\.sise: unknown field \(2\) of a strike; allowed: kind, delay, gain, vary, material, size/);
    expect(() => soundKey({ blocks: [{ kind: 'tone' }], lop: 1 } as never)).toThrow(/^lop: unknown field/);
    expect(() => tuneKey({ layers: [{ id: 'a', instrument: 'pad', swing: 1 }] } as never)).toThrow(/^layers\[0\]\.swing: unknown field/);
    expect(() => tuneKey({ layers: [{ id: 'a', instrument: 'pad' }] }, {}, { variant: 0 } as never)).toThrow(/^variant: unknown field/);
    expect(() => soundKey({ blocks: [{ kind: 'tone' }] }, { bright: 1 } as never)).toThrow(/^style\.bright: unknown field/);
    // a name every object has is not a kind or a field
    expect(() => soundKey({ blocks: [{ kind: 'toString' }] } as never)).toThrow(/^blocks\[0\]\.kind: "toString" is not allowed/);
  });

  test('rules between fields', () => {
    const strike = { kind: 'strike', material: 'metal' } as const;
    expect(() => soundKey({ blocks: [{ kind: 'flow', low: 500, high: 400 }] })).toThrow(/^blocks\[0\]\.high: 400 is not allowed; not under low \(500\)/);
    expect(() => soundKey({ blocks: [strike], loop: 0.01 })).toThrow(/^loop: 0.01/);
    expect(() => soundKey({ blocks: [strike], variants: 3 }, {}, { variant: 3 })).toThrow(/^variant: 3 is not allowed; the sound has variants 3, so 0 to 2/);
    expect(() => soundKey({ blocks: [{ ...strike, damp: 20 }] }, { ring: 2 })).toThrow(/^blocks\[0\]: the strike would end after \d+\.\d seconds, and a sound may last at most 30/);
    expect(() => renderSound({ blocks: [{ kind: 'tone', repeat: 40, hold: 1 }] })).toThrow(/at most 30/);
    const l = { id: 'a', instrument: 'pad' } as const;
    expect(() => tuneKey({ tempo: 60, bars: 16, layers: [l] })).toThrow(/^bars: 16 is not allowed; the tune would last 64.0 seconds/);
    expect(() => tuneKey({ layers: [l, l] })).toThrow(/^layers\[1\]\.id: "a" is not allowed; an id no other layer has/);
    for (const chords of ['', 'i viii', 'iV', 'I,V']) expect(() => tuneKey({ chords, layers: [l] }), chords).toThrow(/^chords: /);
    for (const pattern of ['', '....', 'x-x', 'x'.repeat(65)]) expect(() => tuneKey({ layers: [{ ...l, pattern }] }), pattern).toThrow(/^layers\[0\]\.pattern: /);
    for (const notes of ['', '0', '1 23', 'chords']) expect(() => tuneKey({ layers: [{ ...l, notes }] }), notes).toThrow(/^layers\[0\]\.notes: /);
    for (const key of ['H', 'c', 'C##']) expect(() => tuneKey({ layers: [l] }, { key }), key).toThrow(/^style\.key: /);
  });
});
