/**
 * How alike two sounds are (docs/handoff/image_tools-soundgen-S1-S3.md C.1): the highest normalised cross-correlation over shifts up to 5 ms, from 0
 * (unrelated) to 1 (the same). Worked out piece by piece through the Fourier transform, so sixteen long variants stay quick.
 */
import { fft } from './fft.ts';
import { sqrt } from './maths.ts';

const N = 4096, HALF = N / 2 + 1;
/** A sound cut in pieces: each piece's spectrum, and that of the same piece with the shifts' room either side. */
interface Cut { plain: Float32Array[]; wide: Float32Array[]; energy: number }

/** The similarity of every pair, as [first, second, similarity]. */
export function similarities(sounds: readonly ArrayLike<number>[], rate: number): [number, number, number][] {
  const lag = Math.round(0.005 * rate), size = N - 2 * lag, run = fft(N), length = Math.max(0, ...sounds.map(s => s.length));
  const cut = (x: ArrayLike<number>): Cut => {
    const plain: Float32Array[] = [], wide: Float32Array[] = [], re = new Float64Array(N), im = new Float64Array(N);
    let energy = 0;
    for (let i = 0; i < x.length; i++) energy += x[i]! * x[i]!;
    for (let from = 0; from < length; from += size) {
      // two real signals in one transform: the piece as the real part, the wide piece as the imaginary
      for (let i = 0; i < N; i++) { re[i] = i < size ? x[from + i] ?? 0 : 0; im[i] = x[from - lag + i] ?? 0; }
      run(re, im);
      const p = new Float32Array(HALF * 2), w = new Float32Array(HALF * 2);
      for (let k = 0; k < HALF; k++) {
        const m = (N - k) % N;
        p[2 * k] = (re[k]! + re[m]!) / 2; p[2 * k + 1] = (im[k]! - im[m]!) / 2;
        w[2 * k] = (im[k]! + im[m]!) / 2; w[2 * k + 1] = (re[m]! - re[k]!) / 2;
      }
      plain.push(p); wide.push(w);
    }
    return { plain, wide, energy };
  };
  const cuts = sounds.map(cut), out: [number, number, number][] = [], re = new Float64Array(N), im = new Float64Array(N);
  for (let a = 0; a < cuts.length; a++) {
    for (let b = a + 1; b < cuts.length; b++) {
      re.fill(0); im.fill(0);
      cuts[a]!.plain.forEach((p, s) => {
        const w = cuts[b]!.wide[s];
        for (let k = 0; k < HALF; k++) { re[k]! += p[2 * k]! * w![2 * k]! + p[2 * k + 1]! * w![2 * k + 1]!; im[k]! += p[2 * k]! * w![2 * k + 1]! - p[2 * k + 1]! * w![2 * k]!; }
      });
      for (let k = HALF; k < N; k++) { re[k] = re[N - k]!; im[k] = -im[N - k]!; }
      // back from the spectrum: a transform of the conjugate; the answer is real
      for (let k = 0; k < N; k++) im[k] = -im[k]!;
      run(re, im);
      let top = 0;
      for (let q = 0; q <= 2 * lag; q++) top = Math.max(top, re[q]! / N);
      const scale = sqrt(cuts[a]!.energy * cuts[b]!.energy);
      // two silent sounds are the same sound
      out.push([a, b, scale > 0 ? Math.min(1, top / scale) : cuts[a]!.energy === cuts[b]!.energy ? 1 : 0]);
    }
  }
  return out;
}
