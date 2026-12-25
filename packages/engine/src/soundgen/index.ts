// The sound generator: plain descriptions of sounds and tunes to audio samples, the same in every JavaScript engine. The calls are plain
// functions that return when done: run them in a worker. Games use `sound` and `tune` records, which the `audio` module plays.
// What it exports is fixed by Part D of docs/handoff/image_tools-soundgen-S1-S3.md.
export { renderSound, soundKey } from './sound.ts';
export { renderTune, tuneKey } from './tune.ts';
export { checkSound, checkTune } from './checks.ts';
export { FIELDS } from './fields.ts';
export { GENERATION, VERSION } from './version.ts';
export type {
  Block, BlockBase, Check, Field, Fields, FlowBlock, InstrumentName, LayerResult, LayerSpec, MaterialName, RenderOptions, ScaleName, ScatterBlock,
  ScrapeBlock, SoundResult, SoundSpec, SpecFields, StrikeBlock, StyleSpec, ToneBlock, TuneOptions, TuneResult, TuneSpec, Wave,
} from './types.ts';
