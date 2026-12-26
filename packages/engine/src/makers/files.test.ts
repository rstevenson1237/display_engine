// What makers write, read back as the game reads it (docs/design/E27-asset-contracts.md section 6): a model through three.js's own loader, and
// a pack of sprites through its manifest.

import { type AnimationClip, Bone, Color, type Group, type Mesh, type MeshStandardMaterial, SkinnedMesh, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { describe, expect, it } from 'vitest';
import { modelFacts, modelFile, packSprites, type MadeModel, type MadeSprite } from './index.ts';

const TURNED = [0, 0, Math.SQRT1_2, Math.SQRT1_2];
/** A flag on a pole: two surfaces, a skinned part, a moved and a turned bone, and a socket on it. */
const flag: MadeModel = {
  bones: [{ name: 'pole', at: [0, 0, 0] }, { name: 'cloth', parent: 'pole', at: [0, 1, 0] }],
  surfaces: { steel: { rough: 0.25, metal: 1, glow: 0x204060 } },
  parts: [
    { positions: [0, 0, 0, 0.1, 0, 0, 0, 1, 0], triangles: [0, 1, 2], color: 0x808080, bone: 'pole' },
    {
      positions: [0, 1, 0, 1, 1, 0, 0, 2, 0, 1, 2, 0], triangles: [0, 1, 2, 1, 3, 2], normals: [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1],
      color: [0xff0000, 0x00ff00, 0x0000ff, 0xffffff], surface: 'steel', skin: { bones: ['pole', 'cloth'], weights: [1, 0, 0.25, 0.75, 0.5, 0.5, 0, 1] },
    },
  ],
  clips: {
    idle: { duration: 2, loop: true, tracks: [{ bone: 'cloth', what: 'turn', times: [0, 1], values: [0, 0, 0, 1, ...TURNED] }] },
    hurt: { duration: 0.5, loop: false, tracks: [{ bone: 'cloth', what: 'move', times: [0, 0.5], values: [0, 0, 0, 0, 0.5, 0] }] },
  },
  sockets: { tip: { bone: 'cloth', at: [1, 2, 0] } },
};

async function load(model: MadeModel): Promise<{ scene: Group; animations: AnimationClip[]; userData: Record<string, any> }> {
  const bytes = modelFile('flag', model);
  return new GLTFLoader().parseAsync(bytes.slice().buffer, '') as Promise<any>;
}
const meshesOf = (scene: Group): Mesh[] => {
  const out: Mesh[] = [];
  scene.traverse((o) => { if ((o as Mesh).isMesh) out.push(o as Mesh); });
  return out;
};

describe('modelFile', () => {
  it('gives three.js the parts, one mesh for each surface, in their colours', async () => {
    const { scene } = await load(flag);
    const meshes = meshesOf(scene);
    expect(meshes).toHaveLength(2);
    expect(meshes.reduce((n, m) => n + m.geometry.index!.count / 3, 0)).toBe(3);
    const steel = meshes.find((m) => (m.material as MeshStandardMaterial).name === 'steel')!;
    const material = steel.material as MeshStandardMaterial;
    expect([material.roughness, material.metalness, material.vertexColors]).toEqual([0.25, 1, true]);
    expect(material.emissive.getHex()).toBe(0x204060);
    const colors = steel.geometry.getAttribute('color');
    expect([0, 1, 2, 3].map((i) => new Color().fromBufferAttribute(colors, i).getHex())).toEqual([0xff0000, 0x00ff00, 0x0000ff, 0xffffff]);
    // The flat part's direction is worked out.
    const plain = meshes.find((m) => m !== steel)!;
    expect(Array.from(plain.geometry.getAttribute('normal').array)).toEqual([0, 0, 1, 0, 0, 1, 0, 0, 1]);
  });

  it('stands at rest where its parts are, and moves with its bones', async () => {
    const { scene } = await load(flag);
    scene.updateMatrixWorld(true);
    const steel = meshesOf(scene).find((m) => (m.material as MeshStandardMaterial).name === 'steel') as SkinnedMesh;
    expect(steel).toBeInstanceOf(SkinnedMesh);
    const corner = (): number[] => steel.localToWorld(steel.getVertexPosition(3, new Vector3())).toArray().map((v) => Math.round(v * 1e4) / 1e4 + 0);
    expect(corner()).toEqual([1, 2, 0]);
    const cloth = scene.getObjectByName('cloth')!;
    expect(cloth).toBeInstanceOf(Bone);
    cloth.quaternion.fromArray(TURNED);
    scene.updateMatrixWorld(true);
    expect(corner()).toEqual([-1, 2, 0]);
    const tip = scene.getObjectByName('socket_tip')!.getWorldPosition(new Vector3());
    expect(tip.toArray().map((v) => Math.round(v * 1e4) / 1e4)).toEqual([-1, 2, 0]);
  });

  it('gives the clips their whole length, and says what the engine reads', async () => {
    const { animations, userData } = await load(flag);
    expect(animations.map((c) => [c.name, c.duration])).toEqual([['idle', 2], ['hurt', 0.5]]);
    // A move counts from where the bone rests.
    expect(Array.from(animations[1]!.tracks[0]!.values)).toEqual([0, 1, 0, 0, 1.5, 0]);
    expect(userData['artgen'].clips).toMatchObject({ idle: { duration: 2, loop: true }, hurt: { duration: 0.5, loop: false } });
    expect(modelFacts(flag)).toMatchObject({ height: 2, triangles: 3, rigged: true, bounds: [0, 0, 0, 1, 2, 0] });
  });

  it('gives the same bytes for places that differ in the last digits of a sine', () => {
    const nudged: MadeModel = { ...flag, parts: flag.parts.map((p) => ({ ...p, positions: Array.from(p.positions, (v) => v + 1e-12) })) };
    expect(Buffer.from(modelFile('flag', nudged)).equals(Buffer.from(modelFile('flag', flag)))).toBe(true);
  });

  it('refuses a model that is not whole, by name', () => {
    expect(() => modelFile('flag', { ...flag, bones: [] })).toThrow(/^model "flag": .*bone/);
  });
});

describe('packSprites', () => {
  const frame = (w: number, h: number, value: number): Uint8Array => new Uint8Array(w * h * 4).fill(value);
  const sprite = (w: number, h: number): MadeSprite => ({
    width: w, height: h, anchor: [w / 2, h], facings: ['s', 'e'],
    states: { idle: { loop: true, durations: [100, 300], frames: [[frame(w, h, 1), frame(w, h, 2)], [frame(w, h, 3), frame(w, h, 4)]] } },
  });

  it('puts each frame where the manifest says, with no two over each other', () => {
    const sprites = [sprite(300, 20), sprite(500, 30)].map((s, i) => ({ id: `s${i}`, kind: 'slime', key: `k${i}`, sprite: s }));
    const { manifest, atlases } = packSprites('made', sprites);
    const { assets } = manifest as { assets: Record<string, { frames: [number, number, number, number, number, number, string, number, number][]; states: object; sourceHash: string }> };
    expect(assets['s0']).toMatchObject({ sourceHash: 'k0', states: { idle: { frames: 2, fps: 5, loop: true, durations: [100, 300] } } });
    for (const { frames } of Object.values(assets)) {
      expect(frames).toHaveLength(4);
      for (const [atlas, x, y, w, h, facing, , i] of frames) {
        const a = atlases[atlas]!;
        for (const [px, py] of [[x, y], [x + w - 1, y + h - 1]] as const) expect(a.data[(py * a.width + px) * 4]).toBe(facing * 2 + i + 1);
      }
    }
  });

  it('starts another atlas when one is full', () => {
    const { atlases } = packSprites('made', [{ id: 'tall', kind: 'k', key: 'k', sprite: sprite(1024, 1500) }]);
    expect(atlases.map((a) => a.height)).toEqual([3001, 3001]);
  });
});
