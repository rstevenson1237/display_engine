// Draws the pit's banners (sim/banner.ts). A banner's asset key holds the key of its picture, so saving the theme in development
// paints again exactly the banners that it changed.

import { DataTexture, DoubleSide, Mesh, MeshLambertMaterial, NearestFilter, PlaneGeometry, SRGBColorSpace } from 'three';
import { type Content } from 'display-engine/content';
import { type Entity } from 'display-engine/core';
import { type AssetStore, type Handle } from 'display-engine/assets';
import { type ClientPlugin, type View, type ViewContext } from 'display-engine/render';
import { assetKey, lookFor, themeOf } from 'display-engine/theme';
import { Banner, BANNER_VERSION, BannerKind, banners, paintBanner } from './sim/banner.ts';

/** The key of a banner as the content has it now. */
export function bannerKey(content: Content, id: string): string {
  const record = content.get(BannerKind, id);
  return assetKey(BannerKind, record, lookFor(BannerKind.schema, record, themeOf(content)), BANNER_VERSION);
}

interface Hanging { geometry: PlaneGeometry; material: MeshLambertMaterial }

function hang(content: Content, id: string): { value: Hanging; dispose(): void } {
  const record = content.get(BannerKind, id);
  const picture = paintBanner(record, lookFor(BannerKind.schema, record, themeOf(content)));
  const texture = new DataTexture(picture.data, picture.width, picture.height);
  texture.colorSpace = SRGBColorSpace;
  texture.magFilter = texture.minFilter = NearestFilter;
  texture.needsUpdate = true;
  const geometry = new PlaneGeometry(record.width, record.height).translate(0, record.height / 2, 0);
  // The picture's first row is its top, and a texture's is its bottom.
  const uv = geometry.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i));
  const material = new MeshLambertMaterial({ map: texture, alphaTest: 0.5, side: DoubleSide });
  return { value: { geometry, material }, dispose: () => { geometry.dispose(); material.dispose(); texture.dispose(); } };
}

class BannerView implements View {
  readonly object = new Mesh();
  readonly #store: AssetStore;
  #handle: Handle<Hanging> | undefined;
  #made = '';

  constructor(ctx: ViewContext) {
    this.#store = ctx.assets;
    this.object.name = 'banner';
    this.object.receiveShadow = true;
  }

  update(ctx: ViewContext, e: Entity): void {
    const id = ctx.world.get(e, Banner)!.banner;
    const made = `${id}|${ctx.content.reloads}`;
    if (made === this.#made) return;
    this.#made = made;
    if (!ctx.content.has(BannerKind, id)) {
      ctx.warn(`banner:${id}`, `no banner "${id}" in the content, so none hangs`);
      this.object.visible = false;
      return;
    }
    const next = this.#store.acquire<Hanging>(`banner:${id}@${bannerKey(ctx.content, id)}`);
    this.dispose();
    this.#handle = next;
    // The loader paints at once, so the value is there.
    this.object.geometry = next.value!.geometry;
    this.object.material = next.value!.material;
    this.object.visible = true;
  }

  dispose(): void {
    if (this.#handle !== undefined) this.#store.release(this.#handle);
    this.#handle = undefined;
  }
}

/** The banners' plugin with their drawing. */
export const bannerView: ClientPlugin = {
  ...banners,
  views: [{ name: 'banner', needs: [Banner], create: (ctx) => new BannerView(ctx) }],
  assets: ({ content }) => ({ banner: (id) => hang(content, id.slice(0, id.indexOf('@'))) }),
};
