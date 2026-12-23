// The audio module's content kinds (docs/design/E9-audio.md section 2.1): cues made of synth layers, music tracks and
// the module's settings. Every number a sound needs is here, so a sound is tuned in KDL.

import { defineKind, t, type Plugin } from '../core/index.ts';
import { IntensityKind, SoundKind, SoundStyleKind, TuneKind } from './generated.ts';
import { audioSim } from './sim/index.ts';

export const WAVES = ['sine', 'square', 'triangle', 'saw', 'noise'] as const;
export type Wave = (typeof WAVES)[number];

/** The buses a cue can play on. `master` is above them all and has no cues of its own. */
export const CUE_BUSES = ['effects', 'music', 'interface'] as const;
export const BUSES = ['master', ...CUE_BUSES] as const;
export type Bus = (typeof BUSES)[number];

/** One layer of a generated sound: a wave with an envelope, a pitch slide, vibrato and an optional low-pass. */
export const synthLayer = t.struct({
  wave: t.oneOf(...WAVES),
  /** Hz at the start. For noise, the value changes 32 times a period. */
  pitch: t.num(440),
  /** Hz added over the layer's length. */
  slide: t.num(0),
  delay: t.num(0),
  attack: t.num(0.01),
  hold: t.num(0),
  decay: t.num(0.2),
  volume: t.num(1),
  /** A one-pole low-pass in Hz. 0: none. */
  cutoff: t.num(0),
  /** Pitch wobble as a fraction of the pitch, and its rate in Hz. */
  vibrato: t.num(0),
  vibratoRate: t.num(6),
  /** The layer plays this many times, `gap` seconds apart after each ends. */
  repeat: t.int(1),
  gap: t.num(0),
});

/** A sound: generated layers or a `sound` record, the bus it plays on, how it varies and how many may play at once. */
export const CueKind = defineKind('cue', {
  bus: t.oneOf(...CUE_BUSES),
  volume: t.num(1),
  spatial: t.bool(),
  /** Full volume inside `near` metres, silent past `far`. */
  near: t.num(1),
  far: t.num(30),
  /** The most voices of this cue at once. One more stops the oldest. */
  voices: t.int(4),
  /** Text shown while it plays, for players who cannot hear it. */
  caption: t.ref('text', ''),
  synth: t.list(synthLayer, { each: 'synth' }),
  /** The generated sound it plays (E19), in place of `synth` layers. */
  sound: t.ref('sound', ''),
  /** Each play's pitch and volume vary by up to these fractions. */
  vary: t.struct({ pitch: t.num(0), volume: t.num(0) }),
}, {
  check: (cue) => (cue.synth.length > 0 && cue.sound !== '' ? ['write synth layers or sound=, not both'] : []),
});

/** A music track: a generated tune (E19), a generated cue looped, or a file under the asset base. */
export const MusicKind = defineKind('music', {
  cue: t.ref('cue', ''),
  tune: t.ref('tune', ''),
  file: t.str(''),
  volume: t.num(1),
  loop: t.bool(true),
  /** Seconds to crossfade into this track. */
  fade: t.num(1.5),
}, {
  check: (m) => ([m.cue, m.tune, m.file].filter((v) => v !== '').length > 1 ? ['name one of cue, tune and file'] : []),
});

/**
 * An echo for a place (E18 design note 2): what an `echo-zone` names. It is generated from these numbers, as cues are.
 */
export const EchoKind = defineKind('echo', {
  /** Seconds until the echo has faded by 60 dB. */
  seconds: t.num(1.5),
  /** Seconds before the first reflection: longer in a larger place. */
  delay: t.num(0.02),
  /** How loud the echo is against the direct sound. */
  level: t.num(0.35),
  /** A low-pass in Hz for what the walls send back. 0: none. */
  cutoff: t.num(4000),
  /** Seconds to crossfade into this echo. */
  fade: t.num(0.5),
});

/** The module's own numbers. The plugin reads the record `default`. */
export const AudioSettingsKind = defineKind('audio-settings', {
  /** The most voices of all cues at once. */
  voices: t.int(24),
  /** The most looping sources that sound at once, the nearest first. They do not count towards `voices`. */
  loops: t.int(8),
  /** What cues render at. */
  sampleRate: t.int(44100),
  /** The shortest time a caption shows, in seconds. */
  captionTime: t.num(2.5),
});

export const AUDIO_KINDS = [CueKind, MusicKind, EchoKind, AudioSettingsKind, SoundKind, SoundStyleKind, TuneKind, IntensityKind];

/** The audio kinds and simulation parts, for `content.config.ts` and Node tests. `audioPlugin()` brings the same. */
export const audioContent: Plugin = { name: 'audio', kinds: AUDIO_KINDS, ...audioSim };
