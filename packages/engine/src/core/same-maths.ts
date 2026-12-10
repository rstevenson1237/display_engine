// Angle maths that gives the same bits in every JavaScript engine (E13). `Math.sin`, `Math.cos`, `Math.atan2`,
// `Math.acos` and `Math.exp` are not exact, and Node 22 and current Chromium round some results differently: a
// recording made in the browser then replays to a different state in Node. These use only +, -, *, / and comparisons,
// which IEEE 754 makes exact everywhere, with fdlibm's coefficients. They are accurate to about 1e-15. Simulation code
// that turns an angle into a position or a rotation, or a direction into an angle, uses them.

import { Quaternion, type Vector3 } from 'three';

const PIO2_HI = 1.57079632673412561417e+00;
const PIO2_LO = 6.07710050650619224932e-11;
const INV_PIO2 = 6.36619772367581382433e-01;

/** sin on [-π/4, π/4] (fdlibm's __kernel_sin, without the tail). */
function kernelSin(x: number): number {
  const z = x * x;
  const r = 8.33333333332248946124e-03 + z * (-1.98412698298579493134e-04 + z * (2.75573137070700676789e-06
    + z * (-2.50507602534068634195e-08 + z * 1.58969099521155010221e-10)));
  return x + x * z * (-1.66666666666666324348e-01 + z * r);
}

/** cos on [-π/4, π/4] (fdlibm's __kernel_cos, without the tail). */
function kernelCos(x: number): number {
  const z = x * x;
  const r = z * (4.16666666666666019037e-02 + z * (-1.38888888888741095749e-03 + z * (2.48015872894767294178e-05
    + z * (-2.75573143513906633035e-07 + z * (2.08757232129817482790e-09 + z * -1.13596475577881948265e-11)))));
  return 1 - 0.5 * z + z * r;
}

/** Splits x into a quarter turn count n (mod 4) and the rest in [-π/4, π/4]. Exact enough for |x| below about 1e6. */
function reduce(x: number): [number, number] {
  const n = Math.round(x * INV_PIO2);
  const r = (x - n * PIO2_HI) - n * PIO2_LO;
  return [((n % 4) + 4) % 4, r];
}

/** The sine of x radians, the same in every engine. */
export function sameSin(x: number): number {
  if (!Number.isFinite(x)) return Number.NaN;
  const [q, r] = reduce(x);
  switch (q) {
    case 0: return kernelSin(r);
    case 1: return kernelCos(r);
    case 2: return -kernelSin(r);
    default: return -kernelCos(r);
  }
}

/** The cosine of x radians, the same in every engine. */
export function sameCos(x: number): number {
  if (!Number.isFinite(x)) return Number.NaN;
  const [q, r] = reduce(x);
  switch (q) {
    case 0: return kernelCos(r);
    case 1: return -kernelSin(r);
    case 2: return -kernelCos(r);
    default: return kernelSin(r);
  }
}

const ATAN_HI = [4.63647609000806093515e-01, 7.85398163397448278999e-01, 9.82793723247329054082e-01,
  1.57079632679489655800e+00];
const ATAN_LO = [2.26987774529616870924e-17, 3.06161699786838301793e-17, 1.39033110312309984516e-17,
  6.12323399573676603587e-17];
const AT = [3.33333333333329318027e-01, -1.99999999998764832476e-01, 1.42857142725034663711e-01,
  -1.11111104054623557880e-01, 9.09088713343650656196e-02, -7.69187620504482999495e-02, 6.66107313738753120669e-02,
  -5.83357013379057348645e-02, 4.97687799461593236017e-02, -3.65315727442169155270e-02, 1.62858201153657823623e-02];

/** The arctangent of x (fdlibm's atan). */
function sameAtan(x: number): number {
  if (Number.isNaN(x)) return x;
  const negative = x < 0;
  let a = Math.abs(x);
  let id = -1;
  if (a >= 0.4375) {
    if (a < 1.1875) {
      if (a < 0.6875) { id = 0; a = (2 * a - 1) / (2 + a); } else { id = 1; a = (a - 1) / (a + 1); }
    } else if (a < 2.4375) {
      id = 2; a = (a - 1.5) / (1 + 1.5 * a);
    } else {
      id = 3; a = -1 / a;
    }
  }
  const z = a * a;
  const w = z * z;
  const s1 = z * (AT[0]! + w * (AT[2]! + w * (AT[4]! + w * (AT[6]! + w * (AT[8]! + w * AT[10]!)))));
  const s2 = w * (AT[1]! + w * (AT[3]! + w * (AT[5]! + w * (AT[7]! + w * AT[9]!))));
  const result = id < 0 ? a - a * (s1 + s2) : ATAN_HI[id]! - ((a * (s1 + s2) - ATAN_LO[id]!) - a);
  return negative ? -result : result;
}

/** The angle of the point (x, y) from the x axis, in (-π, π], the same in every engine. Same argument order as Math.atan2. */
export function sameAtan2(y: number, x: number): number {
  if (Number.isNaN(x) || Number.isNaN(y)) return Number.NaN;
  // Zeros and infinities: the standard fixes these results (0, π/2, π and their signs), so every engine agrees.
  if (x === 0 || y === 0 || !Number.isFinite(x) || !Number.isFinite(y)) return Math.atan2(y, x);
  const a = sameAtan(y / x);
  if (x > 0) return a;
  return y > 0 ? a + Math.PI : a - Math.PI;
}

/** An angle brought into (-π, π], by arithmetic only. */
export function wrapAngle(a: number): number {
  const turn = 2 * Math.PI;
  let r = a - turn * Math.floor(a / turn);
  if (r > Math.PI) r -= turn;
  return r;
}

/** Sets a quaternion to a turn of `angle` radians about +y, the same in every engine. Returns it. */
export function setYaw(q: Quaternion, angle: number): Quaternion {
  return q.set(0, sameSin(angle / 2), 0, sameCos(angle / 2));
}

/** The tangent of x radians, the same in every engine. */
export function sameTan(x: number): number {
  return sameSin(x) / sameCos(x);
}

/** The length of (x, y) or (x, y, z) from `Math.sqrt`, which IEEE 754 makes exact, in place of the inexact hypot. */
export function sameHypot(x: number, y: number, z = 0): number {
  return Math.sqrt(x * x + y * y + z * z);
}

/** Sets a quaternion to a turn of `angle` radians about a unit `axis`, the same in every engine. Returns it. */
export function setAxisAngle(q: Quaternion, axis: { x: number; y: number; z: number }, angle: number): Quaternion {
  const s = sameSin(angle / 2);
  return q.set(axis.x * s, axis.y * s, axis.z * s, sameCos(angle / 2));
}

const TURN = new Quaternion();

/** Turns a vector `angle` radians about a unit `axis`, the same in every engine. Returns it. */
export function rotateAxisAngle(v: Vector3, axis: { x: number; y: number; z: number }, angle: number): Vector3 {
  return v.applyQuaternion(setAxisAngle(TURN, axis, angle));
}

/**
 * Sets a quaternion from angles in radians applied y, then x, then z (three.js's Euler order 'YXZ', as `t.rot` and
 * KDL rotations use), the same in every engine. Returns it.
 */
export function setEulerYXZ(q: Quaternion, x: number, y: number, z: number): Quaternion {
  const c1 = sameCos(x / 2), c2 = sameCos(y / 2), c3 = sameCos(z / 2);
  const s1 = sameSin(x / 2), s2 = sameSin(y / 2), s3 = sameSin(z / 2);
  return q.set(
    s1 * c2 * c3 + c1 * s2 * s3,
    c1 * s2 * c3 - s1 * c2 * s3,
    c1 * c2 * s3 - s1 * s2 * c3,
    c1 * c2 * c3 + s1 * s2 * s3,
  );
}
