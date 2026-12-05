// Entity ids (data contract 4.1). An id is a 32-bit unsigned number: the low 20 bits are an index, the high 12 bits a
// generation. Index 0 is never used, so id 0 means "no entity".

/** An entity id. */
export type Entity = number;

export const INDEX_BITS = 20;
export const INDEX_MASK = (1 << INDEX_BITS) - 1;
export const MAX_ENTITIES = INDEX_MASK; // 1,048,575 alive at once
const GENERATION_MASK = 0xfff;

/** The index part of an id. */
export const indexOf = (id: Entity): number => id & INDEX_MASK;

/** The generation part of an id. */
export const generationOf = (id: Entity): number => (id >>> INDEX_BITS) & GENERATION_MASK;

/** Builds an id from an index and a generation. */
export const makeId = (index: number, generation: number): Entity =>
  (((generation & GENERATION_MASK) << INDEX_BITS) | index) >>> 0;

/** How the allocator is saved: the next unused index, every generation and the free list. */
export interface EntitiesSave {
  next: number;
  generations: number[];
  free: number[];
}

/**
 * Hands out ids. Despawning adds 1 to the index's generation and puts the index on a free list; the next spawn takes
 * the most recently freed index.
 */
export class Entities {
  /** The generation of each index. Index 0 is unused. */
  #generations: number[] = [0];
  #alive: boolean[] = [false];
  #free: number[] = [];
  #count = 0;

  /** How many entities are alive. */
  get count(): number {
    return this.#count;
  }

  /** One more than the highest index ever used. */
  get end(): number {
    return this.#generations.length;
  }

  allocate(): Entity {
    let index = this.#free.pop();
    if (index === undefined) {
      index = this.#generations.length;
      if (index > MAX_ENTITIES) throw new Error(`cannot spawn: ${MAX_ENTITIES} entities are already alive`);
      this.#generations.push(0);
      this.#alive.push(false);
    }
    this.#alive[index] = true;
    this.#count++;
    return makeId(index, this.#generations[index]!);
  }

  free(id: Entity): void {
    const index = indexOf(id);
    if (!this.isAlive(id)) return;
    this.#alive[index] = false;
    this.#generations[index] = (this.#generations[index]! + 1) & GENERATION_MASK;
    this.#free.push(index);
    this.#count--;
  }

  /** False for id 0, for an index never used and for a stale id whose index has been freed. */
  isAlive(id: Entity): boolean {
    const index = indexOf(id);
    return this.#alive[index] === true && this.#generations[index] === generationOf(id);
  }

  /** The id now living at `index`, or 0. */
  idAt(index: number): Entity {
    return this.#alive[index] === true ? makeId(index, this.#generations[index]!) : 0;
  }

  save(): EntitiesSave {
    return { next: this.#generations.length, generations: this.#generations.slice(), free: this.#free.slice() };
  }

  /** Restores the allocator. Every index not on the free list is alive. */
  load(save: EntitiesSave): void {
    this.#generations = save.generations.slice(0, save.next);
    this.#alive = this.#generations.map(() => true);
    this.#alive[0] = false;
    this.#free = save.free.slice();
    for (const index of this.#free) this.#alive[index] = false;
    this.#count = this.#alive.filter(Boolean).length;
  }
}
