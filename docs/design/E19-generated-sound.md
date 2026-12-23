# E19: play generated sound and music

- **Purpose:** Build phase E19: sounds and tunes from `soundgen` written in KDL, made in the workers, played through the
  parts E18 built, with music that rises and falls with the game.
- **For:** The session that builds E19, and E20 (the listening page), which reads the same records and keys.
- **Version:** 1, 2026-12-23. Status: built 2026-12-23 (sections 6 to 8).
- **Read first:** [the plan](../PLAN.md) phase E19, [the E18 design](E18-sound-playback.md), Part D of
  [the soundgen handoff](../handoff/image_tools-soundgen-S1-S3.md), and section 3 of
  [the 0.16.0 findings](../findings/artgen-v0.16.0.md).

## 1. Summary

`soundgen` 0.1.0 becomes a dependency of the engine. Seven decisions shape the phase:

1. **The KDL fields are built from the library's `FIELDS`,** not typed out again. Names, types and defaults cannot drift,
   and a field the library adds appears by itself. A test still writes every field in KDL and compares.
2. **A cue names a sound.** `cue "clash" … sound="sword-hit"` keeps everything a cue already decides (bus, distance, voices,
   caption, echo) and takes its samples from the `sound` record. A cue has `synth` layers or a `sound`, never both.
3. **Mistakes stop the content build.** Kinds gain an optional `check`. The library itself checks each `sound`, `tune` and
   `sound-style`, so a bad chord is an error with a file and line, not a silent sound in the game.
4. **Every variant is made before the level starts,** as its own request with its own key. Each play takes a variant at
   random, never the one before.
5. **A tune is one source with one channel a layer.** Its layers cannot drift apart, and changing their loudness never
   restarts it. That is how the tune keeps its place.
6. **Intensities are records with a level.** A layer plays when its `from` is at or below the current intensity. As
   `from` is a reference, a misspelled one is an error.
7. **The library's keys are the engine's keys.** E20 can store an approval against them.

## 2. Content

```kdl
sound-style "default" roughness=0.4 key="D" scale="minor"

sound "sword-hit" variants=6 {
    strike "metal" pitch=620 damp=0.75
    strike "metal" pitch=1130 damp=0.5 gain=0.6 delay=0.004
}
cue "clash" bus="effects" volume=0.5 spatial=#true voices=4 sound="sword-hit"

tune "last-stand" tempo=132 bars=8 chords="i i VI VII" {
    layer "pad" instrument="pad" octave=3
    layer "drums" from="fight" instrument="drum" pattern="X..xX..."
}
music "battle" tune="last-stand" volume=0.5 fade=2

level "pit" {
    on "level-loaded" {
        play-music "battle"
        music-intensity "calm"
    }
    on "wave-started" {
        music-intensity "fight"
    }
}
```

| Part | Fields |
|---|---|
| `sound` kind | `FIELDS.sound`, with a child node for each block, named by its kind. `style` names a `sound-style` (empty: `default`) |
| `sound-style` kind | `FIELDS.style`. The record `default` is the game's; without one the library's defaults hold |
| `tune` kind | `FIELDS.tune`, with a `layer "<id>"` child node each. `style` as above, so tunes can have keys of their own |
| `intensity` kind | `level` (0), `fade` s (1: the time to change to this intensity). The starter layer has `calm` 0, `explore` 1 and `fight` 2 |
| `cue` | gains `sound` |
| `music` | gains `tune`. It names one of `cue`, `tune` and `file` |
| `music-intensity` action | `intensity` (argument), `fade` (below 0: the intensity's own). It raises `intensity-requested` |

**Two differences from the library.** `material` and `instrument` have no default there, so in KDL they are `#null` until
written, and leaving one out is an error. A layer's `from` is a reference, not free text.

**Block order.** The engine passes blocks grouped by kind, in the library's order of kinds, and in file order inside each.
Blocks play together, so order is not heard, but a block's place seeds its random numbers: adding a `strike` gives later
blocks other details.

**Level.** `level` on a sound fixes its loudness, and the cue's `volume` then scales it as it plays, so tuning a volume makes
nothing again.

## 3. The page

```ts
audio.intensity('fight');            // or with a fade in seconds: what the action does
audio.stats().intensity              // the current intensity
audio.stats().tune                   // { at: seconds into the loop, layers: { pad: 1, drums: 0.4 } }, or null
```

- `audio/generated.ts` holds the kinds and turns records into specs. `audio/render.ts` gains `sound` and `tune` requests, so
  the bank, the cache, the pool and the worker job need no new parts.
- The seed is the FNV-1a hash of the record's id, as the handoff says.
- `audio/tune.ts` plays a tune: one source, a channel splitter, and a gain and a stereo panner for each layer.
- The intensity starts at the lowest and stays when the track or the level changes. A level that wants a certain one
  sets it when it loads.
- If the library refuses a request at run time, which only content that skipped the build check can cause, that sound is
  silent, one warning names it, and its caption still shows.

## 4. Checks

In Node: KDL fields against `FIELDS`; each kind of mistake refused at its line; a record's spec and key equal a direct
call of the library; a level's sounds include every variant and tune; variants never repeat twice running; which layers an
intensity opens; a refused request is silent.

In the browser, in the arena: the first wave raises the intensity, the fight layers come in, and the tune's place moves on
with the clock from one source; no sound renders during play; the page fetches no audio file; leaving returns every count.

The arena becomes the example with generated effects and music.

## 5. Left open

- A change of intensity fades at once. It does not wait for the next bar.
- The music and its intensity are not saved with a game, as the track was not before.

## 6. What was built

| Part | Where |
|---|---|
| `sound`, `sound-style`, `tune` and `intensity` kinds, specs from records, the variant picker | `packages/engine/src/audio/generated.ts` |
| `sound=` on `cue`, `tune=` on `music` | `audio/kinds.ts` |
| `music-intensity` and `intensity-requested` | `audio/sim/index.ts` |
| `sound` and `tune` requests, keyed by the library | `audio/render.ts` |
| The tune player | `audio/tune.ts` |
| Variants, styles, intensity and the new `stats` | `audio/plugin.ts` |
| `check` on a kind, and the error `E-VALUE` | `core/schema.ts`, `content/compile.ts` |
| Starter intensities `calm`, `explore`, `fight` | `packages/engine/content-audio/audio.kdl` |
| Generated effects and music in the arena | `examples/arena/content/audio.kdl`, `levels/pit.kdl` |
| Node tests | `audio/generated.test.ts` |
| Browser checks (`npm run accept:generated-sound`) | `tests/accept/generated-sound.spec.ts` |

The arena's tune and four of its sounds are from `soundgen`'s bench set. The rest are new or carry over the old cues'
numbers. All pass the library's own checks.

In one run each on the build machine, the arena's first visit took 1.5 s to be ready, against 0.8 s with its old sounds.
The second visit, from the cache, took 0.5 s against 0.4 s. The music's level rose from 0.019 to 0.031 when a wave began,
before the track's `volume` was raised from 0.5 to 0.8.

## 7. Where it differs from the design

- **"Leaving returns every count"** is checked by ending the music and letting the sounds finish. The arena has one level,
  so there is no other to leave for.

## 8. What was not done

- Section 5: changes of intensity on the bar, and saving the music with a game.
- Only the arena uses generated sounds. The starter cues and the other examples keep their `synth` layers.
- A tune is held as 32-bit samples for each layer: the arena's 14.5 seconds in five layers take 13 MB. The longest allowed,
  60 seconds in eight layers, would take 85 MB, most of the 100 MB sound cache.
- Whether the arena sounds right is for a person to judge. The checks measure levels and faults only.
