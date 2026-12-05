// Display profiles, quality and resizing (docs/design/E3-render-and-art.md sections 5.3 and 5.4).

import { type DataOf } from '../core/index.ts';
import { type DisplayKind, type QualityKind } from '../scene/index.ts';

export type DisplaySettings = DataOf<typeof DisplayKind.schema>;
export type QualitySettings = DataOf<typeof QualityKind.schema>;

/** The drawing buffer for a canvas box: its size in pixels and the pixel ratio to give the renderer. */
export interface BufferSize {
  /** CSS pixels the renderer is sized to. */
  width: number;
  height: number;
  /** The renderer's pixel ratio. The buffer is `width × ratio` by `height × ratio`. */
  ratio: number;
}

/**
 * The buffer for a canvas of `cssWidth` by `cssHeight`. The pixel profile (`internalHeight` above 0) draws a buffer
 * that many pixels high, as wide as the aspect ratio gives, and the canvas stretches it. The smooth profile matches the
 * canvas times the device pixel ratio (capped), times the quality's resolution scale.
 */
export function bufferSize(cssWidth: number, cssHeight: number, devicePixelRatio: number, display: DisplaySettings,
  quality: QualitySettings): BufferSize {
  const w = Math.max(1, cssWidth), h = Math.max(1, cssHeight);
  if (display.internalHeight > 0) {
    const height = display.internalHeight;
    return { width: Math.max(1, Math.round((height * w) / h)), height, ratio: 1 };
  }
  return { width: w, height: h, ratio: Math.min(devicePixelRatio, display.maxPixelRatio) * quality.resolutionScale };
}
