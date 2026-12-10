// Every game holds its stated budgets (docs/design/E16-effects-and-performance.md section 1.7): at its start, after a
// few seconds of play, a frame draws no more calls, triangles and textures than its level's `budget` record allows.
// Tick times are held in Node (tools/session/budgets.test.ts); frame times only mean something on a real graphics card.

import { test, expect, waitForHook, stepHook } from './fixtures.ts';
import { serveExample } from '../../tools/harness/serve.ts';

interface Info {
  level: string;
  stats: { calls: number; triangles: number; textures: number };
  budget: { record: string; over: string[]; calls: number; triangles: number; textures: number } | null;
}

const GAMES = ['sandbox', 'fps-slice', 'tps-slice', 'rts-slice', 'crypt', 'depths', 'arena', 'skirmish'];

test.setTimeout(300_000);

for (const game of GAMES) {
  test(`${game} holds its draw budgets`, async ({ page }) => {
    // Each game is served here rather than by the fixture, which serves one example a file.
    const example = await serveExample(game);
    try {
      await page.goto(`${example.url}?loop=manual`);
      await waitForHook(page, 120_000);
      let info: Info | undefined;
      for (let i = 0; i < 4; i++) info = await stepHook<Info>(page, 30);
      const b = info!.budget!;
      console.log(`${game} ${info!.level}: ${b.calls} calls, ${b.triangles} triangles, ${b.textures} textures (budget ${b.record})`);
      expect(b.over.filter((name) => !name.endsWith('-ms'))).toEqual([]);
    } finally {
      await example.close();
    }
  });
}
