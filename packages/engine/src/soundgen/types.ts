/** The public types of the library (docs/handoff/image_tools-soundgen-S1-S3.md A.2, A.4, A.5, B.1). */

export type MaterialName = 'metal' | 'wood' | 'stone' | 'glass' | 'bone' | 'cloth' | 'flesh' | 'dirt' | 'ice';
export type Wave = 'sine' | 'square' | 'triangle' | 'saw' | 'noise';
export type ScaleName = 'major' | 'minor' | 'dorian' | 'phrygian' | 'lydian' | 'mixolydian' | 'harmonic-minor' | 'minor-pentatonic' | 'major-pentatonic';
export type InstrumentName = 'pad' | 'pluck' | 'bass' | 'bell' | 'lead' | 'drone' | 'drum' | 'shaker';

/** What every block has. */
export interface BlockBase {
  /** Seconds before it starts. Default 0. */
  delay?: number;
  /** Default 1. */
  gain?: number;
  /** 0 to 1: how much variants differ. Default 0.3. Variant 0 keeps the pitch as written. */
  vary?: number;
}
/** One blow on a body. */
export interface StrikeBlock extends BlockBase { kind: 'strike'; material: MaterialName; size?: number; pitch?: number; force?: number; damp?: number }
/** Many small blows at random times, bunched toward the start. */
export interface ScatterBlock extends BlockBase { kind: 'scatter'; material: MaterialName; count?: number; over?: number; size?: number; spread?: number; force?: number; fall?: number }
/** Blows on one body that follow each other at a rate that rises and falls. */
export interface ScrapeBlock extends BlockBase { kind: 'scrape'; material: MaterialName; length?: number; size?: number; rate?: number; peak?: number; force?: number }
/** Noise through a moving band filter. */
export interface FlowBlock extends BlockBase { kind: 'flow'; length?: number; low?: number; high?: number; sway?: number; 'sway-rate'?: number; attack?: number; decay?: number }
/** One oscillator with an envelope. */
export interface ToneBlock extends BlockBase {
  kind: 'tone'; wave?: Wave; pitch?: number; slide?: number; attack?: number; hold?: number; decay?: number; cutoff?: number;
  /** A fraction of the pitch at that moment, not Hz: 0.04 swings 620 Hz by about 25 each way. */
  vibrato?: number;
  'vibrato-rate'?: number; repeat?: number; gap?: number;
}
export type Block = StrikeBlock | ScatterBlock | ScrapeBlock | FlowBlock | ToneBlock;

export interface SoundSpec {
  /** Played together, each after its own delay. At least one. */
  blocks: Block[];
  /** Default 1, at most 16. */
  variants?: number;
  /** Seconds of loop. 0 (the default) for a sound that ends. */
  loop?: number;
  /** Loudness target in dB: the loudest 50 ms. Default -14. */
  level?: number;
}

export interface StyleSpec {
  /** 0 dark to 1 bright, default 0.5: tilts the balance of high to low by up to 6 dB each way. */
  brightness?: number;
  /** 0 clean to 1 rough, default 0.3: more contact noise and looser mode tuning. */
  roughness?: number;
  /** Multiplies ring times. Default 1. */
  ring?: number;
  /** For tunes. Defaults 'C' and 'major'. */
  key?: string;
  scale?: ScaleName;
  /** Echo mixed into tunes, 0 to 1. Default 0.3. Sounds stay dry: the engine adds the echo of a place. */
  echo?: number;
}

export interface LayerSpec {
  id: string;
  /** The intensity this layer joins at. The library passes it through and gives it no meaning. */
  from?: string;
  instrument: InstrumentName;
  /** One bar of equal steps: `x` a note, `X` a louder note, `.` a rest. Default 'x': one note a bar. */
  pattern?: string;
  /** 'root', 'chord', 'scale', or degrees such as '1 3 5 . 8'. Default 'chord'. */
  notes?: string;
  /** Default 4. Octave 4 holds middle C. */
  octave?: number;
  gain?: number;
  /** -1 left to 1 right. Returned to the engine, not applied. */
  pan?: number;
}

export interface TuneSpec {
  /** Beats a minute. Default 90. */
  tempo?: number;
  /** Default 4. */
  beats?: number;
  /** Default 8. The whole tune may last at most 60 seconds. */
  bars?: number;
  /** One chord a bar, repeated to fill the bars: roman numerals, lower case for minor. Default 'I'. */
  chords?: string;
  /** Default -18: the loudness of all layers together, as the loudest 400 ms. */
  level?: number;
  /** One to eight. */
  layers: LayerSpec[];
}

export interface RenderOptions {
  /** A 32-bit unsigned integer. Default 1. */
  seed?: number;
  /** 0 to spec.variants - 1. Sounds only. Default 0. */
  variant?: number;
  /** Samples per second. Default 44100. */
  rate?: number;
}
export type TuneOptions = Omit<RenderOptions, 'variant'>;

export interface SoundResult {
  key: string;
  rate: number;
  /** Mono, each from -1 to 1, in a buffer of its own so a worker can transfer it. */
  samples: Float32Array<ArrayBuffer>;
  /** True when the samples join end to start. */
  loop: boolean;
}

export interface LayerResult { id: string; from: string; pan: number; samples: Float32Array<ArrayBuffer> }
export interface TuneResult {
  key: string;
  rate: number;
  /** Every layer has the same number of samples and joins end to start. */
  layers: LayerResult[];
}

/** One field of a spec, as data. */
export interface Field {
  /** `list`: an array of blocks or layers, `min` to `max` of them. */
  type: 'number' | 'integer' | 'text' | 'choice' | 'list';
  /** Absent when the field is required. */
  default?: number | string;
  min?: number;
  max?: number;
  /** choice: the allowed values. */
  values?: readonly string[];
  /** text: what it must look like, in words. */
  form?: string;
  help: string;
}
export type Fields = Readonly<Record<string, Field>>;
export interface SpecFields {
  sound: Fields;
  /** What every block has. A block of kind k takes `block` and `blocks[k]` together. */
  block: Fields;
  blocks: Readonly<Record<Block['kind'], Fields>>;
  tune: Fields;
  layer: Fields;
  style: Fields;
  options: Fields;
}

/** A check's result, in the shape of the repo's other checks. */
export interface Check { id: string; status: 'pass' | 'fail' | 'flag' | 'skip'; detail: string }
