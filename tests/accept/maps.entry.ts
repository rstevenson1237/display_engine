// What maps.spec.ts runs in Chromium: the map generators' digests, and the hashes of the sound generator's samples.

import { engineCases } from '../../packages/engine/src/maps/engines.testkit.ts';
import { renderSound, renderTune, type SoundSpec, type TuneSpec } from '../../packages/engine/src/soundgen/index.ts';
import type { Entry } from '../../packages/engine/src/soundgen/testkit.ts';

export { engineCases };

/** The first 16 digits of the SHA-256 of samples' raw bytes, as the stored hashes have them. */
async function sha(samples: Float32Array): Promise<string> {
  const bytes = new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength).slice();
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return [...hash].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 16);
}

/** Every version of each sound and every layer of each tune, by id. */
export async function sampleHashes(
  sounds: Entry<SoundSpec>[], tunes: Entry<TuneSpec>[],
): Promise<{ sounds: Record<string, string[]>; tunes: Record<string, string[]> }> {
  const out: { sounds: Record<string, string[]>; tunes: Record<string, string[]> } = { sounds: {}, tunes: {} };
  for (const { id, spec, style, seed } of sounds) {
    const hashes: string[] = [];
    for (let variant = 0; variant < (spec.variants ?? 1); variant++) hashes.push(await sha(renderSound(spec, style, { seed, variant }).samples));
    out.sounds[id] = hashes;
  }
  for (const { id, spec, style, seed } of tunes) {
    const hashes: string[] = [];
    for (const layer of renderTune(spec, style, { seed }).layers) hashes.push(await sha(layer.samples));
    out.tunes[id] = hashes;
  }
  return out;
}
