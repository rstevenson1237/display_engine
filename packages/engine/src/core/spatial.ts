// A spatial hash on the ground plane (PLAN.md 5.4, core): buckets of entities by square cell of x and z, for "who is
// near this point" without testing every pair. Rebuilt by its user each tick; holds nothing between runs that matters,
// so it is never saved. Items come back in the order they were inserted within each cell, and cells are visited in a
// fixed order, so results repeat.

import { type Entity } from './entity.ts';

export class SpatialHash {
  readonly cell: number;
  readonly #cells = new Map<number, Entity[]>();
  readonly #xs = new Map<Entity, number>();
  readonly #zs = new Map<Entity, number>();

  /** `cell` is the bucket size in metres: about the largest query radius. */
  constructor(cell: number) {
    if (!(cell > 0)) throw new Error(`SpatialHash: cell must be above 0, not ${cell}`);
    this.cell = cell;
  }

  clear(): void {
    this.#cells.clear();
    this.#xs.clear();
    this.#zs.clear();
  }

  get size(): number {
    return this.#xs.size;
  }

  insert(entity: Entity, x: number, z: number): void {
    const key = this.#key(Math.floor(x / this.cell), Math.floor(z / this.cell));
    let list = this.#cells.get(key);
    if (list === undefined) { list = []; this.#cells.set(key, list); }
    list.push(entity);
    this.#xs.set(entity, x);
    this.#zs.set(entity, z);
  }

  /** Calls `fn` for each entity within `radius` of (x, z), with its squared distance. */
  near(x: number, z: number, radius: number, fn: (entity: Entity, d2: number, ex: number, ez: number) => void): void {
    const c = this.cell;
    const x0 = Math.floor((x - radius) / c), x1 = Math.floor((x + radius) / c);
    const z0 = Math.floor((z - radius) / c), z1 = Math.floor((z + radius) / c);
    const r2 = radius * radius;
    for (let cz = z0; cz <= z1; cz++) {
      for (let cx = x0; cx <= x1; cx++) {
        const list = this.#cells.get(this.#key(cx, cz));
        if (list === undefined) continue;
        for (const e of list) {
          const ex = this.#xs.get(e)!, ez = this.#zs.get(e)!;
          const dx = ex - x, dz = ez - z;
          const d2 = dx * dx + dz * dz;
          if (d2 <= r2) fn(e, d2, ex, ez);
        }
      }
    }
  }

  #key(cx: number, cz: number): number {
    // Cells within ±2^20 of the origin get distinct keys.
    return (cx + 1048576) * 2097152 + (cz + 1048576);
  }
}
