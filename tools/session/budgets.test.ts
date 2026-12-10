// Every game holds its tick budget (docs/design/E16-effects-and-performance.md section 1.7): its start level, left to
// run with no input, takes no longer a tick on average than its `budget` record's `tick-ms`. Draw budgets are held in
// the browser (tests/accept/budgets.spec.ts).

import { describe, expect, it } from 'vitest';
import { type HeadlessGame } from 'display-engine/core';
import { contentOf, loadLevel } from 'display-engine/content';
import { BudgetKind } from 'display-engine/scene';
import { HEADLESS as crypt } from '../../examples/crypt/src/headless.ts';
import { HEADLESS as depths } from '../../examples/depths/src/headless.ts';
import { HEADLESS as arena } from '../../examples/arena/src/headless.ts';
import { HEADLESS as skirmish } from '../../examples/skirmish/src/headless.ts';
import { HEADLESS as fpsSlice } from '../../examples/fps-slice/src/headless.ts';
import { HEADLESS as tpsSlice } from '../../examples/tps-slice/src/headless.ts';
import { HEADLESS as rtsSlice } from '../../examples/rts-slice/src/headless.ts';

const GAMES: HeadlessGame[] = [crypt, depths, arena, skirmish, fpsSlice, tpsSlice, rtsSlice];
const WARM = 30;
const TICKS = 300;

describe('tick budgets', () => {
  for (const game of GAMES) {
    it(`${game.id} holds its tick budget`, async () => {
      const sim = await game.create();
      const { content } = contentOf(sim.world);
      const level = content.game.startLevel!;
      loadLevel(sim.world, level);
      sim.tick(WARM);
      const start = performance.now();
      sim.tick(TICKS);
      const mean = (performance.now() - start) / TICKS;
      const budget = content.get(BudgetKind, content.has(BudgetKind, level) ? level : 'default');
      process.stderr.write(`${game.id} ${level}: ${mean.toFixed(3)} ms a tick (budget ${budget.tickMs} ms)\n`);
      expect(mean).toBeLessThan(budget.tickMs);
    }, 120_000);
  }
});
