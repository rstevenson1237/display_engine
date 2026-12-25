/**
 * Cache keys (docs/handoff/image_tools-soundgen-S1-S3.md A.3): the FNV-1a 64-bit hash of seven parts joined by a zero byte. The same key gives the
 * same samples in Node and in every browser. The parts and their order never change without a rise of GENERATION.
 */
import { fnv1a64, sortedJson } from '../primitives/key.ts';
import type { Filled, FilledSound, FilledTune } from './fields.ts';
import type { RenderOptions, StyleSpec } from './types.ts';
import { GENERATION } from './version.ts';

export const partsKey = (parts: readonly string[]): string => fnv1a64(parts.join('\0'));

/** The key of a request whose defaults are filled in. */
export const keyOf = (what: 'sound' | 'tune', spec: FilledSound | FilledTune, style: Filled<StyleSpec>, o: Filled<RenderOptions>): string =>
  partsKey([String(GENERATION), what, sortedJson(spec), sortedJson(style), String(o.seed), String(o.variant), String(o.rate)]);
