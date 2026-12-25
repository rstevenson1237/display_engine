/** The Fourier transform, for comparing variants and drawing frequency pictures. */
import { cos, sin, TAU } from './maths.ts';

/** A transform of `n` samples, a power of two: `run` turns `re` and `im` into their spectrum in place. */
export function fft(n: number): (re: Float64Array, im: Float64Array) => void {
  const c = new Float64Array(n / 2), s = new Float64Array(n / 2), order = new Uint32Array(n);
  for (let i = 0; i < n / 2; i++) { c[i] = cos((TAU * i) / n); s[i] = -sin((TAU * i) / n); }
  for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; order[i] = j; }
  return (re, im) => {
    for (let i = 0; i < n; i++) { const j = order[i]; if (i < j!) { let t = re[i]; re[i] = re[j!]!; re[j!] = t!; t = im[i]; im[i] = im[j!]!; im[j!] = t!; } }
    for (let size = 2; size <= n; size *= 2) {
      const half = size / 2, step = n / size;
      for (let from = 0; from < n; from += size) {
        for (let k = 0; k < half; k++) {
          const a = from + k, b = a + half, wr = c[k * step], wi = s[k * step], xr = re[b]! * wr! - im[b]! * wi!, xi = re[b]! * wi! + im[b]! * wr!;
          re[b] = re[a]! - xr; im[b] = im[a]! - xi; re[a]! += xr; im[a]! += xi;
        }
      }
    }
  };
}
