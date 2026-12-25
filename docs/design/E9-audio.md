# E9: audio

- **Purpose:** Build phase E9: the `audio` module (volume buses, sound cues with variation and voice limits, 3D
  positioning, music with crossfade, sounds generated from parameters, sounds triggered by game events, captions for
  cues), with cues read from `audio.kdl` and a starter set of generated sounds. Wire it into E8's volume settings, and
  give the 2D layer the captions that E8 left to this phase.
- **For:** The session that builds E9, and the kits and example games that play sounds (E11, E13, E14).
- **Version:** 1, 2026-12-09. Status: built 2026-12-09 (sections 8 to 10).
- **Read first:** [the plan](../PLAN.md) sections 4.1 (decision 6), 5.4, 6.4 and phase E9, and
  [the E8 design](E8-ui-and-flow.md) sections 2.1, 2.2 and 10. The plan marks E9 as a Sonnet phase, so this is the
  short note that 11.1 asks for. It changes no earlier note.

## 1. Summary

Sound is client work. The sim never plays a sound: it raises events, and the audio plugin hears them after the tick
and plays what content says. Nothing it does reaches the world, so replays and state hashes are untouched by whether
a player has speakers.

Five decisions shape the rest:

1. **Sounds are rendered to samples in plain TypeScript, not built from Web Audio nodes.** A cue's `synth` layers are
   rendered once into a `Float32Array` at a fixed sample rate by a pure function (`renderCue`), with noise from a
   random stream seeded by the cue's id. The same cue renders to the same samples in Node and in every browser, so
   the plan's "same non-silent samples each time" is a Node test. The browser wraps the samples in an `AudioBuffer`
   once and plays it through a buffer source per voice. Pitch variation is the source's playback rate; volume
   variation is the voice's gain.
2. **Game events trigger sounds through content, in two ways.** A `sound-on "<event>" cue=` component on an entity
   plays its cue when an event of that name names the entity in any entity field (Appendix B's warden). A level rule's
   `play-sound "<cue>"` action (with an optional entity to place it), `play-music "<track>"` and `stop-music` raise
   the events `sound-requested` and `music-requested`, which the plugin hears. The component, the actions and the events are simulation code in
   `audio/sim/`; the rest of the module is client code.
3. **Buses are fixed: master, music, effects, interface.** Each is a gain node with a meter (an analyser) after it;
   the three content buses feed master, master feeds the speakers. Volume settings from E8 (`effect="volume"
   bus="<bus>"`) set the bus gains at start and on every change. The meters let checks read real output per bus.
4. **Captions are a ui feature the audio plugin calls.** A cue may name a `caption` text. When it plays, the plugin
   asks the ui to show that text for the cue's length or the caption time, whichever is longer. The ui shows captions
   in a layer of their own, in the current language, unless a setting with `effect="captions"` is off.
5. **No audio device means no sound and nothing else.** If the browser has no `AudioContext`, or making one fails,
   the plugin is disabled: `play` returns false, meters read 0, captions still show (a deaf player with no speakers
   still wants them), and nothing throws. A context the browser holds suspended until the first gesture is resumed on
   the first key or pointer press.

## 2. The module

`display-engine/audio`, layer client, no simulation rules (already in `tools/boundaries/config.ts`), plus
`audio/sim/`, layer simulation with the simulation rules (added). Pure parts are tested in Node: `kinds.ts`,
`synth.ts` (rendering), `voices.ts` (voice limits and variation). `plugin.ts` builds the Web Audio graph and is covered
by the browser checks.

Content configs list `audioContent` (`display-engine/audio`) and, for the starter sounds, the `AUDIO_CONTENT` layer
from `display-engine/content/node` after `ENGINE_CONTENT`. The page lists `audioPlugin({ ui })` after the ui plugin.

### 2.1. Content kinds

```kdl
cue "grunt" bus="effects" spatial=#true near=1 far=20 voices=3 caption="caption-grunt" {
    synth wave="noise" attack=0.01 decay=0.18 pitch=180 slide=-60
    vary pitch=0.1 volume=0.15
}
cue "chime" bus="effects" volume=0.6 caption="caption-chime" {
    synth wave="sine" pitch=880 attack=0.005 decay=0.5
    synth wave="sine" pitch=1320 delay=0.08 attack=0.005 decay=0.45 volume=0.6
}
music "room-hum" cue="hum" volume=0.5 fade=1.5
music "theme" file="music/theme.ogg" volume=0.8 fade=2
audio-settings "default" voices=24 sample-rate=44100 caption-time=2.5
```

| Kind | Fields |
|---|---|
| `cue` | `bus` one of `effects`, `music`, `interface`; `volume` num (1); `spatial` bool; `near`, `far` num (1, 30: full volume inside `near`, silent past `far`); `voices` int (4: the most of this cue at once; a fifth stops the oldest); `caption` text id; `synth` children; `vary` with `pitch` and `volume` (fractions, 0) |
| `synth` (in a cue) | `wave` one of `sine`, `square`, `triangle`, `saw`, `noise`; `pitch` Hz (440); `slide` Hz over the layer's length (0); `attack`, `hold`, `decay` s (0.01, 0, 0.2); `delay` s (0); `volume` (1); `cutoff` Hz (0: no low-pass); `vibrato` fraction and `vibrato-rate` Hz (0, 6); `repeat` int (1) and `gap` s (0) |
| `music` | `cue` (a generated cue, looped) or `file` (under the asset base: music files are the one binary exception); `volume` (1); `loop` bool (true); `fade` s (1.5: the crossfade into this track) |
| `audio-settings` | `voices` int (24: all cues at once); `sample-rate` int (44100: what cues render at); `caption-time` s (2.5: the shortest a caption shows) |

Noise follows its pitch: the value changes 32 times a period, so a low pitch is a rumble and a high one a hiss.

### 2.2. Simulation parts (`audio/sim/`)

```kdl
prefab "hero" {
    sound-on "landed" cue="land"
}
on "trigger" sensor="pad" entered=#true {
    play-sound "chime" entity="pad"
}
on "level-loaded" level="room" {
    play-music "room-hum"
}
```

| Part | What |
|---|---|
| `sound-on` component | `event` (argument), `cue`. One per entity. |
| `play-sound` action | `cue` (argument), `entity` (optional: where a spatial cue plays). Raises `sound`. |
| `play-music` action | `track` (argument), `fade` (-1: the track's own). Raises `music-requested`. |
| `stop-music` action | `fade` (-1: the playing track's own). Raises `music-requested` with an empty track. |
| `sound-requested` event | `cue`, `entity` |
| `music-requested` event | `track` (empty: stop), `fade` |

### 2.3. What the page uses

```ts
const ui = uiPlugin({ input });
const audio = audioPlugin({ ui });            // after the ui: it reads volume settings and shows captions through it
createEngine({ plugins: [scenePlugin, …, input, ui, audio], … });
audio.enabled                                  // false with no audio device
audio.play('chime', { at: new Vector3(0, 1, 0) })   // client code may play cues itself, such as interface sounds
audio.music('theme'); audio.music(null)        // crossfade to a track, or fade out
audio.volume('effects'); audio.setVolume('effects', 0.5)
audio.level('effects')                         // the bus meter: RMS of the last 2048 samples, for checks
audio.stats()                                  // { voices, buffers, played, track }
```

The ui gains `ui.caption(textId, seconds)` and `ui.captions` (the captions showing), a `captions` setting effect, and
`ui.onSound(listener)`, which hears the flow's interface sounds: the flow record's `sound-move`, `sound-accept` and
`sound-back` cue ids, played when focus moves, an item is accepted and a screen closes. The audio plugin listens and
plays them.

### 2.4. Positioning

A spatial cue plays through a panner (HRTF off, linear distance between `near` and `far`) at the entity's position
when the event names one, or at `at`. The listener follows the drawn camera after each frame. Positions are read once,
when the voice starts: a moving source does not follow its entity in this phase.

## 3. Changes to earlier modules

- `ui`: the `captions` effect, `ui.caption`, `ui.captions`, `ui.onSound`, a `captions` layer, and the flow's three
  sound fields.
- `content/dev/node.ts`: `AUDIO_CONTENT`, the starter sounds' layer.
- `tools/boundaries/config.ts`: `audio/sim/` as simulation code.

## 4. The starter sounds

`packages/engine/content-audio/audio.kdl` holds cues a game can play or replace by id: `ui-move`, `ui-accept`,
`ui-back`, `jump`, `land`, `step`, `hit`, `pickup`, `chime`, `alarm`, `explosion`, `laser`, and the loop `hum`. They
name no captions, because captions are player-facing text and the engine owns no language; a game that wants one
replaces the cue in its own layer.

## 5. The sandbox

- `content/audio.kdl`: the sandbox's own versions of `land` and `chime` with captions, and the music track `room-hum`.
- The room level: the hero lands with `land`, the pad plays `chime` when entered, and `room-hum` starts when the level
  loads.
- Settings: the three volume buses that E8 made now act, and a captions toggle in the accessibility part.
- The flow plays `ui-move`, `ui-accept` and `ui-back`.

## 6. Checks

In Node (`packages/engine/src/audio/*.test.ts`): a cue renders to the same non-silent samples twice and after a fresh
module state, with a fixed hash; every wave renders within -1 to 1; noise differs between cues and repeats within one;
voice limits stop the oldest; variation stays in range; the sandbox's cues all render non-silent; the `sound-on`
component and both actions raise their events in a sim.

In the browser (`tests/accept/audio.spec.ts`, sandbox with `?loop=manual&ui=1&level=room`), the plan's accept list:

1. A game event produces output on its bus: walking onto the pad raises `trigger`, the rule raises `sound-requested`, and the
   effects bus meter reads above silence.
2. The volume setting changes it: with `volume-effects` at 0 the same sound reads silent on the effects bus; at 0.5
   it reads about half of the level at 1.
3. Its caption shows: the chime's caption is in the overlay while it plays, in the current language, and not with
   captions turned off.
4. With no audio device the module does nothing and nothing fails: with `AudioContext` removed before the page loads,
   the same walk raises the event, the caption shows, `audio.enabled` is false and the page logs no error.

## 7. Left open

- Sound sources that move while they play, Doppler and occlusion.
- Music made from patterns (plan 9.2) and a sound generator beside artgen (plan 9.2): the engine's synth covers
  effects until then.
- More than one `sound-on` per entity.

## 8. What was built

| Part | Where |
|---|---|
| The audio kinds (`cue` with `synth` layers and `vary`, `music`, `audio-settings`) and `audioContent` | `packages/engine/src/audio/kinds.ts` |
| Sounds rendered from parameters: five waves, envelope, slide, vibrato, low-pass, delay and repeats, seeded noise | `audio/synth.ts` |
| Voice limits per cue and in all, pitch and volume variation | `audio/voices.ts` |
| `sound-on`, `play-sound`, `play-music`, `stop-music`, `sound-requested`, `music-requested` | `audio/sim/index.ts` (simulation rules apply) |
| `audioPlugin`: four buses with meters, voices, panning, the listener on the drawn camera, music crossfade from a cue or a file, sounds from events, volume settings, captions and interface sounds through the ui, resume on the first gesture, and nothing with no device | `audio/plugin.ts` |
| Thirteen starter sounds and the `AUDIO_CONTENT` layer | `packages/engine/content-audio/audio.kdl`, `content/dev/node.ts` |
| Captions (`ui.caption`, `ui.captions`, the `captions` effect and layer), interface sounds (`ui.onSound`, the flow's `sound-move`, `sound-accept`, `sound-back`) | `ui/plugin.ts`, `ui/kinds.ts`, `ui/dom.ts` |
| Node tests: repeatable non-silent rendering with a fixed hash, ranges, seeding, timing, the low-pass, voices, variation, the kinds, every starter sound, the sim parts | `audio/audio.test.ts` |
| The sandbox: captioned `land` and `chime`, the room's hum, the pad's rule, the hero's `sound-on`, a captions setting in English and French, interface sounds | `examples/sandbox/content/` |
| Browser checks for the four accept items | `tests/accept/audio.spec.ts` (`npm run accept:audio`) |

## 9. Where it differs from the design

- **The music events and actions.** An empty reference is not valid KDL content, so stopping the music is its own
  action, `stop-music`, rather than `play-music ""`. The events are named `sound-requested` and `music-requested`, so
  they read as requests in a level's `on` rules.
- **Cue volume is part of the rendered samples.** The cue's `volume` scales the samples before they are clamped, so a
  cue's loudness is in its samples and its hash; variation and buses then act on the voice.
- **Volume changes are a 20 ms straight ramp**, not an exponential approach, so a bus set to 0 is silent at once and
  the check can measure true silence.
- **The sandbox's volume check plays the chime from client code** for its loud-and-half comparison, after checking
  that the game event itself is silent at volume 0; walking off and back onto the pad for each level would only make
  the check slower.

## 10. What was not done

- Sound sources that follow a moving entity, Doppler, occlusion and reverb (section 7).
- Pausing effects while the game is paused: voices already playing finish; new ones come only from events, and a
  paused game raises none.
- Music from patterns and a sound generator beside artgen (plan 9.2). Music files work through `music file=`, but
  the sandbox has none to check them with, so only the generated-cue path is checked in the browser.
- More than one `sound-on` per entity, and an `interface` volume setting in the sandbox (the bus exists).
- Captions that show the direction of a spatial sound.

## 11. Buses that always run, 2026-12-25

Chromium stops working on a bus that nothing plays into. A volume change still on its ramp was then lost: muting effects just as the
last one ended left the next one at full volume, in a third of tries timed to that moment. A silent source now plays into every bus.
`accept:audio` mutes around the end of a sound sixteen times. This was also why its volume check sometimes failed.
