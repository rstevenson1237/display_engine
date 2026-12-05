// Camera shake (docs/design/E4-input-and-cameras.md section 3.2). Trauma from 0 to 1 decays over time; the shake is
// trauma squared times smooth noise made of summed sines of accumulated frame time. No clock and no random numbers,
// so the same steps give the same shake.

import { Euler, Quaternion, Vector3 } from 'three';
import { type CameraPose } from './rigs.ts';

export interface ShakeSettings {
  /** Radians of turn at full trauma. */
  shakeAngle: number;
  /** Metres of offset at full trauma. */
  shakeOffset: number;
  shakeFrequency: number;
  /** Trauma lost per second. */
  shakeDecay: number;
}

/** Smooth noise from -1 to 1, a different curve for each channel. */
export function noise(channel: number, x: number): number {
  return Math.sin(x + channel * 1.7) * 0.5 + Math.sin(x * 2.3 + channel * 3.1) * 0.3
    + Math.sin(x * 4.7 + channel * 5.3) * 0.2;
}

const euler = new Euler(0, 0, 0, 'YXZ');
const turn = new Quaternion();
const offset = new Vector3();

export class Shake {
  trauma = 0;
  time = 0;

  add(amount: number): void {
    this.trauma = Math.min(1, Math.max(0, this.trauma + amount));
  }

  step(dt: number, settings: ShakeSettings): void {
    this.time += dt;
    this.trauma = Math.max(0, this.trauma - settings.shakeDecay * dt);
  }

  /** Adds the shake to a pose, scaled by `scale` (0 for reduced motion). */
  apply(pose: CameraPose, settings: ShakeSettings, scale = 1): void {
    const amount = this.trauma * this.trauma * scale;
    if (amount === 0) return;
    const x = this.time * settings.shakeFrequency * Math.PI * 2;
    const a = settings.shakeAngle * amount;
    euler.set(a * noise(0, x), a * noise(1, x), a * 0.5 * noise(2, x), 'YXZ');
    pose.rotation.multiply(turn.setFromEuler(euler));
    const o = settings.shakeOffset * amount;
    offset.set(o * noise(3, x), o * noise(4, x), 0).applyQuaternion(pose.rotation);
    pose.position.add(offset);
  }
}
