// A4a: `articulatedModel` turns a part's node as an engine aims a turret (clamped to the joint's limits, held over the
// clip playing), plays the clips by state and shows one level of detail by distance. The loader is a stand-in returning
// what GLTFLoader gives (the node tree, the animations, the file's extras as userData).
import { AnimationClip, Group, Object3D, PerspectiveCamera, QuaternionKeyframeTrack, Quaternion, Vector3 } from 'three';
import { describe, expect, test } from 'vitest';
import { articulatedModel, type ArticulatedInfo } from './three.ts';

function fake() {
  const scene = new Group(), hull = new Object3D(), turret = new Object3D(), barrel = new Object3D();
  hull.name = 'hull'; turret.name = 'turret'; barrel.name = 'barrel';
  hull.position.set(0, 0.4, 0); turret.position.set(0, 0.75, 0); barrel.position.set(0, 0.3, 0.6);
  scene.add(hull); hull.add(turret); turret.add(barrel);
  for (const [p, n] of [[hull, 'hull'], [turret, 'turret'], [barrel, 'barrel']] as const) for (const l of [0, 1]) { const o = new Object3D(); o.name = `${n}_LOD${l}`; p.add(o); }
  const q = (deg: number) => new Quaternion().setFromAxisAngle(new Vector3(-1, 0, 0), (deg * Math.PI) / 180).toArray();
  const attack = new AnimationClip('attack', 0.5, [new QuaternionKeyframeTrack('barrel.quaternion', [0, 0.25, 0.5], [...q(0), ...q(15), ...q(0)])]);
  const info: ArticulatedInfo = {
    form: 'articulated', metresPerUnit: 0.25,
    parts: [
      { name: 'hull', parent: null, kind: 'fixed', axis: [0, 1, 0], limits: null, radius: null, pivot: [0, 0.4, 0] },
      { name: 'turret', parent: 'hull', kind: 'yaw', axis: [0, -1, 0], limits: null, radius: null, pivot: [0, 1.15, 0] },
      { name: 'barrel', parent: 'turret', kind: 'pitch', axis: [-1, 0, 0], limits: [-10, 20], radius: null, pivot: [0, 1.45, 0.6] },
    ],
    lods: [{ name: '_LOD0', triangles: 2500, budget: 3000, distance: 0 }, { name: '_LOD1', triangles: 700, budget: 750, distance: 10 }],
    clips: { attack: { duration: 0.5, loop: false, keys: 16 } },
  };
  return { scene, turret, barrel, loader: { loadAsync: async () => ({ scene, animations: [attack], userData: { artgen: info } }) } };
}

const deg = (q: Quaternion) => 2 * Math.acos(Math.min(1, Math.abs(q.w))) * (180 / Math.PI);

describe('articulatedModel', () => {
  test('set turns a joint about its listed axis, clamped to its limits, and holds it over the clip', async () => {
    const { turret, barrel, loader } = fake(), m = await articulatedModel(loader, 'tank.parts.glb');
    expect(Object.keys(m.parts)).toEqual(['hull', 'turret', 'barrel']);
    expect(m.state).toBe('attack');
    // yaw +90 about −y (glTF's frame of the model's +z): forward (+z) turns to −x
    expect(m.set('turret', 90)).toBe(90);
    const f = new Vector3(0, 0, 1).applyQuaternion(turret.quaternion);
    expect(f.x).toBeCloseTo(-1, 6); expect(f.z).toBeCloseTo(0, 6);
    expect(m.set('barrel', 45)).toBe(20);
    expect(m.set('barrel', -45)).toBe(-10);
    expect(() => m.set('tail', 1)).toThrow(/no joint tail/);
    // the clip moves the barrel, but the held value wins
    m.update(250);
    expect(deg(barrel.quaternion)).toBeCloseTo(10, 4);
    // released mid-clip, the clip moves it again
    m.release('barrel');
    expect(deg(barrel.quaternion)).toBeCloseTo(15, 1);
    m.play('attack', { restart: true, fade: 0 }).update(125);
    expect(deg(barrel.quaternion)).toBeCloseTo(7.5, 1);
    m.update(125);
    expect(deg(barrel.quaternion)).toBeCloseTo(15, 1);
    m.update(400);
    expect(m.done).toBe(true);
  });

  test('a slide moves the node along its axis from rest; the level of detail follows the distance', async () => {
    const { scene, loader } = fake(), barrel = scene.getObjectByName('barrel')!, rest = barrel.position.clone();
    const g = await loader.loadAsync();
    g.userData.artgen.parts[2] = { ...g.userData.artgen.parts[2]!, kind: 'slide', axis: [0, 0, -1], limits: [0, 0.2] };
    const m = await articulatedModel({ loadAsync: async () => g }, 'tank.parts.glb', { state: 'attack' });
    expect(m.set('barrel', 0.5)).toBe(0.2);
    expect(barrel.position.z).toBeCloseTo(rest.z - 0.2, 9);
    const cam = new PerspectiveCamera();
    m.update(0, cam);
    expect(m.lod).toBe(0);
    expect(m.lods[1]!.objects.map(o => o.visible)).toEqual([false, false, false]);
    cam.position.set(0, 0, 20); cam.updateMatrixWorld();
    m.update(0, cam);
    expect(m.lod).toBe(1);
    expect(m.lods[0]!.objects.every(o => !o.visible) && m.lods[1]!.objects.every(o => o.visible)).toBe(true);
  });

  test('refuses a file that is not an articulated model', async () => {
    await expect(articulatedModel({ loadAsync: async () => ({ scene: new Group(), animations: [], userData: {} }) }, 'x.glb')).rejects.toThrow(/not an articulated model/);
  });
});
