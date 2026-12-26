// PNG files in Node, for the review page (docs/design/E26-review-page.md): atlases read, and approved pictures written. It reads what art tools
// write, 8 bits a channel without interlacing, and says so about anything else.

import { crc32, deflateSync, inflateSync } from 'node:zlib';
import { type Pixels } from '../../review/art.ts';

const SIGNATURE = Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10);
/** Channels by PNG colour type. */
const CHANNELS: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

/** Writes pixels as a PNG file. */
export function encodePng({ width, height, data }: Pixels): Uint8Array {
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  header.set([8, 6, 0, 0, 0], 8);
  const row = width * 4;
  const raw = new Uint8Array(height * (row + 1));
  for (let y = 0; y < height; y++) raw.set(data.subarray(y * row, (y + 1) * row), y * (row + 1) + 1);
  return Buffer.concat([SIGNATURE, chunk('IHDR', header), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', new Uint8Array())]);
}

/** Undoes a row's filter in place. `above` is the row before it, already undone. */
function unfilter(kind: number, row: Uint8Array, above: Uint8Array, step: number): void {
  for (let i = 0; i < row.length; i++) {
    const left = i >= step ? row[i - step]! : 0;
    const up = above[i]!;
    const corner = i >= step ? above[i - step]! : 0;
    let guess = 0;
    if (kind === 1) guess = left;
    else if (kind === 2) guess = up;
    else if (kind === 3) guess = (left + up) >> 1;
    else if (kind === 4) {
      const p = left + up - corner;
      const a = Math.abs(p - left), b = Math.abs(p - up), c = Math.abs(p - corner);
      guess = a <= b && a <= c ? left : b <= c ? up : corner;
    }
    row[i] = row[i]! + guess;
  }
}

/** Reads a PNG file. Throws for one that is broken or of a sort this does not read. */
export function decodePng(file: Uint8Array): Pixels {
  if (file.length < 8 || SIGNATURE.some((b, i) => file[i] !== b)) throw new Error('it is not a PNG file');
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  let width = 0, height = 0, colour = 6;
  let palette = new Uint8Array(), alpha = new Uint8Array();
  const parts: Uint8Array[] = [];
  for (let at = 8; at + 12 <= file.length;) {
    const length = view.getUint32(at);
    const type = String.fromCharCode(...file.subarray(at + 4, at + 8));
    const data = file.subarray(at + 8, at + 8 + length);
    if (type === 'IHDR') {
      width = view.getUint32(at + 8);
      height = view.getUint32(at + 12);
      colour = data[9]!;
      if (data[8] !== 8 || data[12] !== 0 || CHANNELS[colour] === undefined) throw new Error('only PNG files with 8 bits a channel and no interlacing are read');
    } else if (type === 'PLTE') palette = new Uint8Array(data);
    else if (type === 'tRNS') {
      if (colour !== 3) throw new Error('a PNG file with one transparent colour is not read: save it with an alpha channel');
      alpha = new Uint8Array(data);
    }
    else if (type === 'IDAT') parts.push(data);
    at += 12 + length;
  }
  const channels = CHANNELS[colour]!;
  const size = width * channels;
  const raw = inflateSync(Buffer.concat(parts));
  if (width === 0 || raw.length < height * (size + 1)) throw new Error('the PNG file is cut short');
  const out = new Uint8ClampedArray(width * height * 4);
  let above = new Uint8Array(size);
  for (let y = 0; y < height; y++) {
    const start = y * (size + 1);
    const row = new Uint8Array(raw.subarray(start + 1, start + 1 + size));
    unfilter(raw[start]!, row, above, channels);
    for (let x = 0; x < width; x++) {
      const i = x * channels;
      const o = (y * width + x) * 4;
      if (colour === 3) {
        const index = row[i]!;
        out.set([palette[index * 3]!, palette[index * 3 + 1]!, palette[index * 3 + 2]!, alpha[index] ?? 255], o);
      } else if (channels <= 2) out.set([row[i]!, row[i]!, row[i]!, channels === 2 ? row[i + 1]! : 255], o);
      else out.set([row[i]!, row[i + 1]!, row[i + 2]!, channels === 4 ? row[i + 3]! : 255], o);
    }
    above = row;
  }
  return { width, height, data: out };
}
