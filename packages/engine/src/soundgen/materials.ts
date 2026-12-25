/** What bodies are made of (docs/handoff/image_tools-soundgen-S1-S3.md A.4): how they ring and how a blow on them sounds. */
import type { MaterialName } from './types.ts';

export interface Material {
  /** Hz of the first mode at size 1. A body's base pitch is this divided by its size. */
  pitch: number;
  /** 0 soft to 1 hard: a harder body has a shorter, brighter contact. */
  hard: number;
  /** Each mode: ratio to the base pitch, loudness, seconds to fall by 60 dB. */
  modes: readonly (readonly [number, number, number])[];
  /** Loudness of the contact noise, and its seconds at size 1. */
  noise: number;
  burst: number;
}

export const MATERIALS: Readonly<Record<MaterialName, Material>> = {
  metal: { pitch: 560, hard: 0.9, noise: 1, burst: 0.012, modes: [[1, 1, 1.4], [2.76, 0.7, 1.1], [5.4, 0.55, 0.8], [8.93, 0.4, 0.55], [13.34, 0.25, 0.35], [18.6, 0.15, 0.22]] },
  wood: { pitch: 220, hard: 0.45, noise: 1, burst: 0.012, modes: [[1, 1, 0.11], [2.57, 0.5, 0.07], [4.95, 0.3, 0.045], [7.1, 0.15, 0.03]] },
  stone: { pitch: 190, hard: 0.8, noise: 1, burst: 0.012, modes: [[1, 1, 0.05], [1.83, 0.7, 0.04], [3.1, 0.6, 0.03], [4.7, 0.4, 0.02], [6.9, 0.25, 0.015]] },
  glass: { pitch: 900, hard: 1, noise: 1, burst: 0.012, modes: [[1, 0.8, 0.7], [2.32, 1, 0.55], [4.25, 0.7, 0.4], [6.63, 0.5, 0.28], [9.38, 0.35, 0.2]] },
  bone: { pitch: 480, hard: 0.7, noise: 0.9, burst: 0.01, modes: [[1, 1, 0.06], [2.2, 0.6, 0.045], [3.9, 0.4, 0.03], [6.1, 0.2, 0.02]] },
  ice: { pitch: 1250, hard: 1, noise: 1.1, burst: 0.012, modes: [[1, 0.9, 0.35], [1.62, 0.8, 0.3], [2.9, 0.7, 0.2], [4.8, 0.5, 0.13], [7.4, 0.3, 0.08]] },
  // these barely ring: their sound is the contact noise, which lasts longer than a hard body's
  cloth: { pitch: 120, hard: 0.12, noise: 5, burst: 0.07, modes: [[1, 0.12, 0.03]] },
  flesh: { pitch: 85, hard: 0.15, noise: 4, burst: 0.035, modes: [[1, 0.4, 0.05], [1.7, 0.2, 0.035]] },
  dirt: { pitch: 110, hard: 0.3, noise: 3.5, burst: 0.045, modes: [[1, 0.3, 0.035], [1.9, 0.12, 0.02]] },
};
export const MATERIAL_NAMES = Object.keys(MATERIALS) as MaterialName[];
