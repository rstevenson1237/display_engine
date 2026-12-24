// The navigation grid, A* and line tests (docs/design/E10-navigation-and-ai.md section 2.2). Pure: no world, no
// three.js objects beyond what callers pass in. Cells are indexed `cz * width + cx`; x grows with cx, z with cz.

import { CellHeap } from './heap.ts';

const SQRT2 = Math.SQRT2;
/** The 8 neighbour offsets, in a fixed order: the order ties are broken in. */
export const DX = [1, -1, 0, 0, 1, 1, -1, -1] as const;
export const DZ = [0, 0, 1, -1, 1, -1, 1, -1] as const;

/** A point on the grid's plane, with the ground height under it. */
export interface GridPoint { x: number; y: number; z: number }

export class NavGrid {
  readonly width: number;
  readonly depth: number;
  readonly cell: number;
  /** The world x and z of the grid's lowest corner. */
  readonly x0: number;
  readonly z0: number;
  /**
   * Cost to enter each cell: 0 blocked, otherwise a multiplier of the step length, fractions included (a marsh at 2.2). An
   * open cell must cost at least 1: below that, A* may miss the cheapest path.
   */
  readonly cost: Float32Array;
  /** The ground height at each cell's centre. */
  readonly ground: Float32Array;
  /** How many moving obstacles cover each cell. A covered cell is blocked. */
  obstacles: Uint16Array;
  /** Goes up whenever the obstacle cover changes. Flow fields and paths made before are stale. */
  version = 0;

  // Search buffers, reused: `stamp` marks the cells touched by the current search, so nothing is cleared between runs.
  readonly #g: Float64Array;
  readonly #parent: Int32Array;
  readonly #stamp: Uint32Array;
  readonly #closed: Uint32Array;
  #search = 0;
  readonly #heap = new CellHeap();

  constructor(width: number, depth: number, cell: number, x0: number, z0: number, y = 0) {
    if (width < 1 || depth < 1 || !(cell > 0)) throw new Error(`NavGrid: bad size ${width} × ${depth}, cell ${cell}`);
    this.width = width;
    this.depth = depth;
    this.cell = cell;
    this.x0 = x0;
    this.z0 = z0;
    const n = width * depth;
    this.cost = new Float32Array(n).fill(1);
    this.ground = new Float32Array(n).fill(y);
    this.obstacles = new Uint16Array(n);
    this.#g = new Float64Array(n);
    this.#parent = new Int32Array(n);
    this.#stamp = new Uint32Array(n);
    this.#closed = new Uint32Array(n);
  }

  /** Makes a grid from rows of text: `#` blocked, `.` open, a digit 1–9 a cost. Row 0 is cz 0. For tests. */
  static parse(rows: readonly string[], cell = 1): NavGrid {
    const grid = new NavGrid(rows[0]!.length, rows.length, cell, 0, 0);
    rows.forEach((row, cz) => {
      for (let cx = 0; cx < row.length; cx++) {
        const ch = row[cx]!;
        grid.cost[cz * grid.width + cx] = ch === '#' ? 0 : ch >= '1' && ch <= '9' ? Number(ch) : 1;
      }
    });
    return grid;
  }

  get size(): number { return this.width * this.depth; }

  /** The cell under a world point, or -1 outside the grid. */
  cellAt(x: number, z: number): number {
    const cx = Math.floor((x - this.x0) / this.cell), cz = Math.floor((z - this.z0) / this.cell);
    if (cx < 0 || cz < 0 || cx >= this.width || cz >= this.depth) return -1;
    return cz * this.width + cx;
  }

  contains(x: number, z: number): boolean { return this.cellAt(x, z) >= 0; }
  centerX(i: number): number { return this.x0 + ((i % this.width) + 0.5) * this.cell; }
  centerZ(i: number): number { return this.z0 + (Math.floor(i / this.width) + 0.5) * this.cell; }

  /** True when a cell is inside, not blocked and not covered by an obstacle. */
  open(i: number): boolean {
    return i >= 0 && i < this.cost.length && this.cost[i]! > 0 && this.obstacles[i] === 0;
  }

  openAt(cx: number, cz: number): boolean {
    return cx >= 0 && cz >= 0 && cx < this.width && cz < this.depth && this.open(cz * this.width + cx);
  }

  /**
   * The neighbour of `i` in direction `d` (an index into DX and DZ), or -1 when that step is not allowed: outside,
   * blocked, or a diagonal whose two side cells are not both open.
   */
  step(i: number, d: number): number {
    const cx = i % this.width, cz = (i - cx) / this.width;
    const nx = cx + DX[d]!, nz = cz + DZ[d]!;
    if (!this.openAt(nx, nz)) return -1;
    if (d >= 4 && (!this.openAt(nx, cz) || !this.openAt(cx, nz))) return -1;
    return nz * this.width + nx;
  }

  /** The nearest open cell to `i` within `rings` rings (Chebyshev distance), nearest centre first; -1 if none. */
  nearestOpen(i: number, rings = 8): number {
    if (i < 0) return -1;
    if (this.open(i)) return i;
    const cx = i % this.width, cz = (i - cx) / this.width;
    for (let r = 1; r <= rings; r++) {
      let best = -1, bestD = Infinity;
      for (let dz = -r; dz <= r; dz++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
          if (!this.openAt(cx + dx, cz + dz)) continue;
          const d = dx * dx + dz * dz;
          if (d < bestD) { bestD = d; best = (cz + dz) * this.width + cx + dx; }
        }
      }
      if (best >= 0) return best;
    }
    return -1;
  }

  /** Octile distance between two cells, in metres, at cost 1. */
  octile(a: number, b: number): number {
    const ax = a % this.width, az = (a - ax) / this.width;
    const bx = b % this.width, bz = (b - bx) / this.width;
    const dx = Math.abs(ax - bx), dz = Math.abs(az - bz);
    return (Math.max(dx, dz) + (SQRT2 - 1) * Math.min(dx, dz)) * this.cell;
  }

  /**
   * The cheapest chain of cells from `from` to `to` by A*, both included, or null when there is none. Each step costs
   * its length times the cost of the cell it enters.
   */
  searchCells(from: number, to: number): number[] | null {
    if (!this.open(from) || !this.open(to)) return null;
    const id = ++this.#search;
    const g = this.#g, parent = this.#parent, stamp = this.#stamp, closed = this.#closed;
    const heap = this.#heap;
    heap.clear();
    stamp[from] = id;
    g[from] = 0;
    parent[from] = -1;
    heap.push(from, this.octile(from, to), this.octile(from, to));
    while (heap.size > 0) {
      const c = heap.pop();
      if (closed[c] === id) continue;
      closed[c] = id;
      if (c === to) {
        const out: number[] = [];
        for (let at = to; at !== -1; at = parent[at]!) out.push(at);
        return out.reverse();
      }
      for (let d = 0; d < 8; d++) {
        const n = this.step(c, d);
        if (n < 0 || closed[n] === id) continue;
        const ng = g[c]! + (d < 4 ? 1 : SQRT2) * this.cell * this.cost[n]!;
        if (stamp[n] === id && ng >= g[n]!) continue;
        stamp[n] = id;
        g[n] = ng;
        parent[n] = c;
        const h = this.octile(n, to);
        heap.push(n, ng + h, h);
      }
    }
    return null;
  }

  /** The cost of a chain of cells, as `searchCells` counts it. */
  chainCost(cells: readonly number[]): number {
    let sum = 0;
    for (let k = 1; k < cells.length; k++) {
      const a = cells[k - 1]!, b = cells[k]!;
      const diagonal = a % this.width !== b % this.width && Math.floor(a / this.width) !== Math.floor(b / this.width);
      sum += (diagonal ? SQRT2 : 1) * this.cell * this.cost[b]!;
    }
    return sum;
  }

  /**
   * True when the straight line from (ax, az) to (bx, bz) crosses only open cells. Walks every cell the line touches;
   * where it passes exactly through a corner, both side cells must be open.
   */
  lineOpen(ax: number, az: number, bx: number, bz: number): boolean {
    const c = this.cell;
    let cx = Math.floor((ax - this.x0) / c), cz = Math.floor((az - this.z0) / c);
    const ex = Math.floor((bx - this.x0) / c), ez = Math.floor((bz - this.z0) / c);
    if (!this.openAt(cx, cz) || !this.openAt(ex, ez)) return false;
    const dx = bx - ax, dz = bz - az;
    const sx = dx > 0 ? 1 : dx < 0 ? -1 : 0, sz = dz > 0 ? 1 : dz < 0 ? -1 : 0;
    const tdx = sx === 0 ? Infinity : c / Math.abs(dx), tdz = sz === 0 ? Infinity : c / Math.abs(dz);
    const fx = (ax - this.x0) / c - cx, fz = (az - this.z0) / c - cz;
    let tx = sx === 0 ? Infinity : (sx > 0 ? 1 - fx : fx) * tdx;
    let tz = sz === 0 ? Infinity : (sz > 0 ? 1 - fz : fz) * tdz;
    for (let guard = 0; (cx !== ex || cz !== ez) && guard < this.width + this.depth + 4; guard++) {
      if (Math.abs(tx - tz) < 1e-9) {
        if (!this.openAt(cx + sx, cz) || !this.openAt(cx, cz + sz)) return false;
        cx += sx; cz += sz; tx += tdx; tz += tdz;
      } else if (tx < tz) {
        cx += sx; tx += tdx;
      } else {
        cz += sz; tz += tdz;
      }
      if (!this.openAt(cx, cz)) return false;
    }
    return true;
  }

  /**
   * A path from one point to another as waypoints, pulled tight, ending at `to` (or the centre of the nearest open
   * cell when `to` is blocked). The start point is not included. Null when there is no path.
   */
  findPath(fx: number, fz: number, tx: number, tz: number): GridPoint[] | null {
    const from = this.nearestOpen(this.cellAt(fx, fz));
    const to = this.nearestOpen(this.cellAt(tx, tz));
    if (from < 0 || to < 0) return null;
    const cells = this.searchCells(from, to);
    if (cells === null) return null;
    const endX = to === this.cellAt(tx, tz) ? tx : this.centerX(to);
    const endZ = to === this.cellAt(tx, tz) ? tz : this.centerZ(to);
    const points: GridPoint[] = cells.map((i) => ({ x: this.centerX(i), y: this.ground[i]!, z: this.centerZ(i) }));
    points[points.length - 1] = { x: endX, y: this.ground[to]!, z: endZ };
    // Pull tight: from each kept point, jump ahead while the straight line to the next point stays open.
    const out: GridPoint[] = [];
    let ax = from === this.cellAt(fx, fz) ? fx : this.centerX(from);
    let az = from === this.cellAt(fx, fz) ? fz : this.centerZ(from);
    let k = 0;
    while (k < points.length - 1) {
      let far = k + 1;
      for (let j = k + 2; j < points.length && this.lineOpen(ax, az, points[j]!.x, points[j]!.z); j++) far = j;
      out.push(points[far]!);
      ax = points[far]!.x; az = points[far]!.z;
      k = far;
    }
    if (out.length === 0) out.push(points[points.length - 1]!);
    return out;
  }
}
