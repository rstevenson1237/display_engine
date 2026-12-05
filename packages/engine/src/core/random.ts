// Seeded random numbers (data contract 4.7): sfc32 seeded with splitmix32, named streams, hash32 and seedFor.

const ENCODER = new TextEncoder();

/** FNV-1a, 32 bits, over the UTF-8 bytes of the parts joined by a zero byte. */
export function hash32(...parts: (string | number)[]): number {
  let h = 0x811c9dc5;
  for (let p = 0; p < parts.length; p++) {
    if (p > 0) h = Math.imul(h, 0x01000193); // the zero byte between parts: xor with 0 changes nothing
    const bytes = ENCODER.encode(String(parts[p]));
    for (let i = 0; i < bytes.length; i++) h = Math.imul(h ^ bytes[i]!, 0x01000193);
  }
  return h >>> 0;
}

/** A seed that depends only on its parts, never on call order: `seedFor(gameSeed, 'level', 'crypt-1')`. */
export function seedFor(gameSeed: number, ...parts: (string | number)[]): number {
  return hash32(gameSeed, ...parts);
}

/** The four 32-bit words of an sfc32 generator. */
export type RandomState = [number, number, number, number];

/** One stream of random numbers: sfc32, seeded from one 32-bit number with splitmix32. */
export class Random {
  #a = 0;
  #b = 0;
  #c = 0;
  #d = 0;

  constructor(seed: number) {
    let s = seed | 0;
    const next = (): number => {
      s = (s + 0x9e3779b9) | 0;
      let z = s;
      z = Math.imul(z ^ (z >>> 16), 0x85ebca6b);
      z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35);
      return (z ^ (z >>> 16)) | 0;
    };
    this.#a = next();
    this.#b = next();
    this.#c = next();
    this.#d = next();
    for (let i = 0; i < 12; i++) this.next(); // stir the first outputs
  }

  /** A number from 0 up to but not including 1. */
  next(): number {
    let a = this.#a, b = this.#b, c = this.#c, d = this.#d;
    const t0 = (a + b) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    d = (d + 1) | 0;
    const t = (t0 + d) | 0;
    c = (c + t) | 0;
    this.#a = a; this.#b = b; this.#c = c; this.#d = d;
    return (t >>> 0) / 4294967296;
  }

  /** A number from `min` up to but not including `max`. */
  range(min: number, max: number): number {
    return min + (max - min) * this.next();
  }

  /** A whole number from `min` up to and including `max`. */
  int(min: number, max: number): number {
    return min + Math.floor((max - min + 1) * this.next());
  }

  /** True with probability `p`. */
  chance(p: number): boolean {
    return this.next() < p;
  }

  /** One item of a list, or undefined when it is empty. */
  pick<T>(items: readonly T[]): T | undefined {
    return items.length === 0 ? undefined : items[Math.floor(items.length * this.next())];
  }

  /** The generator's state, for a save. */
  get state(): RandomState {
    return [this.#a >>> 0, this.#b >>> 0, this.#c >>> 0, this.#d >>> 0];
  }

  set state(words: RandomState) {
    [this.#a, this.#b, this.#c, this.#d] = words.map((w) => w | 0) as RandomState;
  }
}

/** Every named stream of one world. Each is seeded from `hash32(gameSeed, name)` when first used. */
export class Streams {
  readonly seed: number;
  readonly #streams = new Map<string, Random>();

  constructor(seed: number) {
    this.seed = seed >>> 0;
  }

  get(name: string): Random {
    let stream = this.#streams.get(name);
    if (stream === undefined) {
      stream = new Random(hash32(this.seed, name));
      this.#streams.set(name, stream);
    }
    return stream;
  }

  save(): Record<string, RandomState> {
    const out: Record<string, RandomState> = {};
    for (const name of [...this.#streams.keys()].sort()) out[name] = this.#streams.get(name)!.state;
    return out;
  }

  load(states: Record<string, RandomState>): void {
    this.#streams.clear();
    for (const [name, state] of Object.entries(states)) this.get(name).state = state;
  }
}
