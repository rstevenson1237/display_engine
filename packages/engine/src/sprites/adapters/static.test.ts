// A5 (docs/BREADTH3D.md §5.6): `staticModel` shows one level of detail of a static .glb by the camera's distance, as
// `riggedModel` does, and `modelSocket` finds a socket's node. The loader is a stand-in returning what GLTFLoader gives
// (the node tree and the file's extras as userData).
import { Group, Object3D, PerspectiveCamera } from 'three';
import { describe, expect, test } from 'vitest';
import { modelSocket, staticModel, type StaticInfo } from './three.ts';

function fake(levels: number) {
  const scene = new Group(), root = new Object3D();
  root.name = 'cask'; scene.add(root);
  const lods: NonNullable<StaticInfo['lods']> = [];
  for (let i = 0; i < levels; i++) { const o = new Object3D(); o.name = `cask_LOD${i}`; root.add(o); lods.push({ name: o.name, triangles: 1000 >> (2 * i), budget: 1000 >> (2 * i), texelsPerUnit: 4, distance: [0, 3.6, 10.8][i]! }); }
  const socket = new Object3D(); socket.name = 'socket_top'; root.add(socket);
  const info: StaticInfo = { budget: 1000, triangles: 1000, metresPerUnit: 0.075, ...(levels > 1 && { lods }), game: { collision: { shape: 'cylinder', radius: 0.3, height: 0.9, centre: [0, 0.45, 0] }, sockets: [{ name: 'top', parent: null }] } };
  return { scene, root, loader: { loadAsync: async () => ({ scene, userData: { artgen: info } }) } };
}

describe('staticModel', () => {
  test('shows the level for the camera\'s distance, nearest first', async () => {
    const { root, loader } = fake(3), m = await staticModel(loader, 'cask.mesh.glb'), cam = new PerspectiveCamera();
    expect(m.object).toBe(root);
    expect(m.lods.map(l => l.object.name)).toEqual(['cask_LOD0', 'cask_LOD1', 'cask_LOD2']);
    expect(m.lods.map(l => l.object.visible)).toEqual([true, false, false]);
    const at = (d: number) => { cam.position.set(0, 0, d); cam.updateMatrixWorld(); m.update(cam); return m.lod; };
    expect([at(1), at(5), at(50), at(2)]).toEqual([0, 1, 2, 0]);
    expect(m.lods.map(l => l.object.visible)).toEqual([true, false, false]);
    // scaled down, it switches sooner: the distances are the file's metres
    root.scale.setScalar(0.5); root.updateMatrixWorld();
    expect(at(2)).toBe(1);
    expect(m.info.game?.collision.shape).toBe('cylinder');
  });

  test('a one-level model is its own only level; a socket is found by name', async () => {
    const { root, loader } = fake(1), m = await staticModel(loader, 'cask.mesh.glb');
    expect(m.lods).toHaveLength(1);
    expect(m.lods[0]!.object).toBe(root);
    expect(m.update(new PerspectiveCamera()).lod).toBe(0);
    expect(modelSocket(m.object, 'top')?.name).toBe('socket_top');
    expect(modelSocket(m.object, 'hand')).toBeUndefined();
    await expect(staticModel({ loadAsync: async () => ({ scene: new Group(), userData: {} }) }, 'x.glb')).rejects.toThrow(/not a model from artgen mesh/);
  });
});
