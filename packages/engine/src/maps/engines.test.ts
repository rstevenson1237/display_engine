// The generators give the same map in every JavaScript engine (#118): they use only maths with exact results. That Chromium does agree
// with Node is checked by `npm run accept:maps`.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import digests from './digests.json' with { type: 'json' };
import { digest, engineCases } from './engines.testkit.ts';

const here = dirname(fileURLToPath(import.meta.url));

/** The `Math` members with the same result everywhere. */
const EXACT = ['floor', 'ceil', 'round', 'trunc', 'abs', 'sign', 'min', 'max', 'imul', 'sqrt', 'random', 'PI', 'LN2', 'SQRT2', 'SQRT1_2'];
const uncommented = (code: string) => code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1');
/** Uses of `Math` outside the list, and the power operator. */
const inexact = (code: string) => [...code.matchAll(/\bMath\b(?:\.(\w+))?/g)].filter(m => !EXACT.includes(m[1]!)).map(m => m[0]).concat(code.match(/\*\*/g) ?? []);

/**
 * The sources a generated map comes from: the three folders and what they import from the primitives. Not the renderers, which draw
 * a map and do not make one, and not the settlements, which keep the engine's own maths.
 */
function sources(): string[] {
  const seen = new Set<string>(), queue = ['terrain', 'dungeon', 'tiles'].flatMap(d => readdirSync(join(here, d)).filter(f => /\.ts$/.test(f) && !/\.test\.ts$/.test(f)).map(f => join(here, d, f)));
  for (let file = queue.pop(); file; file = queue.pop()) {
    if (seen.has(file) || basename(file) === 'render.ts' || file.startsWith(join(here, 'settlement'))) continue;
    seen.add(file);
    for (const [, from] of readFileSync(file, 'utf8').matchAll(/^(?:import|export)\s(?!type\b)[^;]*?from '([^']+)';/gm)) {
      const next = from!.startsWith('.') ? resolve(dirname(file), from!) : '';
      if (next && existsSync(next)) queue.push(next);
    }
  }
  return [...seen];
}

describe('the same map in every engine', () => {
  test('the check finds inexact maths', () => {
    expect(inexact('Math.sin(1); Math.floor(2); x ** 2; const { cos } = Math')).toEqual(['Math.sin', 'Math', '**']);
  });

  test('no generator uses maths that engines may round differently (use primitives/exact.ts)', () => {
    const files = sources();
    expect(files.map(f => basename(f))).toEqual(expect.arrayContaining(['generate.ts', 'layout.ts', 'grid.ts', 'noise.ts', 'trace.ts', 'rng.ts']));
    // noise.ts offers both kinds: `exact` picks, and the generators always set it
    for (const f of files) if (basename(f) !== 'noise.ts') expect(inexact(uncommented(readFileSync(f, 'utf8'))), f).toEqual([]);
    const options = files.filter(f => f.startsWith(here)).flatMap(f => readFileSync(f, 'utf8').match(/\{[^{}]*\boctaves:[^{}]*\}/g) ?? []);
    expect(options.length).toBeGreaterThan(0);
    for (const o of options) expect(o).toContain('exact: true');
  });

  test('maps are the ones artgen-mapgen 0.16.0 made: digests.json was written by that release', () => {
    const stored = digests as Record<string, string>, made = engineCases(8);
    expect(Object.keys(stored).length).toBe(438);
    expect(Object.keys(made).length).toBeGreaterThan(80);
    // all 438 are compared in Chromium by the browser check
    for (const [name, value] of Object.entries(made)) expect(value, name).toBe(stored[name]);
  }, 60_000);

  test('a digest sees the last bit of a number', () => {
    expect(digest({ a: [0.1 + 0.2] })).not.toBe(digest({ a: [0.3] }));
    expect(digest(new Float32Array([1, 2]))).toBe(digest([1, 2]));
  });
});
