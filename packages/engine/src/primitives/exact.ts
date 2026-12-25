/**
 * Maths that gives the same bits in every JavaScript engine (#118). The language promises exact results for `+ - * /`, and
 * engines round `Math.sqrt` correctly, but `Math.sin`, `atan2`, `pow` and the rest may differ in their last digits, which can move a value
 * across a threshold and so change a generated map. These are built only from the exact operations. The terrain, dungeon and tile
 * map generators use nothing else; `exact.test.ts` there refuses the `Math` versions.
 *
 * The method and constants are fdlibm's, which V8 follows as well, so most results equal Node's to the last bit:
 *
 * @license fdlibm: Copyright (C) 1993 by Sun Microsystems, Inc. All rights reserved. Developed at SunSoft, a Sun Microsystems,
 * Inc. business. Permission to use, copy, modify, and distribute this software is freely granted, provided that this notice is
 * preserved.
 */

const PIO2_HI = 1.57079632673412561417, PIO2_LO = 6.07710050650619224932e-11;
const LN2_HI = 6.93147180369123816490e-1, LN2_LO = 1.90821492927058770002e-10;

/** Sine of `x + y` within an eighth of a turn of zero, `y` being the tail of `x`. */
function sinNear(x: number, y: number): number {
  const z = x * x, v = z * x;
  const r = 8.33333333332248946124e-3 + z * (-1.98412698298579493134e-4 + z * (2.75573137070700676789e-6 + z * (-2.50507602534068634195e-8 + z * 1.58969099521155010221e-10)));
  return x - ((z * (0.5 * y - v * r) - y) - v * -1.66666666666666324348e-1);
}

/** Cosine of `x + y`, on the same terms. */
function cosNear(x: number, y: number): number {
  const z = x * x;
  const r = z * (4.16666666666666019037e-2 + z * (-1.38888888888741095749e-3 + z * (2.48015872894767294178e-5 + z * (-2.75573143513906633035e-7 + z * (2.08757232129817482790e-9 + z * -1.13596475577881948265e-11)))));
  const half = 0.5 * z, w = 1 - half;
  return w + (((1 - w) - half) + (z * r - x * y));
}

/** Sine (`quarter` 0) or cosine (`quarter` 1): the angle folded to an eighth of a turn either side of a quarter turn. */
function wave(x: number, quarter: number): number {
  const n = Math.floor(x / (Math.PI / 2) + 0.5), r = x - n * PIO2_HI, w = n * PIO2_LO, a = r - w, b = (r - a) - w;
  const q = n + quarter, k = q - 4 * Math.floor(q / 4);
  return k === 0 ? sinNear(a, b) : k === 1 ? cosNear(a, b) : k === 2 ? -sinNear(a, b) : -cosNear(a, b);
}

export const sin = (x: number): number => (x === 0 ? x : wave(x, 0));
export const cos = (x: number): number => wave(x, 1);

const ATAN = [
  3.33333333333329318027e-1, -1.99999999998764832476e-1, 1.42857142725034663711e-1, -1.11111104054623557880e-1, 9.09088713343650656196e-2, -7.69187620504482999495e-2,
  6.66107313738753120669e-2, -5.83357013379057348645e-2, 4.97687799461593236017e-2, -3.65315727442169155270e-2, 1.62858201153657823623e-2,
];

/** Arctangent. */
export function atan(x: number): number {
  const a = Math.abs(x);
  let t = a, hi = 0, lo = 0;
  if (a >= 2.4375) { t = -1 / a; hi = 1.57079632679489655800; lo = 6.12323399573676603587e-17; }
  else if (a >= 1.1875) { t = (a - 1.5) / (1 + 1.5 * a); hi = 9.82793723247329054082e-1; lo = 1.39033110312309984516e-17; }
  else if (a >= 0.6875) { t = (a - 1) / (a + 1); hi = 7.85398163397448278999e-1; lo = 3.06161699786838301793e-17; }
  else if (a >= 0.4375) { t = (2 * a - 1) / (2 + a); hi = 4.63647609000806093515e-1; lo = 2.26987774529616870924e-17; }
  const z = t * t, w = z * z;
  const s1 = z * (ATAN[0]! + w * (ATAN[2]! + w * (ATAN[4]! + w * (ATAN[6]! + w * (ATAN[8]! + w * ATAN[10]!)))));
  const s2 = w * (ATAN[1]! + w * (ATAN[3]! + w * (ATAN[5]! + w * (ATAN[7]! + w * ATAN[9]!))));
  if (!hi) return x - x * (s1 + s2);
  const v = hi - ((t * (s1 + s2) - lo) - t);
  return x < 0 ? -v : v;
}

/** The angle of the point (x, y), as `Math.atan2`. */
export function atan2(y: number, x: number): number {
  const PI_LO = 1.2246467991473531772e-16, down = y < 0 || Object.is(y, -0);
  if (y === 0) return x < 0 || Object.is(x, -0) ? (down ? -Math.PI : Math.PI) : y;
  if (x === 0) return down ? -Math.PI / 2 : Math.PI / 2;
  const v = atan(Math.abs(y / x));
  if (x > 0) return down ? -v : v;
  return down ? (v - PI_LO) - Math.PI : Math.PI - (v - PI_LO);
}

/** The angle whose cosine is `x` (-1 to 1). */
export const acos = (x: number): number => atan2(Math.sqrt((1 - x) * (1 + x)), x);

/** e to the x. */
export function exp(x: number): number {
  if (x > 709.782712893384) return Infinity;
  if (x < -745.1332191019411) return 0;
  const k = Math.abs(x) > 0.5 * Math.LN2 ? Math.floor(x / Math.LN2 + 0.5) : 0, hi = x - k * LN2_HI, lo = k * LN2_LO, r = hi - lo, t = r * r;
  const c = r - t * (1.66666666666666019037e-1 + t * (-2.77777777770155933842e-3 + t * (6.61375632143793436117e-5 + t * (-1.65339022054652515390e-6 + t * 4.13813679705723846039e-8))));
  let v = k ? 1 - ((lo - (r * c) / (2 - c)) - hi) : 1 - ((r * c) / (c - 2) - r);
  for (let i = 0; i < k; i++) v *= 2;
  for (let i = 0; i > k; i--) v /= 2;
  return v;
}

/** The natural logarithm. */
export function log(x: number): number {
  if (!(x > 0)) return x === 0 ? -Infinity : NaN;
  if (x === Infinity) return x;
  let k = 0;
  while (x >= Math.SQRT2) { x /= 2; k++; }
  while (x < Math.SQRT1_2) { x *= 2; k--; }
  const f = x - 1, s = f / (2 + f), z = s * s, w = z * z, half = 0.5 * f * f;
  const r = w * (3.999999999940941908e-1 + w * (2.222219843214978396e-1 + w * 1.531383769920937332e-1))
    + z * (6.666666666666735130e-1 + w * (2.857142874366239149e-1 + w * (1.818357216161805012e-1 + w * 1.479819860511658591e-1)));
  return k * LN2_HI - ((half - (s * (half + r) + k * LN2_LO)) - f);
}

/** `x` to the power `y`, for `x` of 0 or more, or any `x` when `y` is a whole number: a whole power by multiplying. */
export function pow(x: number, y: number): number {
  if (Number.isInteger(y) && Math.abs(y) <= 64) {
    let v = 1;
    for (let i = Math.abs(y); i > 0; i--) v *= x;
    return y < 0 ? 1 / v : v;
  }
  return x === 0 ? (y > 0 ? 0 : Infinity) : exp(y * log(x));
}

/** The length of (x, y): scaled and summed as V8's `Math.hypot`, so the bits are Node's. */
export function hypot(x: number, y: number): number {
  const a = Math.abs(x), b = Math.abs(y), max = a > b ? a : b;
  if (max === 0) return 0;
  if (max === Infinity) return max;
  const p = (a / max) * (a / max), q = b / max, sum = p + q * q;
  return Math.sqrt(sum) * max;
}
