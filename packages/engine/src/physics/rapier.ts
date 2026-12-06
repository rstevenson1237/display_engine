// Loading Rapier (docs/design/E5-physics-and-character.md section 1). The deterministic build embeds its WebAssembly,
// so the same import works in Node and in Vite, and its maths gives the same bits on every platform.

import RAPIER from '@dimforge/rapier3d-deterministic-compat';

export type Rapier = typeof RAPIER;

/** Loads Rapier's WebAssembly. Safe to call more than once. */
export async function loadRapier(): Promise<Rapier> {
  await RAPIER.init();
  return RAPIER;
}
