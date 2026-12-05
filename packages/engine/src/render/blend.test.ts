import { describe, expect, it } from 'vitest';
import { Object3D, Quaternion, Vector3 } from 'three';
import { createSim, Transform } from '../core/index.ts';
import { Blender } from './blend.ts';

describe('blending between ticks (test 6)', () => {
  it('draws the midpoint and the half rotation half way between two ticks', () => {
    const sim = createSim({ seed: 1 });
    const w = sim.world;
    const e = w.spawn(Transform);
    const blend = new Blender(2);
    blend.capture(w, [e]);
    const tr = w.get(e, Transform)!;
    tr.position.set(1, 0, 0);
    tr.rotation.setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 2);
    blend.capture(w, [e]);
    const o = new Object3D();
    blend.place(w, e, o, 0.5);
    expect(o.position.x).toBeCloseTo(0.5);
    const half = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 4);
    expect(o.quaternion.angleTo(half)).toBeCloseTo(0);
    blend.place(w, e, o, 1);
    expect(o.position.x).toBeCloseTo(1);
  });

  it('snaps a move longer than the snap distance', () => {
    const sim = createSim({ seed: 1 });
    const w = sim.world;
    const e = w.spawn(Transform);
    const blend = new Blender(2);
    blend.capture(w, [e]);
    w.get(e, Transform)!.position.set(10, 0, 0);
    blend.capture(w, [e]);
    const o = new Object3D();
    blend.place(w, e, o, 0.1);
    expect(o.position.x).toBe(10);
  });

  it('places a new entity at its current transform, and forgets pruned entities', () => {
    const sim = createSim({ seed: 1 });
    const w = sim.world;
    const e = w.spawn(Transform.with({ position: new Vector3(3, 1, 2) }));
    const blend = new Blender();
    const o = new Object3D();
    blend.place(w, e, o, 0.3);
    expect(o.position.toArray()).toEqual([3, 1, 2]);
    blend.prune(() => false);
    expect(blend.size).toBe(0);
  });
});
