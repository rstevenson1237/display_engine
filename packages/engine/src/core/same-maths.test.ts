// The same-in-every-engine angle maths (E13): close to Math's, and built only from exact operations.

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { Euler, Quaternion, Vector3 } from 'three';
import {
  rotateAxisAngle, sameAtan2, sameCos, sameHypot, sameSin, sameTan, setAxisAngle, setEulerYXZ, setYaw, wrapAngle,
} from './same-maths.ts';

describe('same maths', () => {
  it('agrees with Math to about 1e-15 over many turns', () => {
    let worst = 0;
    for (let i = -20000; i <= 20000; i++) {
      const a = i * 0.00137;
      worst = Math.max(worst, Math.abs(sameSin(a) - Math.sin(a)), Math.abs(sameCos(a) - Math.cos(a)));
      const y = Math.sin(i * 0.7) * (1 + (i % 13)), x = Math.cos(i * 0.3) * (1 + (i % 7));
      worst = Math.max(worst, Math.abs(sameAtan2(y, x) - Math.atan2(y, x)));
    }
    expect(worst).toBeLessThan(5e-15);
    expect(sameAtan2(0, 0)).toBe(0);
    expect(sameAtan2(1, 0)).toBe(Math.PI / 2);
    expect(sameAtan2(-1, 0)).toBe(-Math.PI / 2);
    expect(sameAtan2(0, -1)).toBe(Math.PI);
  });

  it('wraps angles into (-pi, pi] and turns quaternions about +y', () => {
    expect(wrapAngle(3 * Math.PI / 2)).toBeCloseTo(-Math.PI / 2, 14);
    expect(wrapAngle(-Math.PI)).toBeCloseTo(Math.PI, 14);
    expect(wrapAngle(0.5)).toBe(0.5);
    const q = setYaw(new Quaternion(), 1.234);
    const r = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), 1.234);
    expect(q.angleTo(r)).toBeLessThan(1e-12);
  });

  it('gives tan, hypot, axis turns and YXZ angles as three.js does, to the last few bits', () => {
    for (let i = -50; i <= 50; i++) {
      const a = i * 0.0617;
      expect(sameTan(a)).toBeCloseTo(Math.tan(a), 13);
      expect(sameHypot(a, 2 * a, 3)).toBeCloseTo(Math.hypot(a, 2 * a, 3), 14);
      const axis = new Vector3(Math.sin(i), 1, Math.cos(i * 3)).normalize();
      const q = setAxisAngle(new Quaternion(), axis, a * 3);
      expect(q.angleTo(new Quaternion().setFromAxisAngle(axis, a * 3))).toBeLessThan(1e-7);
      const v = rotateAxisAngle(new Vector3(1, 2, 3), axis, a);
      expect(v.distanceTo(new Vector3(1, 2, 3).applyAxisAngle(axis, a))).toBeLessThan(1e-13);
      const e = setEulerYXZ(new Quaternion(), a, a * 2, -a / 2);
      const f = new Quaternion().setFromEuler(new Euler(a, a * 2, -a / 2, 'YXZ'));
      for (const k of ['x', 'y', 'z', 'w'] as const) expect(e[k]).toBeCloseTo(f[k], 14);
    }
  });

  it('uses no inexact Math function', () => {
    const source = readFileSync(new URL('./same-maths.ts', import.meta.url), 'utf8').replace(/\/\/.*$/gm, '');
    const used = new Set([...source.matchAll(/Math\.(\w+)/g)].map((m) => m[1]));
    // atan2 only for zeros and infinities, whose results the standard fixes.
    expect([...used].sort()).toEqual(['PI', 'abs', 'atan2', 'floor', 'round', 'sqrt']);
  });
});
