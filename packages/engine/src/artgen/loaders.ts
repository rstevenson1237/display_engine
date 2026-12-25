// Asset loaders for artgen's exports (docs/design/E3-render-and-art.md section 8.1): packs (plain and lit), models and
// repeating tiles. Each is shared through the asset store and disposed when its last holder lets go.

import { type AnimationClip, type DataTexture, type Object3D, type Sprite } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { loadPack, type Pack } from '../sprites/index.ts';
import { threeAdapter, threeLitAdapter, tileTexture } from '../sprites/adapters/three.ts';
import { type Loader } from '../assets/index.ts';
import { ModelKind, PackKind } from '../scene/index.ts';
import { type AssetEnv } from '../render/index.ts';

export type AnyPack = Pack<DataTexture, any, Object3D>;

/** A loaded model file, shared by every entity that draws it. Views clone `scene`. */
export interface LoadedModel {
  scene: Object3D;
  animations: AnimationClip[];
  userData: Record<string, unknown>;
  rigged: boolean;
}

/** Frees a loaded model's geometry, materials, textures and skeletons. */
export function disposeTree(root: Object3D): void {
  root.traverse((o) => {
    (o as Object3D & { skeleton?: { dispose(): void } }).skeleton?.dispose();
    const mesh = o as Object3D & { geometry?: { dispose(): void }; material?: unknown };
    mesh.geometry?.dispose();
    const materials = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
    for (const m of materials as Record<string, unknown>[]) {
      for (const v of Object.values(m)) {
        if (v !== null && typeof v === 'object' && 'isTexture' in v) (v as unknown as { dispose(): void }).dispose();
      }
      (m as unknown as { dispose(): void }).dispose();
    }
  });
}

/** Loaders for `pack:<id>`, `pack-lit:<id>`, `model:<id>` and `tile:<pack>/<sprite>`. */
export function artgenLoaders(env: AssetEnv): Record<string, Loader> {
  const { base, content } = env;
  const packUrl = (id: string): string => `${base}${id}/pack.json`;
  const ppm = (id: string): number => (content.has(PackKind, id) ? content.get(PackKind, id).pixelsPerMetre : 32);
  return {
    pack: async (id) => {
      const pack = await loadPack(packUrl(id), threeAdapter({ pixelsPerUnit: ppm(id) }));
      return { value: pack, dispose: () => pack.dispose() };
    },
    'pack-lit': async (id) => {
      const normals = content.has(PackKind, id) && content.get(PackKind, id).normals;
      const pack = await loadPack(packUrl(id), threeLitAdapter({ pixelsPerUnit: ppm(id) }), { normals });
      return { value: pack, dispose: () => pack.dispose() };
    },
    tile: async (id, store) => {
      const [packId, sprite] = id.split('/') as [string, string];
      const handle = store.acquire<Pack<DataTexture, Sprite, Object3D>>(`pack:${packId}`);
      try {
        const texture = tileTexture(await handle.ready, sprite);
        return { value: texture, dispose: () => { texture.dispose(); store.release(handle); } };
      } catch (err) {
        store.release(handle);
        throw err;
      }
    },
    model: async (id) => {
      if (!content.has(ModelKind, id)) throw new Error(`no model "${id}" in the content`);
      const record = content.get(ModelKind, id);
      if (record.file === '') throw new Error(`model "${id}" has no file yet`);
      const gltf = await new GLTFLoader().loadAsync(`${base}models/${record.file}`);
      const value: LoadedModel = {
        scene: gltf.scene, animations: gltf.animations, userData: gltf.userData ?? {}, rigged: record.rigged,
      };
      return { value, dispose: () => disposeTree(gltf.scene) };
    },
  };
}
