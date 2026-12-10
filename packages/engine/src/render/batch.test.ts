// Batches in Node (docs/design/E16-effects-and-performance.md section 5): an instance follows its anchor, hides with it
// or any parent, carries its palette row, and the batch goes with its last slot. No graphics card is needed: only the
// instance buffers are checked.

import { describe, expect, it } from 'vitest';
import { BoxGeometry, InstancedMesh, Matrix4, MeshBasicMaterial, Object3D, Scene, Vector3 } from 'three';
import { Batches } from './batch.ts';

const setup = () => {
  const scene = new Scene();
  const batches = new Batches(scene);
  const geometry = new BoxGeometry(1, 1, 1);
  const material = new MeshBasicMaterial();
  const mesh = (): InstancedMesh | undefined => scene.children.find((o) => (o as InstancedMesh).isInstancedMesh) as
    InstancedMesh | undefined;
  const root = (x: number): Object3D => {
    const r = new Object3D();
    r.position.set(x, 0, 0);
    const anchor = new Object3D();
    r.add(anchor);
    scene.add(r);
    return anchor;
  };
  return { scene, batches, geometry, material, mesh, root };
};

describe('batches', () => {
  it('draw every shown anchor as one instance at its place, with its row', () => {
    const { scene, batches, geometry, material, mesh, root } = setup();
    const slots = [0, 1, 2].map((x) => batches.slot(root(x), geometry, material));
    slots[2]!.row = 1;
    scene.updateMatrixWorld();
    batches.flush();
    expect(batches.stats()).toEqual({ batches: 1, instances: 3 });
    const m = mesh()!;
    expect(m.count).toBe(3);
    const at = new Matrix4();
    m.getMatrixAt(2, at);
    expect(new Vector3().setFromMatrixPosition(at).x).toBe(2);
    expect(m.geometry.getAttribute('paletteRow').getX(2)).toBe(1);
    // The batch shares the source's buffers rather than copying them.
    expect(m.geometry.getAttribute('position')).toBe(geometry.getAttribute('position'));
  });

  it('leave out an anchor that is hidden, or whose parent is, or that left the scene', () => {
    const { scene, batches, geometry, material, root } = setup();
    const a = root(0), b = root(1), c = root(2);
    for (const anchor of [a, b, c]) batches.slot(anchor, geometry, material);
    a.visible = false;
    b.parent!.visible = false;
    scene.remove(c.parent!);
    scene.updateMatrixWorld();
    batches.flush();
    expect(batches.stats().instances).toBe(0);
    b.parent!.visible = true;
    batches.flush();
    expect(batches.stats().instances).toBe(1);
  });

  it('grow past their first room, and go with their last slot', () => {
    const { scene, batches, geometry, material, mesh, root } = setup();
    const slots = Array.from({ length: 40 }, (_, i) => batches.slot(root(i), geometry, material));
    scene.updateMatrixWorld();
    batches.flush();
    expect(mesh()!.count).toBe(40);
    // A second material is a second batch.
    const other = batches.slot(root(0), geometry, new MeshBasicMaterial());
    batches.flush();
    expect(batches.stats()).toEqual({ batches: 2, instances: 41 });
    for (const s of slots) s.release();
    other.release();
    expect(batches.stats().batches).toBe(0);
    expect(mesh()).toBeUndefined();
    // The source geometry keeps its buffers.
    expect(geometry.getAttribute('position')).toBeDefined();
  });
});
