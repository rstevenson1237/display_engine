// The listening page's pictures (docs/design/E20-listening-page.md section 5), checked against tones of a known pitch.

import { describe, expect, it } from 'vitest';
import { frequencyAt, heightOf, LOUDEST, mix, peaks, QUIETEST, spectrum } from './sound-picture.ts';

const RATE = 44_100;
const tone = (hz: number, seconds: number, size = 0.05): Float32Array =>
  Float32Array.from({ length: Math.round(seconds * RATE) }, (_, i) => size * Math.sin((2 * Math.PI * hz * i) / RATE));

describe('the frequency picture', () => {
  const columns = 10;
  const rows = 160;
  const column = (picture: Float32Array, c: number): number[] => [...picture.subarray(c * rows, (c + 1) * rows)];

  it.each([200, 1000, 8000])('is strongest at a tone\'s pitch: %i Hz', (hz) => {
    const middle = column(spectrum(tone(hz, 1), RATE, columns, rows, 1), 5);
    const row = middle.indexOf(Math.max(...middle));
    expect(Math.abs(Math.log2(frequencyAt((row + 0.5) / rows) / hz))).toBeLessThan(0.15);
    // 0.05 is 26 dB below full scale; a tone between two bins reads up to 1.5 dB low.
    const db = QUIETEST + middle[row]! * (LOUDEST - QUIETEST);
    expect(db).toBeGreaterThan(-27.6);
    expect(db).toBeLessThan(-25.9);
  });

  it('is empty after the samples end', () => {
    const picture = spectrum(tone(1000, 0.5), RATE, columns, rows, 1);
    expect(Math.max(...column(picture, 2))).toBeGreaterThan(0.5);
    expect(Math.max(...column(picture, 8))).toBe(0);
  });

  it('turns heights into frequencies and back', () => {
    for (const h of [0, 0.3, 1]) expect(heightOf(frequencyAt(h))).toBeCloseTo(h, 10);
  });
});

it('the waveform holds each column\'s lowest and highest sample', () => {
  const samples = Float32Array.of(0, 0.5, -0.25, 0, 0.125, 0.25, -1, 0);
  // One second of samples in the first half of a two-second picture.
  expect([...peaks(samples, 8, 4, 2)]).toEqual([-0.25, 0.5, -1, 0.25, 0, 0, 0, 0]);
});

it('a mix leaves out layers with no gain', () => {
  expect([...mix([Float32Array.of(1, 2), Float32Array.of(4, 8)], [1, 0])]).toEqual([1, 2]);
  expect([...mix([Float32Array.of(1, 2), Float32Array.of(4, 8)], [1, 0.5])]).toEqual([3, 6]);
});
