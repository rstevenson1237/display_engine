// The sound generator uses only the maths JavaScript promises exact results for, and exports its contract
// (docs/handoff/image_tools-soundgen-S1-S3.md A.1, A.3). Simulation rules on clocks and browser objects are the boundary lint's.
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import * as lib from './index.ts';

/** The `Math` members with exact results, and the constant. */
const EXACT = ['floor', 'abs', 'min', 'max', 'round', 'imul', 'PI'];
/** Uses of Math outside the list, and the power operator, in code without comments. */
const inexact = (code: string) => [...code.matchAll(/\bMath\b(?:\.(\w+))?/g)].filter(m => !EXACT.includes(m[1]!)).map(m => m[0]).concat(code.match(/\*\*/g) ?? []);
const uncommented = (code: string) => code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1');

describe('the sources', () => {
  test('no maths whose result differs between engines', () => {
    expect(inexact('Math.sin(1); Math.floor(2); x ** 2; const { cos } = Math')).toEqual(['Math.sin', 'Math', '**']);
    const at = new URL('.', import.meta.url), files = readdirSync(at).filter(n => /\.ts$/.test(n) && !/\.test\.ts$|testkit\.ts$/.test(n));
    expect(files).toContain('dsp.ts');
    for (const f of [...files, '../primitives/key.ts', '../primitives/rng.ts']) expect(inexact(uncommented(readFileSync(new URL(f, at), 'utf8'))), f).toEqual([]);
  });

  test('it exports the contract', () => {
    expect(Object.keys(lib).sort()).toEqual(['FIELDS', 'GENERATION', 'VERSION', 'checkSound', 'checkTune', 'renderSound', 'renderTune', 'soundKey', 'tuneKey']);
    expect(lib.VERSION).toBe('0.1.0');
    expect(lib.GENERATION).toBe(1);
  });
});
