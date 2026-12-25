import { describe, expect, it } from 'vitest';
import { Object3D, OrthographicCamera, PerspectiveCamera, Vector3 } from 'three';
import { billboardAngle } from '../sprites/adapters/three.ts';
import { facingAngle } from './views.ts';

const at = (x: number, z: number): Object3D => { const o = new Object3D(); o.position.set(x, 0, z); return o; };

describe('a sprite\'s facing', () => {
  it('is the same all over the screen with no perspective, and matches a perspective camera straight ahead', () => {
    const flat = new OrthographicCamera(), deep = new PerspectiveCamera();
    for (const camera of [flat, deep]) { camera.position.set(6, 5, 6); camera.lookAt(0, 0, 0); camera.updateMatrixWorld(); }
    for (const heading of [0, 0.7, 2.5, -1.9]) {
      const ahead = facingAngle(heading, at(0, 0), flat);
      expect(ahead).toBeCloseTo(facingAngle(heading, at(0, 0), deep), 9);
      expect(facingAngle(heading, at(4, -3), flat)).toBeCloseTo(ahead, 9);
      expect(facingAngle(heading, at(4, -3), deep)).toBe(billboardAngle(heading, at(4, -3), deep));
    }
  });

  it('takes the top of the screen as ahead from straight above', () => {
    const down = new OrthographicCamera();
    down.position.set(0, 9, 0);
    down.up = new Vector3(0, 0, -1);
    down.lookAt(0, 0, 0);
    down.updateMatrixWorld();
    // An entity that faces +z, down the screen, shows its front, as it would to a camera in front of it.
    const front = new PerspectiveCamera();
    front.position.set(0, 1, 9);
    front.updateMatrixWorld();
    for (const heading of [0, Math.PI / 2, 2]) {
      expect(facingAngle(heading, at(3, -2), down)).toBeCloseTo(billboardAngle(heading, at(0, 0), front), 9);
    }
  });
});
