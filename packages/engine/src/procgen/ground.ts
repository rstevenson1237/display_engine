// Ground drawn from a tile grid (docs/design/E12-levels-from-maps.md section 4): a picture of the terrain map's cells,
// each its class's tile sprite or a flat cell of its colour, laid over the terrain mesh.

import { Color, DataTexture, NearestFilter, RGBAFormat, SRGBColorSpace, type Texture } from 'three';
import { type DataOf } from '../core/index.ts';
import { type Content } from '../content/index.ts';
import { SpriteKind } from '../scene/index.ts';
import { type Ground, type TerrainMapResult } from './gen/terrain-map.ts';

/** The most pixels along a side of the ground's picture. */
export const GROUND_MAX = 4096;

type GroundData = DataOf<(typeof Ground)['schema']>;

/** The tile texture key of each class bound to a sprite: `tile:<pack>/<sprite>`. */
export function groundTileKeys(ground: GroundData, content: Content): Map<string, string> {
  const out = new Map<string, string>();
  for (const b of ground.tiles) {
    if (b.sprite === '' || !content.has(SpriteKind, b.sprite)) continue;
    out.set(b.class, `tile:${content.get(SpriteKind, b.sprite).pack}/${b.sprite}`);
  }
  return out;
}

/** A tile's pixels, as `DataTexture` holds them: RGBA bytes, rows from the bottom. */
interface Pixels { data: Uint8Array | Uint8ClampedArray; width: number; height: number }

function pixelsOf(t: Texture): Pixels | undefined {
  const image = t.image as Partial<Pixels> | undefined;
  if (image?.data === undefined || image.width === undefined || image.height === undefined) return undefined;
  return image as Pixels;
}

/**
 * The ground's picture: `px` pixels a cell, each cell its class's tile (nearest-sampled to `px`) or its colour. Cells
 * off the map take `outside`.
 */
export function groundTexture(r: TerrainMapResult, ground: GroundData, tiles: ReadonlyMap<string, Texture>): DataTexture {
  const side = r.tiles.side;
  let tileSize = 1;
  for (const t of tiles.values()) tileSize = Math.max(tileSize, pixelsOf(t)?.width ?? 1);
  const px = Math.max(1, Math.min(tileSize, Math.floor(GROUND_MAX / side)));
  const w = side * px;
  const data = new Uint8Array(w * w * 4);
  const colors = r.tiles.classes.map((c) => {
    const bound = ground.tiles.find((b) => b.class === c.id);
    return new Color(bound?.color ?? c.color);
  });
  const outside = new Color(ground.outside);
  const pixels = r.tiles.classes.map((c) => {
    const t = tiles.get(c.id);
    return t === undefined ? undefined : pixelsOf(t);
  });
  for (let cy = 0; cy < side; cy++) {
    for (let cx = 0; cx < side; cx++) {
      const k = r.tiles.cells[cy * side + cx]!;
      const tile = k > 0 ? pixels[k - 1] : undefined;
      const flat = k > 0 ? colors[k - 1]! : outside;
      const fr = Math.round(flat.r * 255), fg = Math.round(flat.g * 255), fb = Math.round(flat.b * 255);
      for (let y = 0; y < px; y++) {
        for (let x = 0; x < px; x++) {
          // The terrain's v runs with z, so texture row 0 is the map's first row.
          const o = (((cy * px + y) * w) + cx * px + x) * 4;
          if (tile !== undefined) {
            const sx = Math.floor((x / px) * tile.width), sy = Math.floor((y / px) * tile.height);
            const i = (sy * tile.width + sx) * 4;
            data[o] = tile.data[i]!; data[o + 1] = tile.data[i + 1]!; data[o + 2] = tile.data[i + 2]!; data[o + 3] = 255;
          } else {
            data[o] = fr; data[o + 1] = fg; data[o + 2] = fb; data[o + 3] = 255;
          }
        }
      }
    }
  }
  const texture = new DataTexture(data, w, w, RGBAFormat);
  texture.magFilter = NearestFilter;
  texture.minFilter = NearestFilter;
  texture.colorSpace = SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}
