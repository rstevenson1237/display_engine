/**
 * The maths the library may use (docs/handoff/image_tools-soundgen-S1-S3.md A.3). JavaScript promises exact results only for + - * / and a few `Math`
 * functions (floor, abs, min, max, round, imul), so sine, exponential, logarithm and square root are built here from those.
 * Every engine then computes the same samples. `bundle.test.ts` refuses any other `Math` function in the package.
 */
export const PI = Math.PI, TAU = 2 * Math.PI;
const LN2 = 0.6931471805599453, LN10 = 2.302585092994046;

/** Sine: folded into a quarter turn either side of zero, then its series to x^17 (error under 1e-13). */
export function sin(x: number): number {
  x -= TAU * Math.floor(x / TAU + 0.5);
  if (x > PI / 2) x = PI - x; else if (x < -PI / 2) x = -PI - x;
  const y = x * x;
  return x * (1 + y * (-1 / 6 + y * (1 / 120 + y * (-1 / 5040 + y * (1 / 362880 + y * (-1 / 39916800 + y * (1 / 6227020800 + y * (-1 / 1307674368000 + y / 355687428096000))))))));
}
export const cos = (x: number): number => sin(x + PI / 2);

/** e to the x: whole powers of two by doubling, the rest by its series. */
export function exp(x: number): number {
  if (x < -745) return 0;
  const n = Math.floor(x / LN2 + 0.5), r = x - n * LN2;
  let v = 1;
  for (let k = 13; k > 0; k--) v = 1 + (r / k) * v;
  for (let i = 0; i < n; i++) v *= 2;
  for (let i = 0; i > n; i--) v /= 2;
  return v;
}

/** The natural logarithm of a positive number: halved or doubled into 0.7 to 1.4, then the atanh series. */
export function ln(x: number): number {
  if (!(x > 0)) return -Infinity;
  let n = 0;
  while (x > 1.4) { x /= 2; n++; }
  while (x < 0.7) { x *= 2; n--; }
  const t = (x - 1) / (x + 1), y = t * t;
  let s = 0;
  for (let k = 23; k > 0; k -= 2) s = s * y + 1 / k;
  return 2 * t * s + n * LN2;
}

/** Square root, by Newton's method from a guess within a factor of two. */
export function sqrt(x: number): number {
  if (!(x > 0)) return 0;
  let g = 1;
  while (g * g < x) g *= 2;
  while (g * g > x * 4) g /= 2;
  for (let i = 0; i < 6; i++) g = (g + x / g) / 2;
  return g;
}

/** Decibels to a gain, and back. */
export const fromDb = (db: number): number => exp((db * LN10) / 20);
export const toDb = (gain: number): number => (gain > 0 ? (20 * ln(gain)) / LN10 : -Infinity);
/** Semitones to a ratio. */
export const semitones = (n: number): number => exp((n * LN2) / 12);
export const clamp = (x: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, x));
