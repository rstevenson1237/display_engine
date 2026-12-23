// The numbers behind the listening page's two pictures (docs/design/E20-listening-page.md section 4): how far the samples
// reach in each column, and how strong each frequency is. No page objects, so tests run it in Node.

/** The quietest and loudest a frequency picture shows, in dB against a full-scale sine. */
export const QUIETEST = -90;
export const LOUDEST = -10;
/** The frequencies it covers, in Hz. The scale between them is logarithmic, as hearing is. */
export const LOWEST = 50;
export const HIGHEST = 20_000;

/** Samples in one transform: 46 ms at 44,100 a second, a balance between fine pitch and fine time. */
const WINDOW = 2048;

/** The lowest and highest sample of each column, as pairs, when `span` seconds fill all the columns. */
export function peaks(samples: Float32Array, rate: number, columns: number, span: number): Float32Array {
  const out = new Float32Array(columns * 2);
  const step = (span * rate) / columns;
  for (let c = 0; c < columns; c++) {
    const end = Math.min(samples.length, Math.max(Math.floor(c * step) + 1, Math.floor((c + 1) * step)));
    for (let i = Math.floor(c * step); i < end; i++) {
      out[c * 2] = Math.min(out[c * 2]!, samples[i]!);
      out[c * 2 + 1] = Math.max(out[c * 2 + 1]!, samples[i]!);
    }
  }
  return out;
}

/** The frequency at a height in the picture: 0 is the bottom edge, 1 the top. */
export const frequencyAt = (height: number): number => LOWEST * (HIGHEST / LOWEST) ** height;
/** The height of a frequency: the inverse of `frequencyAt`. */
export const heightOf = (frequency: number): number => Math.log(frequency / LOWEST) / Math.log(HIGHEST / LOWEST);

/** A fast Fourier transform in place. The length is a power of two. */
function transform(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j]!, re[i]!];
      [im[i], im[j]] = [im[j]!, im[i]!];
    }
  }
  for (let size = 2; size <= n; size *= 2) {
    const half = size / 2;
    const turn = (-2 * Math.PI) / size;
    for (let k = 0; k < half; k++) {
      const c = Math.cos(turn * k);
      const s = Math.sin(turn * k);
      for (let a = k; a < n; a += size) {
        const b = a + half;
        const x = re[b]! * c - im[b]! * s;
        const y = re[b]! * s + im[b]! * c;
        re[b] = re[a]! - x;
        im[b] = im[a]! - y;
        re[a] = re[a]! + x;
        im[a] = im[a]! + y;
      }
    }
  }
}

/**
 * How strong each frequency is over time: `rows` values for each of `columns`, the lowest frequency first, from 0 (at or below
 * `QUIETEST`) to 1 (at or above `LOUDEST`). `span` seconds fill all the columns; past the samples' end it is 0.
 */
export function spectrum(samples: Float32Array, rate: number, columns: number, rows: number, span: number): Float32Array {
  const out = new Float32Array(columns * rows);
  const window = Float64Array.from({ length: WINDOW }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / WINDOW));
  // A full-scale sine then has the size 1: the window halves it, and half of it is at the negative frequency.
  const scale = 4 / WINDOW;
  const bins = WINDOW / 2;
  const size = new Float64Array(bins + 1);
  const re = new Float64Array(WINDOW);
  const im = new Float64Array(WINDOW);
  const binAt = (height: number): number => (frequencyAt(height) * WINDOW) / rate;
  for (let c = 0; c < columns; c++) {
    const middle = Math.floor(((c + 0.5) / columns) * span * rate);
    if (middle >= samples.length) break;
    for (let i = 0; i < WINDOW; i++) {
      re[i] = (samples[middle - bins + i] ?? 0) * window[i]!;
      im[i] = 0;
    }
    transform(re, im);
    for (let b = 0; b <= bins; b++) size[b] = Math.hypot(re[b]!, im[b]!) * scale;
    for (let r = 0; r < rows; r++) {
      const from = binAt(r / rows);
      const to = binAt((r + 1) / rows);
      if (from >= bins) break;
      // Low rows are thinner than one bin, so they blend two; high rows cover many, and show the strongest.
      const low = Math.floor(from);
      let value = size[low]! + (size[low + 1]! - size[low]!) * (from - low);
      for (let b = low + 1; b <= Math.min(bins, to); b++) value = Math.max(value, size[b]!);
      const db = 20 * Math.log10(Math.max(1e-9, value));
      out[c * rows + r] = Math.min(1, Math.max(0, (db - QUIETEST) / (LOUDEST - QUIETEST)));
    }
  }
  return out;
}

/** Several channels as one, each times its gain. */
export function mix(channels: readonly Float32Array[], gains: readonly number[]): Float32Array {
  const out = new Float32Array(channels[0]?.length ?? 0);
  channels.forEach((channel, n) => {
    const gain = gains[n] ?? 1;
    if (gain !== 0) for (let i = 0; i < out.length; i++) out[i]! += channel[i]! * gain;
  });
  return out;
}
