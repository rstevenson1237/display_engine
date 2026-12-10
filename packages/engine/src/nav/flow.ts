// Flow fields (docs/design/E10-navigation-and-ai.md section 2.3): one search outward from a goal gives every open cell
// its cost to the goal and a direction to walk. Agents with the same goal share one field from the cache.

import { sameHypot } from '../core/index.ts';
import { DX, DZ, type NavGrid } from './grid.ts';
import { CellHeap } from './heap.ts';

const SQRT2 = Math.SQRT2;

export class FlowField {
  readonly grid: NavGrid;
  readonly goal: number;
  readonly version: number;
  /** Cost to the goal from each cell; Infinity where the goal cannot be reached. */
  readonly cost: Float64Array;
  /** The unit direction to walk from each cell centre; 0, 0 at the goal and where it cannot be reached. */
  readonly dirX: Float32Array;
  readonly dirZ: Float32Array;

  constructor(grid: NavGrid, goal: number) {
    this.grid = grid;
    this.goal = goal;
    this.version = grid.version;
    const n = grid.size;
    const cost = new Float64Array(n).fill(Infinity);
    this.cost = cost;
    this.dirX = new Float32Array(n);
    this.dirZ = new Float32Array(n);
    if (!grid.open(goal)) return;

    // Dijkstra outward from the goal. Walking from n into c costs the step length times c's cost.
    const heap = new CellHeap();
    const done = new Uint8Array(n);
    cost[goal] = 0;
    heap.push(goal, 0);
    while (heap.size > 0) {
      const c = heap.pop();
      if (done[c] === 1) continue;
      done[c] = 1;
      for (let d = 0; d < 8; d++) {
        const nb = grid.step(c, d);
        if (nb < 0 || done[nb] === 1) continue;
        const nc = cost[c]! + (d < 4 ? 1 : SQRT2) * grid.cell * grid.cost[c]!;
        if (nc < cost[nb]!) { cost[nb] = nc; heap.push(nb, nc); }
      }
    }

    // Each cell points at the neighbour that is cheapest to reach the goal through, counting the step there.
    for (let i = 0; i < n; i++) {
      if (i === goal || cost[i] === Infinity) continue;
      let best = -1, bestCost = Infinity;
      for (let d = 0; d < 8; d++) {
        const nb = grid.step(i, d);
        if (nb < 0) continue;
        const via = cost[nb]! + (d < 4 ? 1 : SQRT2) * grid.cell * grid.cost[nb]!;
        if (via < bestCost - 1e-9) { bestCost = via; best = d; }
      }
      if (best < 0) continue;
      const len = best < 4 ? 1 : SQRT2;
      this.dirX[i] = DX[best]! / len;
      this.dirZ[i] = DZ[best]! / len;
    }
  }

  /**
   * The direction to walk at a world point: the directions of the four nearest open cell centres, weighted by
   * nearness and added, then made unit length. Writes into `out` and returns false where no direction is known.
   */
  sample(x: number, z: number, out: { x: number; z: number }): boolean {
    const g = this.grid;
    const fx = (x - g.x0) / g.cell - 0.5, fz = (z - g.z0) / g.cell - 0.5;
    const cx = Math.floor(fx), cz = Math.floor(fz);
    const u = fx - cx, v = fz - cz;
    let sx = 0, sz = 0;
    const own = g.cellAt(x, z);
    for (let k = 0; k < 4; k++) {
      const ox = cx + (k & 1), oz = cz + (k >> 1);
      if (!g.openAt(ox, oz)) continue;
      const i = oz * g.width + ox;
      // A neighbouring centre counts only when the agent's own cell can step to it, so no blend pulls through a wall.
      if (i !== own && own >= 0 && !reachable(g, own, i)) continue;
      const w = ((k & 1) === 1 ? u : 1 - u) * ((k >> 1) === 1 ? v : 1 - v);
      sx += this.dirX[i]! * w;
      sz += this.dirZ[i]! * w;
    }
    const len = sameHypot(sx, sz);
    if (len < 1e-6) {
      if (own < 0) return false;
      out.x = this.dirX[own]!;
      out.z = this.dirZ[own]!;
      return out.x !== 0 || out.z !== 0;
    }
    out.x = sx / len;
    out.z = sz / len;
    return true;
  }
}

function reachable(g: NavGrid, from: number, to: number): boolean {
  for (let d = 0; d < 8; d++) if (g.step(from, d) === to) return true;
  return false;
}

/** The newest fields, keyed by grid, goal cell and the grid's obstacle version. At most `limit` are kept. */
export class FlowCache {
  limit: number;
  readonly #fields: FlowField[] = [];
  /** How many fields were built, for tests and the debug drawing. */
  built = 0;

  constructor(limit = 8) {
    this.limit = limit;
  }

  get(grid: NavGrid, goal: number): FlowField {
    const list = this.#fields;
    for (let k = list.length - 1; k >= 0; k--) {
      const f = list[k]!;
      if (f.grid === grid && f.goal === goal && f.version === grid.version) {
        if (k !== list.length - 1) { list.splice(k, 1); list.push(f); }
        return f;
      }
    }
    const field = new FlowField(grid, goal);
    this.built++;
    list.push(field);
    while (list.length > Math.max(1, this.limit)) list.shift();
    return field;
  }

  /** The field used last, for the debug drawing. */
  get newest(): FlowField | undefined {
    return this.#fields[this.#fields.length - 1];
  }

  clear(): void {
    this.#fields.length = 0;
  }

  forget(grid: NavGrid): void {
    for (let k = this.#fields.length - 1; k >= 0; k--) if (this.#fields[k]!.grid === grid) this.#fields.splice(k, 1);
  }
}
