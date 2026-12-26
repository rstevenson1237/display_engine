// Pictures in the browser, for the review page: PNG files read once, and drawn pixel for pixel.

import { type Pixels } from './art.ts';
import { el } from './dom.ts';

/** A PNG file's pixels, and a canvas that holds them. */
export interface Loaded { pixels: Pixels; canvas: HTMLCanvasElement }

/** Puts pixels on a canvas of their size. */
export function canvasOf(pixels: Pixels): HTMLCanvasElement {
  const canvas = el('canvas', { width: pixels.width, height: pixels.height });
  canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(pixels.data), pixels.width, pixels.height), 0, 0);
  return canvas;
}

/** A copy in which everything that can be seen is one colour. */
export function silhouette(pixels: Pixels): Pixels {
  const data = new Uint8ClampedArray(pixels.data.length);
  for (let i = 3; i < data.length; i += 4) data[i] = pixels.data[i]!;
  return { ...pixels, data };
}

export class PictureFiles {
  readonly #base: string;
  readonly #loaded = new Map<string, Promise<Loaded>>();

  /** `base` is where the page's files are, with a slash at the end. */
  constructor(base: string) {
    this.#base = base;
  }

  /** The picture with this hash. Rejects when its file is not there. */
  get(hash: string): Promise<Loaded> {
    let found = this.#loaded.get(hash);
    if (found === undefined) {
      found = this.#load(hash);
      this.#loaded.set(hash, found);
      found.catch(() => this.#loaded.delete(hash));
    }
    return found;
  }

  async #load(hash: string): Promise<Loaded> {
    const reply = await fetch(`${this.#base}${hash}.png`);
    if (!reply.ok) throw new Error('its file is not there');
    const bitmap = await createImageBitmap(await reply.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
    const canvas = el('canvas', { width: bitmap.width, height: bitmap.height });
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();
    const { width, height, data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    return { canvas, pixels: { width, height, data } };
  }
}
