import { describe, expect, it } from 'vitest';
import { Random } from '../core/index.ts';
import { NavGrid } from './grid.ts';
import { FlowField, FlowCache } from './flow.ts';

/** Plain Dijkstra with the same step rules, by scanning for the least open cell: slow, but obviously right. */
function bruteCost(grid: NavGrid, from: number, to: number): number {
  const n = grid.size;
  const dist = new Float64Array(n).fill(Infinity);
  const done = new Uint8Array(n);
  dist[from] = 0;
  for (;;) {
    let c = -1;
    for (let i = 0; i < n; i++) if (done[i] === 0 && dist[i]! < Infinity && (c < 0 || dist[i]! < dist[c]!)) c = i;
    if (c < 0) return Infinity;
    if (c === to) return dist[c]!;
    done[c] = 1;
    for (let d = 0; d < 8; d++) {
      const nb = grid.step(c, d);
      if (nb < 0) continue;
      const nd = dist[c]! + (d < 4 ? 1 : Math.SQRT2) * grid.cell * grid.cost[nb]!;
      if (nd < dist[nb]!) dist[nb] = nd;
    }
  }
}

function find(rows: string[], ch: string): number {
  for (let z = 0; z < rows.length; z++) {
    const x = rows[z]!.indexOf(ch);
    if (x >= 0) return z * rows[0]!.length + x;
  }
  throw new Error(`no ${ch}`);
}

function clean(rows: string[]): string[] {
  return rows.map((r) => r.replace(/[SG]/g, '.'));
}

describe('grid A*', () => {
  it('finds the known shortest path through a maze', () => {
    const rows = [
      'S.#.....',
      '..#.###.',
      '..#...#.',
      '..###.#.',
      '......#G',
    ];
    const grid = NavGrid.parse(clean(rows));
    const cells = grid.searchCells(find(rows, 'S'), find(rows, 'G'))!;
    expect(cells).not.toBeNull();
    // Down the left, along the bottom, up through the middle, across the top and down the right side: 21 straight
    // steps and one diagonal.
    expect(grid.chainCost(cells)).toBeCloseTo(bruteCost(grid, find(rows, 'S'), find(rows, 'G')), 9);
    expect(grid.chainCost(cells)).toBeCloseTo(21 + Math.SQRT2, 9);
  });

  it('does not cut a corner', () => {
    const rows = [
      'S#',
      '.G',
    ];
    const grid = NavGrid.parse(clean(rows));
    const cells = grid.searchCells(find(rows, 'S'), find(rows, 'G'))!;
    expect(cells).toEqual([0, 2, 3]);
    expect(grid.lineOpen(0.5, 0.5, 1.5, 1.5)).toBe(false);
  });

  it('has no path to a goal walled in', () => {
    const rows = [
      'S..###',
      '...#G#',
      '...###',
    ];
    const grid = NavGrid.parse(clean(rows));
    expect(grid.searchCells(find(rows, 'S'), find(rows, 'G'))).toBeNull();
    expect(grid.findPath(0.5, 0.5, 4.5, 1.5)).toBeNull();
    // A goal on a blocked cell moves to the nearest open cell.
    expect(grid.findPath(0.5, 0.5, 3.5, 1.5)!.at(-1)).toMatchObject({ x: 2.5, z: 1.5 });
  });

  it('goes round dear cells when cheaper', () => {
    const rows = [
      'S99G',
      '....',
    ];
    const grid = NavGrid.parse(clean(rows).map((r, z) => (z === 0 ? '.99.' : r)));
    const cells = grid.searchCells(0, 3)!;
    expect(cells.some((c) => c === 1 || c === 2)).toBe(false);
  });

  it('matches brute force on 300 random maps with costs', () => {
    const rnd = new Random(7);
    let paths = 0;
    for (let m = 0; m < 300; m++) {
      const w = rnd.int(4, 16), d = rnd.int(4, 16);
      const grid = new NavGrid(w, d, rnd.pick([0.5, 1, 2])!, 0, 0);
      for (let i = 0; i < grid.size; i++) grid.cost[i] = rnd.chance(0.28) ? 0 : rnd.chance(0.2) ? rnd.int(2, 6) : 1;
      const from = rnd.int(0, grid.size - 1), to = rnd.int(0, grid.size - 1);
      grid.cost[from] = 1;
      grid.cost[to] = 1;
      const cells = grid.searchCells(from, to);
      const best = bruteCost(grid, from, to);
      if (best === Infinity) { expect(cells).toBeNull(); continue; }
      paths++;
      expect(cells![0]).toBe(from);
      expect(cells![cells!.length - 1]).toBe(to);
      for (let k = 1; k < cells!.length; k++) {
        let ok = false;
        for (let dd = 0; dd < 8; dd++) if (grid.step(cells![k - 1]!, dd) === cells![k]) ok = true;
        expect(ok).toBe(true);
      }
      expect(grid.chainCost(cells!)).toBeCloseTo(best, 9);
    }
    expect(paths).toBeGreaterThan(150);
  });

  it('pulls a path tight and ends at the goal', () => {
    const grid = NavGrid.parse([
      '..........',
      '..........',
      '....##....',
      '....##....',
      '..........',
    ]);
    const path = grid.findPath(0.5, 2.5, 9.25, 2.75)!;
    expect(path[path.length - 1]).toMatchObject({ x: 9.25, z: 2.75 });
    expect(path.length).toBeLessThanOrEqual(3);
    let x = 0.5, z = 2.5;
    for (const p of path) {
      expect(grid.lineOpen(x, z, p.x, p.z)).toBe(true);
      x = p.x; z = p.z;
    }
  });

  it('repeats exactly', () => {
    const make = () => {
      const rnd = new Random(3);
      const grid = new NavGrid(40, 40, 0.5, -10, -10);
      for (let i = 0; i < grid.size; i++) if (rnd.chance(0.25)) grid.cost[i] = 0;
      grid.cost[0] = 1;
      grid.cost[grid.size - 1] = 1;
      return JSON.stringify(grid.findPath(-9.75, -9.75, 9.75, 9.75));
    };
    expect(make()).toBe(make());
  });
});

describe('flow fields', () => {
  it('points every reachable cell downhill to the goal', () => {
    const rnd = new Random(11);
    const grid = new NavGrid(24, 24, 1, 0, 0);
    for (let i = 0; i < grid.size; i++) if (rnd.chance(0.25)) grid.cost[i] = 0;
    const goal = grid.nearestOpen(12 * 24 + 12);
    const field = new FlowField(grid, goal);
    let reachable = 0;
    for (let i = 0; i < grid.size; i++) {
      if (!grid.open(i) || i === goal) continue;
      if (field.cost[i] === Infinity) { expect(field.dirX[i]).toBe(0); continue; }
      reachable++;
      expect(field.cost[i]).toBeCloseTo(bruteCost(grid, i, goal), 9);
      // Following the directions from any cell reaches the goal, each step lowering the cost.
      let at = i;
      for (let steps = 0; at !== goal; steps++) {
        expect(steps).toBeLessThan(grid.size);
        const nx = (at % 24) + Math.round(field.dirX[at]! * (field.dirX[at] !== 0 && field.dirZ[at] !== 0 ? Math.SQRT2 : 1));
        const nz = Math.floor(at / 24) + Math.round(field.dirZ[at]! * (field.dirX[at] !== 0 && field.dirZ[at] !== 0 ? Math.SQRT2 : 1));
        const next = nz * 24 + nx;
        expect(grid.open(next)).toBe(true);
        expect(field.cost[next]!).toBeLessThan(field.cost[at]!);
        at = next;
      }
    }
    expect(reachable).toBeGreaterThan(200);
  });

  it('shares one field per goal and drops it when obstacles change', () => {
    const grid = new NavGrid(10, 10, 1, 0, 0);
    const cache = new FlowCache(2);
    const a = cache.get(grid, 5);
    expect(cache.get(grid, 5)).toBe(a);
    expect(cache.built).toBe(1);
    grid.version++;
    expect(cache.get(grid, 5)).not.toBe(a);
    cache.get(grid, 6);
    cache.get(grid, 7);
    expect(cache.built).toBe(4);
  });
});
