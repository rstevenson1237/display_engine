// A binary min-heap of cell indices for the grid searches. Each entry keeps the key it was pushed with, so a cell
// pushed again with a lower key leaves its old entry correctly placed; searches skip entries for finished cells.
// Order: key, then tie, then cell index, so every run pops the same cells.

export class CellHeap {
  readonly #cells: number[] = [];
  readonly #keys: number[] = [];
  readonly #ties: number[] = [];

  get size(): number { return this.#cells.length; }

  clear(): void {
    this.#cells.length = 0;
    this.#keys.length = 0;
    this.#ties.length = 0;
  }

  #less(a: number, b: number): boolean {
    const k = this.#keys, t = this.#ties;
    if (k[a] !== k[b]) return k[a]! < k[b]!;
    if (t[a] !== t[b]) return t[a]! < t[b]!;
    return this.#cells[a]! < this.#cells[b]!;
  }

  #swap(a: number, b: number): void {
    const c = this.#cells, k = this.#keys, t = this.#ties;
    [c[a], c[b]] = [c[b]!, c[a]!];
    [k[a], k[b]] = [k[b]!, k[a]!];
    [t[a], t[b]] = [t[b]!, t[a]!];
  }

  push(cell: number, key: number, tie = 0): void {
    this.#cells.push(cell);
    this.#keys.push(key);
    this.#ties.push(tie);
    let n = this.#cells.length - 1;
    while (n > 0) {
      const p = (n - 1) >> 1;
      if (!this.#less(n, p)) break;
      this.#swap(n, p);
      n = p;
    }
  }

  pop(): number {
    const top = this.#cells[0]!;
    const last = this.#cells.length - 1;
    this.#swap(0, last);
    this.#cells.pop();
    this.#keys.pop();
    this.#ties.pop();
    const size = this.#cells.length;
    let n = 0;
    for (;;) {
      const l = 2 * n + 1, r = l + 1;
      let m = n;
      if (l < size && this.#less(l, m)) m = l;
      if (r < size && this.#less(r, m)) m = r;
      if (m === n) break;
      this.#swap(n, m);
      n = m;
    }
    return top;
  }
}
