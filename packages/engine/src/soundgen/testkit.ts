/** What the tests and the browser acceptance share: the bench set and the hash of its raw sample bytes. */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fnv1a32 } from '../primitives/key.ts';
import type { SoundSpec, StyleSpec, TuneSpec } from './types.ts';

const read = (name: string) => JSON.parse(readFileSync(new URL(`./bench/${name}`, import.meta.url), 'utf8'));
export interface Entry<T> { id: string; spec: T; style: StyleSpec; seed: number }

const bench = read('bench.json') as { style: StyleSpec; sounds: Record<string, SoundSpec>; tunes: Record<string, TuneSpec> };
const scales = read('scales.json') as Record<string, { style: StyleSpec; tune: TuneSpec }>;
/** Seeds are made from the id, as the engine makes them. */
export const SOUNDS: Entry<SoundSpec>[] = Object.entries(bench.sounds).map(([id, spec]) => ({ id, spec, style: bench.style, seed: fnv1a32(id) }));
export const TUNES: Entry<TuneSpec>[] = [
  ...Object.entries(bench.tunes).map(([id, spec]) => ({ id, spec, style: bench.style, seed: fnv1a32(id) })),
  ...Object.entries(scales).map(([id, { style, tune }]) => ({ id, spec: tune, style, seed: fnv1a32(id) })),
];

/** SHA-256 of samples' raw bytes, its first 16 digits. */
export const sha = (...parts: Float32Array[]): string => {
  const h = createHash('sha256');
  for (const p of parts) h.update(new Uint8Array(p.buffer, p.byteOffset, p.byteLength));
  return h.digest('hex').slice(0, 16);
};
