// The maps and sounds moved in from artgen (E24), made in Chromium and compared with the stored results that the unit tests hold
// Node to: every bit of 438 generated maps (packages/engine/src/maps/digests.json, written by the last artgen release), and the
// samples of the sound generator's bench set (soundgen/bench/hashes.json).

import path from 'node:path';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { expect, test } from '@playwright/test';
import { SOUNDS, TUNES } from '../../packages/engine/src/soundgen/testkit.ts';
import type * as Entry from './maps.entry.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const stored = (file: string): unknown => JSON.parse(readFileSync(path.join(here, '../../packages/engine/src', file), 'utf8'));
/** The bundle's global in the page. */
type Page = { moved: typeof Entry };

/** Bundles maps.entry.ts. Vite's build sets NODE_ENV in this process, so it is put back (see generators.spec.ts). */
async function bundle(): Promise<string> {
  const env = process.env['NODE_ENV'];
  const built = await build({
    root: here, configFile: false, logLevel: 'error',
    build: { write: false, lib: { entry: 'maps.entry.ts', formats: ['iife'], name: 'moved' } },
  });
  if (env === undefined) delete process.env['NODE_ENV'];
  else process.env['NODE_ENV'] = env;
  const [output] = Array.isArray(built) ? built : [built];
  if (!('output' in output!)) throw new Error('vite built nothing');
  return output.output[0].code;
}

test('generated maps and sounds are the stored ones in the browser too', async ({ page }) => {
  test.setTimeout(240_000);
  // Hashing needs a secure page, which localhost is and a blank page is not.
  await page.route('http://localhost/maps', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>maps</title>' }));
  await page.goto('http://localhost/maps');
  await page.addScriptTag({ content: await bundle() });

  const maps = await page.evaluate(() => (globalThis as unknown as Page).moved.engineCases());
  expect(maps).toEqual(stored('maps/digests.json'));

  const { sounds, tunes } = stored('soundgen/bench/hashes.json') as { sounds: object; tunes: object };
  const made = await page.evaluate(([s, t]) => (globalThis as unknown as Page).moved.sampleHashes(s, t), [SOUNDS, TUNES] as const);
  expect(made).toEqual({ sounds, tunes });
});
