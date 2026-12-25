// The checks (docs/handoff/image_tools-soundgen-S1-S3.md C.1; S3 accept 1): each fails on a sound broken for it. The bench set passing all of them is in
// sound.test.ts and tune.test.ts.
import { describe, expect, test } from 'vitest';
import { checkRendered, type Rendered } from './checks.ts';
import { checkSound, checkTune, renderSound, type SoundSpec } from './index.ts';
import { similarities } from './similarity.ts';

const spec: SoundSpec = { variants: 3, level: -20, blocks: [{ kind: 'strike', material: 'metal' }] };
const good = () => [0, 1, 2].map(variant => renderSound(spec, {}, { variant }).samples);
const statuses = (samples: Float32Array[], o: Partial<Rendered> = {}) =>
  Object.fromEntries(checkRendered({ parts: samples.map((s, i) => ({ name: `variant ${i}`, samples: s })), rate: 44100, loop: false, level: -20, what: 'sound', ...o }).map(c => [c.id, c.status]));
const failing = (samples: Float32Array[], o?: Partial<Rendered>) => Object.entries(statuses(samples, o)).filter(([, s]) => s === 'fail').map(([id]) => id);
const sine = (n: number, hz: number, amp = 0.14) => Float32Array.from({ length: n }, (_, i) => amp * Math.sin((2 * Math.PI * hz * i) / 44100));

describe('a broken sound fails its check', () => {
  test('nothing is wrong to begin with', () => { expect(failing(good())).toEqual([]); });
  test('silent', () => { const s = good(); s[1]!.fill(0); expect(failing(s)).toContain('silent'); });
  test('clipped: a sample too high, or not a number', () => {
    const a = good(); a[2]![500] = 0.95;
    expect(failing(a)).toContain('clipped');
    const b = good(); b[0]![500] = NaN;
    expect(failing(b)).toContain('clipped');
  });
  test('level: too quiet fails; held down by the peak is only flagged', () => {
    expect(failing(good().map(s => s.map(v => v * 0.8)))).toEqual(['level']);
    const { samples } = renderSound({ ...spec, level: 0 });
    expect(statuses([samples], { level: 0 }).level).toBe('flag');
  });
  test('offset', () => { expect(failing(good().map(s => s.map((v, i) => v + (i < s.length - 50 ? 0.02 : 0))))).toContain('offset'); });
  test('ends', () => { const s = good(); s[0]![s[0]!.length - 1] = 0.01; expect(failing(s)).toEqual(['ends']); });
  test('seam: a loop cut where it does not join; one that joins passes', () => {
    expect(failing([sine(44100, 100.25)], { loop: true, level: -20 })).toEqual(['seam']);
    expect(failing([sine(44100, 100)], { loop: true, level: -20 })).toEqual([]);
  });
  test('variants: two that are the same', () => { const s = good(); s[2] = s[0]!; expect(failing(s)).toEqual(['variants']); });
});

describe('similarity', () => {
  /** The definition, worked out directly. */
  const direct = (x: ArrayLike<number>, y: ArrayLike<number>, lag: number) => {
    let top = 0, ex = 0, ey = 0;
    for (let i = 0; i < x.length; i++) ex += x[i]! ** 2;
    for (let i = 0; i < y.length; i++) ey += y[i]! ** 2;
    for (let m = -lag; m <= lag; m++) { let s = 0; for (let i = 0; i < x.length; i++) s += x[i]! * (y[i + m] ?? 0); top = Math.max(top, s); }
    return top / Math.sqrt(ex * ey);
  };
  test('is the highest cross-correlation over 5 ms either way', () => {
    const [a, b, c] = good().map(s => s.subarray(0, 9000)), got = similarities([a!, b!, c!], 44100);
    for (const [i, j, v] of got) expect(v).toBeCloseTo(direct([a!, b!, c!][i]!, [a!, b!, c!][j]!, 221), 4);
    const late = new Float32Array(9000); late.set(a!.subarray(0, 8800), 200);
    expect(similarities([a!, late], 44100)[0]![2]).toBeGreaterThan(0.99);
  });
});

test('checkSound and checkTune render and check from a spec, with every check in both', () => {
  const ids = ['silent', 'clipped', 'level', 'offset', 'ends', 'seam', 'variants'];
  const s = checkSound(spec), t = checkTune({ bars: 1, layers: [{ id: 'a', instrument: 'drum', pattern: 'xx' }] });
  expect([s.map(c => c.id), t.map(c => c.id)]).toEqual([ids, ids]);
  expect([...s, ...t].filter(c => c.status === 'fail')).toEqual([]);
  expect(s.every(c => c.detail.length > 5)).toBe(true);
  // no movement between variants is what the check is for
  expect(checkSound({ variants: 2, blocks: [{ kind: 'tone', vary: 0 }] }).find(c => c.id === 'variants')!.status).toBe('fail');
});
