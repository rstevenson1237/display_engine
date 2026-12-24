// Generated maps in Node and in Chromium (issue 42). artgen-mapgen's generators use Math functions that the two round
// differently (E15), so nothing promises that a map is the same in both. This check says whether it still is, seed by seed.

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { expect, test } from '@playwright/test';
import { generatedHashes } from './generators.entry.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const SEEDS = 20;

test('20 terrain maps and 20 dungeons are the same in the browser as in Node', async ({ page }) => {
  test.setTimeout(240_000);
  const map = JSON.parse(readFileSync(
    path.join(here, '../../packages/engine/src/procgen/gen/fixtures/keep.map.json'), 'utf8')) as object;
  // Vite's build sets NODE_ENV to production in this process, and Playwright runs the next files in the same one: there npm
  // would leave out a new game's development packages (scaffold.spec.ts).
  const env = process.env['NODE_ENV'];
  const built = await build({
    root: here, configFile: false, logLevel: 'error',
    build: { write: false, lib: { entry: 'generators.entry.ts', formats: ['iife'], name: 'generators' } },
  });
  if (env === undefined) delete process.env['NODE_ENV'];
  else process.env['NODE_ENV'] = env;
  const [output] = Array.isArray(built) ? built : [built];
  if (!('output' in output!)) throw new Error('vite built nothing');
  await page.addScriptTag({ content: output.output[0].code });
  const browser = await page.evaluate(([m, n]) =>
    (globalThis as unknown as { generators: { generatedHashes: typeof generatedHashes } }).generators.generatedHashes(m, n),
  [map, SEEDS] as const);
  const node = generatedHashes(map, SEEDS);
  expect(new Set(node.maps).size).toBe(SEEDS);
  expect(new Set(node.dungeons).size).toBe(SEEDS);
  expect(browser).toEqual(node);
});
