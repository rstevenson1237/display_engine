// The review page's PNG files (docs/design/E26-review-page.md section 7): what is written reads back, and a file made by another tool reads right.

import { readFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { decodePng, encodePng } from './png.ts';

const noise = (width: number, height: number): { width: number; height: number; data: Uint8ClampedArray } =>
  ({ width, height, data: Uint8ClampedArray.from({ length: width * height * 4 }, (_, i) => (i * 7919) % 251) });

/** A PNG from its parts. The reader does not look at checksums. */
function png(width: number, height: number, colour: number, rows: number[][], extra: [string, number[]][] = []): Uint8Array {
  const chunk = (type: string, data: Uint8Array): Buffer => {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(data.length);
    head.write(type, 4, 'latin1');
    return Buffer.concat([head, data, Buffer.alloc(4)]);
  };
  const size = Buffer.alloc(8);
  size.writeUInt32BE(width);
  size.writeUInt32BE(height, 4);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', Buffer.concat([size, Buffer.from([8, colour, 0, 0, 0])])),
    ...extra.map(([type, data]) => chunk(type, Uint8Array.from(data))), chunk('IDAT', deflateSync(Uint8Array.from(rows.flat()))), chunk('IEND', new Uint8Array())]);
}

describe('PNG files', () => {
  it('read back as they were written', () => {
    for (const [w, h] of [[1, 1], [5, 3], [64, 32]] as const) expect(decodePng(encodePng(noise(w, h)))).toEqual(noise(w, h));
  });

  it('read every row filter and colour type', () => {
    // The same three grey rows, each written with another filter: left, up, average and the best guess of three.
    expect([...decodePng(png(2, 5, 0, [[0, 10, 20], [1, 10, 10], [2, 0, 0], [3, 5, 5], [4, 0, 0]])).data].filter((_, i) => i % 4 === 0))
      .toEqual([10, 20, 10, 20, 10, 20, 10, 20, 10, 20]);
    expect([...decodePng(png(2, 1, 3, [[0, 1, 0]], [['PLTE', [1, 2, 3, 4, 5, 6]], ['tRNS', [0]]])).data]).toEqual([4, 5, 6, 255, 1, 2, 3, 0]);
    expect([...decodePng(png(1, 1, 2, [[0, 7, 8, 9]])).data]).toEqual([7, 8, 9, 255]);
    expect([...decodePng(png(1, 1, 4, [[0, 7, 100]])).data]).toEqual([7, 7, 7, 100]);
  });

  it('read an atlas that artgen wrote', () => {
    const atlas = decodePng(readFileSync(new URL('../../../../../examples/sandbox/public/assets/main/main-0.png', import.meta.url)));
    expect(atlas.width).toBeGreaterThan(64);
    expect(new Set(atlas.data).size).toBeGreaterThan(20);
    expect(decodePng(encodePng(atlas))).toEqual(atlas);
  });

  it('are refused when they are something else', () => {
    expect(() => decodePng(Uint8Array.of(1, 2, 3))).toThrow(/not a PNG/);
    expect(() => decodePng(png(4, 4, 6, [[0, 1]]))).toThrow(/cut short/);
    expect(() => decodePng(png(1, 1, 2, [[0, 7, 8, 9]], [['tRNS', [0, 7, 0, 8, 0, 9]]]))).toThrow(/transparent colour/);
  });
});
