import { describe, expect, it } from 'vitest';
import { bufferSize } from './display.ts';

const pixel = { internalHeight: 200, maxPixelRatio: 1, antialias: false };
const smooth = { internalHeight: 0, maxPixelRatio: 2, antialias: true };
const medium = { resolutionScale: 1, shadowMapSize: 1024, drawDistance: 80, localShadows: 2, localShadowSize: 256,
  shadowDistance: 30, localShadowEvery: 1 };

describe('bufferSize', () => {
  it('keeps the pixel profile 200 pixels high whatever the canvas', () => {
    expect(bufferSize(960, 600, 2, pixel, medium)).toEqual({ width: 320, height: 200, ratio: 1 });
    expect(bufferSize(1200, 600, 1, pixel, medium)).toEqual({ width: 400, height: 200, ratio: 1 });
  });
  it('matches the canvas in the smooth profile, capped and scaled', () => {
    expect(bufferSize(800, 600, 3, smooth, medium)).toEqual({ width: 800, height: 600, ratio: 2 });
    expect(bufferSize(800, 600, 1, smooth, { ...medium, resolutionScale: 0.75 }).ratio).toBe(0.75);
  });
});
