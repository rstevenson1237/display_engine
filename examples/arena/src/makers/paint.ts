// A small painter for the arena's faces and icons: shapes with smooth sides, cut to whole pixels, in flat colours.

import { type Pixels } from 'display-engine/contracts/portrait';

export type Point = readonly [x: number, y: number];
/** Which pixels a shape covers. */
export type Shape = Uint8Array;

/** A smooth way through the points. A closed one ends where it began. */
function curve(points: readonly Point[], closed: boolean, steps = 8): Point[] {
  const n = points.length, out: Point[] = [];
  const at = (i: number): Point => (closed ? points[(i + n) % n]! : points[Math.max(0, Math.min(n - 1, i))]!);
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    for (let s = 0; s < steps; s++) {
      const k = s / steps;
      const one = (j: 0 | 1): number => b[j] + 0.5 * k * (c[j] - a[j] + k * (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j] + k * (3 * (b[j] - c[j]) + d[j] - a[j])));
      out.push([one(0), one(1)]);
    }
  }
  if (!closed) out.push(points[n - 1]!);
  return out;
}

export class Painter {
  readonly size: number;
  readonly data: Uint8Array;

  constructor(size: number) {
    this.size = size;
    this.data = new Uint8Array(size * size * 4);
  }

  /** The pixels within a box that `covers` says yes to, added to `out`. */
  #within(out: Shape, left: number, right: number, top: number, bottom: number, covers: (x: number, y: number) => boolean): Shape {
    const last = Math.min(this.size - 1, Math.ceil(right));
    for (let y = Math.max(0, Math.floor(top)); y <= Math.min(this.size - 1, Math.ceil(bottom)); y++) {
      for (let x = Math.max(0, Math.floor(left)); x <= last; x++) if (covers(x + 0.5, y + 0.5)) out[y * this.size + x] = 1;
    }
    return out;
  }

  #empty(): Shape { return new Uint8Array(this.size * this.size); }

  /** The inside of a line of corners. */
  sharp(points: readonly Point[]): Shape {
    const out = this.#empty();
    for (let row = 0; row < this.size; row++) {
      const y = row + 0.5, cuts: number[] = [];
      for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
        const [ax, ay] = points[i]!, [bx, by] = points[j]!;
        if (ay > y !== by > y) cuts.push(((bx - ax) * (y - ay)) / (by - ay) + ax);
      }
      cuts.sort((a, b) => a - b);
      for (let c = 0; c + 1 < cuts.length; c += 2) {
        for (let x = Math.max(0, Math.ceil(cuts[c]! - 0.5)); x < Math.min(this.size, cuts[c + 1]! - 0.5); x++) out[row * this.size + x] = 1;
      }
    }
    return out;
  }

  /** The inside of a smooth closed line. */
  blob(points: readonly Point[]): Shape { return this.sharp(curve(points, true)); }

  oval([cx, cy]: Point, wide: number, high: number): Shape {
    return this.#within(this.#empty(), cx - wide, cx + wide, cy - high, cy + high, (x, y) => ((x - cx) / wide) ** 2 + ((y - cy) / high) ** 2 <= 1);
  }

  /** A smooth stroke. Each point may have a width of its own, so that a stroke can end in a tip. */
  stroke(points: readonly Point[], width: number | readonly number[]): Shape {
    const way = curve(points, false, 10), widths = way.map((_, i) => {
      if (typeof width === 'number') return width;
      const at = (i / (way.length - 1)) * (width.length - 1), low = Math.min(width.length - 2, Math.floor(at));
      return width[low]! + (width[low + 1]! - width[low]!) * (at - low);
    });
    const out = this.#empty();
    for (let i = 0; i + 1 < way.length; i++) {
      const [ax, ay] = way[i]!, [bx, by] = way[i + 1]!, dx = bx - ax, dy = by - ay, long = dx * dx + dy * dy;
      const reach = Math.max(widths[i]!, widths[i + 1]!) / 2;
      this.#within(out, Math.min(ax, bx) - reach, Math.max(ax, bx) + reach, Math.min(ay, by) - reach, Math.max(ay, by) + reach, (x, y) => {
        const k = long === 0 ? 0 : Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / long));
        const px = x - ax - dx * k, py = y - ay - dy * k, half = (widths[i]! + (widths[i + 1]! - widths[i]!) * k) / 2;
        return px * px + py * py <= half * half;
      });
    }
    return out;
  }

  /** What two shapes share. */
  both(a: Shape, b: Shape): Shape { return a.map((v, i) => v & b[i]!); }
  either(...shapes: readonly Shape[]): Shape { return shapes[0]!.map((_, i) => (shapes.some((s) => s[i] === 1) ? 1 : 0)); }
  /** What is in the first and not in the second. */
  without(a: Shape, b: Shape): Shape { return a.map((v, i) => v & (1 - b[i]!)); }

  moved(a: Shape, right: number, down: number): Shape {
    const out = this.#empty();
    for (let y = Math.max(0, down); y < Math.min(this.size, this.size + down); y++) {
      for (let x = Math.max(0, right); x < Math.min(this.size, this.size + right); x++) out[y * this.size + x] = a[(y - down) * this.size + x - right]!;
    }
    return out;
  }

  /** The pixels just outside a shape. The picture's own edge has none. */
  rim(a: Shape): Shape {
    return this.without(this.either(this.moved(a, 1, 0), this.moved(a, -1, 0), this.moved(a, 0, 1), this.moved(a, 0, -1)), a);
  }

  fill(shape: Shape, color: number): void {
    for (let i = 0; i < shape.length; i++) if (shape[i] === 1) this.data.set([(color >> 16) & 255, (color >> 8) & 255, color & 255, 255], i * 4);
  }

  /** A shape with a line round it. */
  lined(shape: Shape, color: number, line: number): Shape {
    this.fill(this.rim(shape), line);
    this.fill(shape, color);
    return shape;
  }

  picture(): Pixels { return { width: this.size, height: this.size, data: this.data }; }
}
