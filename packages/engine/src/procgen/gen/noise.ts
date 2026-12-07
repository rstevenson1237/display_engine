// Value noise for generators (E7 design note 3.3). Only adds, multiplies, floors and Math.imul, so every JavaScript
// engine gives the same bits, in Node, in a page and in a worker.

/** A hash of a seed and two lattice coordinates to [0, 1). */
export function hash2(seed: number, x: number, y: number): number {
  let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(seed | 0, 0x9e3779b9);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

const fade = (t: number): number => t * t * t * (t * (t * 6 - 15) + 10);

/** Smooth value noise in [0, 1) at a point, with the lattice one unit apart. */
export function valueNoise(seed: number, x: number, y: number): number {
  const x0 = Math.floor(x), y0 = Math.floor(y);
  const fx = fade(x - x0), fy = fade(y - y0);
  const a = hash2(seed, x0, y0), b = hash2(seed, x0 + 1, y0);
  const c = hash2(seed, x0, y0 + 1), d = hash2(seed, x0 + 1, y0 + 1);
  const top = a + (b - a) * fx;
  const bottom = c + (d - c) * fx;
  return top + (bottom - top) * fy;
}

/**
 * Octaves of value noise, in [0, 1). Each octave has twice the frequency of the last and `roughness` times its
 * weight, and its own seed.
 */
export function fbm(seed: number, x: number, y: number, octaves: number, roughness: number): number {
  let sum = 0, weight = 1, total = 0, freq = 1;
  for (let i = 0; i < octaves; i++) {
    sum += valueNoise(seed + i * 1013, x * freq, y * freq) * weight;
    total += weight;
    weight *= roughness;
    freq *= 2;
  }
  return total > 0 ? sum / total : 0;
}
