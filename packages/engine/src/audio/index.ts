// display-engine/audio: sound over the Web Audio API, with cues generated from parameters in audio.kdl, four volume
// buses, voice limits, 3D positioning, music with crossfade, sounds from game events and captions
// (docs/design/E9-audio.md), and sounds rendered before a level starts, sources that move and loop, and echo by place
// (docs/design/E18-sound-playback.md), and sounds and layered music that the soundgen library generates
// (docs/design/E19-generated-sound.md). `approvals.ts` holds which of those a person has approved
// (docs/design/E20-listening-page.md).

export {
  CueKind, MusicKind, EchoKind, AudioSettingsKind, AUDIO_KINDS, audioContent, WAVES, BUSES, CUE_BUSES, type Wave, type Bus,
} from './kinds.ts';
export {
  renderCue, cueLength, layerLength, layerSpan, seedOf, randomStream, rms, samplesHash, SYNTH_VERSION, type CueRecord, type CueSamples, type SynthLayer,
} from './synth.ts';
export {
  SoundKind, SoundStyleKind, TuneKind, IntensityKind, BLOCK_KINDS, DEFAULT_STYLE, styleIn, soundSpec, tuneSpec, VariantPicker, type SoundRecord, type TuneRecord,
} from './generated.ts';
export { layersAt, type TuneLayer } from './tune.ts';
export { VoicePool, variation, chooseLoops, type Voice, type LoopCandidate } from './voices.ts';
export {
  renderEcho, renderSound, checkRequest, cueRequest, echoRequest, soundRequests, tuneRequest, soundKey, type SoundRequest, type EchoRecord, type EchoSamples,
} from './render.ts';
export {
  LISTEN_TYPES, listenItems, recipeRequest, canRemake, stateOf, applyAnswer, alreadyHolds, answersText, parseAnswers, approvalsText, parseApprovals,
  noApprovals, approvalWarnings, type ListenType, type Recipe, type ListenItem, type Approval, type Remark, type Entry, type Approvals,
  type Answer, type ItemState, type Check,
} from './approvals.ts';
export { levelSounds, type SoundNames } from './names.ts';
export { SoundBank, type BankStats, type BankOptions } from './bank.ts';
export { echoAt } from './echo.ts';
export { SoundOn, Sounds, EchoZone, SoundRequested, MusicRequested, IntensityRequested, PlaySound, PlayMusic, StopMusic, MusicIntensity, audioSim } from './sim/index.ts';
export { audioPlugin, type AudioPlugin, type AudioOptions, type AudioStats } from './plugin.ts';
