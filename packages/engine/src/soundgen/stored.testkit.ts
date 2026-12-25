/** The stored hashes of the bench set (`bench/hashes.json`): `stored` holds a result to them, or writes it when SOUNDGEN_WRITE_BENCH is set. */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect } from 'vitest';
import { GENERATION } from './version.ts';

const FILE = fileURLToPath(new URL('./bench/hashes.json', import.meta.url));
interface Hashes { generation: number; sounds: Record<string, string[]>; tunes: Record<string, string[]> }
const read = (): Hashes => (existsSync(FILE) ? JSON.parse(readFileSync(FILE, 'utf8')) : { generation: GENERATION, sounds: {}, tunes: {} });

export function stored(what: 'sounds' | 'tunes', id: string, hashes: string[]): void {
  const h = read();
  if (process.env.SOUNDGEN_WRITE_BENCH) { h.generation = GENERATION; h[what][id] = hashes; writeFileSync(FILE, JSON.stringify(h, null, 1) + '\n'); }
  expect(h.generation).toBe(GENERATION);
  expect(hashes).toEqual(h[what][id]);
}
