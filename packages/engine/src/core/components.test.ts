import { describe, expect, it } from 'vitest';
import { Matrix4, Quaternion, Vector3 } from 'three';
import { createSim } from './sim.ts';
import { Parent, Transform, worldTransform } from './components.ts';

describe('core components', () => {
  it('compose a world transform through parents', () => {
    const { world } = createSim();
    const root = world.spawn(Transform.with({
      position: new Vector3(10, 0, 0),
      rotation: new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 2),
    }));
    const child = world.spawn(Transform.with({ position: new Vector3(0, 0, 1) }), Parent.with({ entity: root }));
    const p = new Vector3().setFromMatrixPosition(worldTransform(world, child));
    expect(p.x).toBeCloseTo(11);
    expect(p.z).toBeCloseTo(0);
    expect(worldTransform(world, 0).equals(new Matrix4())).toBe(true);
  });

  it('give Transform a unit scale and make every field state', () => {
    expect(Transform.create().scale).toEqual(new Vector3(1, 1, 1));
    expect(Object.values(Transform.schema).every((f) => f.isState)).toBe(true);
  });
});
