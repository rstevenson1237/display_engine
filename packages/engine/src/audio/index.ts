// display-engine/audio: sound over the Web Audio API, with cues generated from parameters in audio.kdl, four volume
// buses, voice limits, 3D positioning, music with crossfade, sounds from game events and captions
// (docs/design/E9-audio.md), and sounds rendered before a level starts, sources that move and loop, and echo by place
// (docs/design/E18-sound-playback.md).

export {
  CueKind, MusicKind, EchoKind, AudioSettingsKind, AUDIO_KINDS, audioContent, WAVES, BUSES, CUE_BUSES, type Wave, type Bus,
} from './kinds.ts';
export {
  renderCue, cueLength, layerLength, layerSpan, seedOf, randomStream, rms, samplesHash, SYNTH_VERSION, type CueRecord, type CueSamples, type SynthLayer,
} from './synth.ts';
export { VoicePool, variation, chooseLoops, type Voice, type LoopCandidate } from './voices.ts';
export {
  renderEcho, renderSound, cueRequest, echoRequest, soundKey, type SoundRequest, type EchoRecord, type EchoSamples,
} from './render.ts';
export { levelSounds, type SoundNames } from './names.ts';
export { SoundBank, type BankStats, type BankOptions } from './bank.ts';
export { echoAt } from './echo.ts';
export { SoundOn, Sounds, EchoZone, SoundRequested, MusicRequested, PlaySound, PlayMusic, StopMusic, audioSim } from './sim/index.ts';
export { audioPlugin, type AudioPlugin, type AudioOptions, type AudioStats } from './plugin.ts';
