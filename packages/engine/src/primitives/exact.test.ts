import { describe, expect, test } from 'vitest';
import * as exact from './exact.ts';
import { rng } from './rng.ts';
import { pGradient } from './noise.ts';

const values = (n: number, reach: number, seed = 1) => { const r = rng(seed); return Array.from({ length: n }, () => (r() * 2 - 1) * reach); };
const near = (a: number, b: number, rel = 1e-15) => Math.abs(a - b) <= rel * Math.max(1, Math.abs(b));

describe('maths with the same bits in every engine (#118)', () => {
  test('agrees with the built-in functions to the last digits', () => {
    const xs = values(4000, 30), ys = values(4000, 30, 2);
    const off = (f: (x: number, y: number) => number, g: (x: number, y: number) => number, rel?: number) => xs.filter((x, i) => !near(f(x, ys[i]!), g(x, ys[i]!), rel));
    expect(off(exact.sin, Math.sin)).toEqual([]);
    expect(off(exact.cos, Math.cos)).toEqual([]);
    expect(off(exact.atan, Math.atan)).toEqual([]);
    expect(off(exact.atan2, Math.atan2)).toEqual([]);
    expect(off(exact.hypot, Math.hypot)).toEqual([]);
    expect(off(x => exact.acos(x / 30), x => Math.acos(x / 30))).toEqual([]);
    expect(off(x => exact.exp(x) / Math.exp(x), () => 1)).toEqual([]);
    expect(off(x => exact.log(Math.abs(x)), x => Math.log(Math.abs(x)))).toEqual([]);
    expect(off((x, y) => exact.pow(Math.abs(x), y / 10) / Math.pow(Math.abs(x), y / 10), () => 1, 1e-14)).toEqual([]);
  });

  test('whole turns, axes and ends', () => {
    expect([0, 1, 2, 3, 4].map(k => exact.cos((k * Math.PI) / 2)).map(v => Math.round(v * 1e15) / 1e15 + 0)).toEqual([1, 0, -1, 0, 1]);
    expect([exact.cos(0), exact.sin(0), exact.sin(Math.PI / 2), exact.sin(-Math.PI / 2), exact.cos(Math.PI)]).toEqual([1, 0, 1, -1, -1]);
    for (const y of [0, -0, 1, -1]) for (const x of [0, -0, 1, -1]) expect(exact.atan2(y, x), `${y}, ${x}`).toBe(Math.atan2(y, x));
    expect([exact.acos(1), exact.acos(-1), exact.acos(0)]).toEqual([0, Math.PI, Math.PI / 2]);
    expect([exact.exp(0), exact.exp(-1000), exact.exp(1000), exact.log(1), exact.log(0), exact.log(-1)]).toEqual([1, 0, Infinity, 0, -Infinity, NaN]);
    expect([exact.pow(3, 2), exact.pow(-2, 3), exact.pow(2, -2), exact.pow(0, 0), exact.pow(0, 0.6), exact.pow(1, 2.2)]).toEqual([9, -8, 0.25, 1, 0, 1]);
    expect([exact.hypot(0, 0), exact.hypot(3, -4), exact.hypot(0, -2)]).toEqual([0, 5, 2]);
  });

  test('gradient noise with `exact` is the same noise', () => {
    const o = { w: 64, h: 64, cells: 5, octaves: 3, seed: 7 };
    for (const x of values(200, 60)) expect(pGradient(x, x / 3, { ...o, exact: true })).toBeCloseTo(pGradient(x, x / 3, o), 12);
  });
});
