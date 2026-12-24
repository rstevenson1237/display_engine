import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as nav from './index.ts';
import * as pure from './pure.ts';

describe('display-engine/nav/grid', () => {
  it('imports nothing but its own files (issue 41)', () => {
    const seen = new Set<string>();
    const visit = (file: string): void => {
      if (seen.has(file)) return;
      seen.add(file);
      const code = readFileSync(new URL(file, import.meta.url), 'utf8');
      for (const m of code.matchAll(/\b(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)) visit(m[1]!);
    };
    visit('./pure.ts');
    expect([...seen].sort()).toEqual(['./flow.ts', './grid.ts', './heap.ts', './pure.ts']);
  });

  it('gives the same classes as display-engine/nav', () => {
    expect(pure.NavGrid).toBe(nav.NavGrid);
    expect(pure.FlowField).toBe(nav.FlowField);
  });

  it('takes fractional costs: a marsh at 2.2 is walked round when the way round is cheaper', () => {
    const grid = new pure.NavGrid(7, 5, 1, 0, 0);
    for (let cz = 0; cz < 4; cz++) grid.cost[cz * 7 + 3] = 2.2;
    const from = 0, to = 6;
    expect(grid.chainCost(grid.searchCells(from, to)!)).toBeCloseTo(7.2, 6);
    for (let cz = 0; cz < 4; cz++) grid.cost[cz * 7 + 3] = 6.5;
    const round = grid.searchCells(from, to)!;
    expect(round.some((c) => grid.cost[c]! > 1)).toBe(false);
    expect(new pure.FlowField(grid, to).cost[from]).toBeCloseTo(grid.chainCost(round), 6);
  });
});
