// The placeholder for a missing asset: a magenta and black checked box (docs/design/E3-render-and-art.md section 7).
// Its geometry and material are store assets like any other, so they are counted and freed.

import { BoxGeometry, DataTexture, Mesh, MeshBasicMaterial, NearestFilter, RepeatWrapping, SRGBColorSpace } from 'three';
import { type AssetStore, type Handle } from './store.ts';

/** Registers the `placeholder` kind: `placeholder:geometry` is a unit box on y = 0, `placeholder:material` the checks. */
export function registerPlaceholder(store: AssetStore): void {
  store.register('placeholder', (id) => {
    if (id === 'geometry') {
      const geometry = new BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
      return { value: geometry, dispose: () => geometry.dispose() };
    }
    if (id === 'material') {
      const data = new Uint8Array(4 * 4 * 4);
      for (let i = 0; i < 16; i += 1) {
        const on = ((i % 4) + Math.floor(i / 4)) % 2 === 0;
        data.set(on ? [255, 0, 255, 255] : [0, 0, 0, 255], i * 4);
      }
      const texture = new DataTexture(data, 4, 4);
      texture.magFilter = NearestFilter;
      texture.minFilter = NearestFilter;
      texture.wrapS = texture.wrapT = RepeatWrapping;
      texture.colorSpace = SRGBColorSpace;
      texture.needsUpdate = true;
      const material = new MeshBasicMaterial({ map: texture });
      return { value: material, dispose: () => { material.dispose(); texture.dispose(); } };
    }
    throw new Error(`unknown placeholder part "${id}"`);
  });
}

/** A placeholder mesh of the given size, standing on its origin. Release the result's handles to free it. */
export function placeholderMesh(store: AssetStore, x: number, y: number, z: number):
{ mesh: Mesh; handles: Handle<unknown>[] } {
  const geometry = store.acquire<BoxGeometry>('placeholder:geometry');
  const material = store.acquire<MeshBasicMaterial>('placeholder:material');
  const mesh = new Mesh(geometry.value, material.value);
  mesh.scale.set(x, y, z);
  mesh.name = 'placeholder';
  return { mesh, handles: [geometry, material] };
}
