// display-engine/audio: sound over the Web Audio API, with cues generated from parameters in audio.kdl, four volume
// buses, voice limits, 3D positioning, music with crossfade, sounds from game events and captions
// (docs/design/E9-audio.md).

export {
  CueKind, MusicKind, AudioSettingsKind, AUDIO_KINDS, audioContent, WAVES, BUSES, CUE_BUSES, type Wave, type Bus,
} from './kinds.ts';
export {
  renderCue, cueLength, layerLength, layerSpan, seedOf, randomStream, rms, samplesHash, type CueRecord, type SynthLayer,
} from './synth.ts';
export { VoicePool, variation, type Voice } from './voices.ts';
export { SoundOn, SoundRequested, MusicRequested, PlaySound, PlayMusic, StopMusic, audioSim } from './sim/index.ts';
export { audioPlugin, type AudioPlugin, type AudioOptions, type AudioStats } from './plugin.ts';
