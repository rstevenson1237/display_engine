import { describe, expect, test } from 'vitest';
import { fft } from './fft.ts';
import { cos, exp, fromDb, ln, sin, sqrt, toDb } from './maths.ts';

describe('the maths built from exact operations', () => {
  test('agrees with the built-in functions', () => {
    for (let x = -50; x < 50; x += 0.0371) {
      expect(Math.abs(sin(x) - Math.sin(x))).toBeLessThan(1e-12);
      expect(Math.abs(cos(x) - Math.cos(x))).toBeLessThan(1e-12);
      expect(Math.abs(exp(x) / Math.exp(x) - 1)).toBeLessThan(1e-12);
    }
    for (let x = 1e-9; x < 1e9; x *= 1.37) {
      expect(Math.abs(ln(x) - Math.log(x))).toBeLessThan(1e-12);
      expect(Math.abs(sqrt(x) / Math.sqrt(x) - 1)).toBeLessThan(1e-12);
    }
    expect([sqrt(0), ln(0), exp(-1000), toDb(0)]).toEqual([0, -Infinity, 0, -Infinity]);
    expect(toDb(fromDb(-14))).toBeCloseTo(-14, 10);
  });
  test('the transform finds a cosine in its own place', () => {
    const re = Float64Array.from({ length: 64 }, (_, i) => Math.cos((2 * Math.PI * 5 * i) / 64)), im = new Float64Array(64);
    fft(64)(re, im);
    re.forEach((v, k) => { expect(v).toBeCloseTo(k === 5 || k === 59 ? 32 : 0, 9); expect(im[k]).toBeCloseTo(0, 9); });
  });
});
