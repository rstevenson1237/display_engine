# E18: finish sound playback

- **Purpose:** Build phase E18: cues rendered in the worker pool and cached before a level starts, sounds that follow
  their entity, looping sources on entities and places, echo by place, and more than one event sound per entity.
- **For:** The session that builds E18, and E19, which plays `soundgen`'s sounds through the same parts.
- **Version:** 1, 2026-12-22. A short note: the plan marks E18 as a Sonnet phase with no Opus design step. Status:
  built 2026-12-22 (sections 6 to 8).
- **Read first:** [the plan](../PLAN.md) phase E18, [the E9 design](E9-audio.md), and
  [the E7 design](E7-generation.md) section 3.4 (the worker pool and the results cache).

## 1. Summary

Sound stays client work: the sim gains data only, and nothing a sound does reaches the world. Six decisions shape it:

1. **A level's sounds are found by following references.** Starting from the level's blocks, generators, spawns and
   rules, `levelSounds` follows every `t.ref` field through prefabs, weapons, music and any other record until it
   reaches `cue` and `echo` records. A kit or game that names a cue in a `t.ref('cue')` field needs no code for this.
   Records of a kind that no field refers to, such as the kits' waves, are found by listing in code, so every level
   follows those too.
2. **They render before the level starts.** The plugin's `prepareLevel` sends each to a worker, or reads it from the
   cache, and `engine.loadLevel` waits. A rule's `load-level` changes level inside a tick, when nothing can wait, so the
   sounds of every level that the current one can lead to are prepared in the background once it has loaded.
3. **A sound nobody prepared still plays.** It renders on the page at once, as in E9, and its id is listed in
   `stats().late`. The browser checks hold that list empty.
4. **A voice keeps the entity it came from** and moves with its drawn position each frame. If the entity goes, a
   one-shot sound finishes where it was.
5. **A looping source is data on an entity.** Only sources in earshot hold a voice: the nearest `voices` of each cue, and
   `loops` of all cues. Loops have a limit of their own, so a burst of shots cannot stop a fire.
6. **Echo belongs to the listener's place.** An `echo-zone` names an `echo` record. The effects bus sends to a convolver
   whose impulse response is generated from that record. Moving between zones crossfades.

## 2. Content

```kdl
echo "cave" seconds=2.8 delay=0.04 level=0.5 cutoff=2600

prefab "torch" {
    sounds {
        loop "fire"
        on "damaged" "hiss" field="entity"
        on "landed" "clatter"
    }
}
prefab "cavern" {
    echo-zone "cave" {
        size 20 6 20
    }
}
```

| Part | Fields |
|---|---|
| `sounds` component | `on "<event>" "<cue>"`, any number, with `field` (which entity field of the event must name this entity; empty: any) and `at` (a point field of the event to play at). `loop "<cue>"`, any number. `sound-on` keeps working, and an entity may have both |
| `echo` kind | `seconds` (1.5: until the echo has faded by 60 dB), `delay` s (0.02: before the first reflection), `level` (0.35: against the direct sound), `cutoff` Hz (4000: what the walls let through), `fade` s (0.5: the crossfade into this echo) |
| `echo-zone` component | `echo` (argument), `size` (a box standing on the entity's origin and turned with it, as shapes do; 0 0 0: everywhere). The smallest zone that holds the listener wins |
| `audio-settings` | gains `loops` int (8: looping sources that sound at once) |

A place with a sound is an entity with `sounds` and no drawing. The starter layer gains the echoes `room`, `hall` and
`cave`.

## 3. The page

```ts
audioPlugin({ ui, procgen });                       // procgen: share its workers; without it audio makes one of its own
audio.play('horn', { entity });                     // follows the entity; `at` still fixes a point
audio.sides('effects')                              // [left, right] RMS, for checks
audio.stats()                                       // gains loops, sources, echo, and how sounds were rendered
```

- `audio/names.ts` finds a level's sounds. `audio/bank.ts` holds rendered samples by key, with the pool and the
  cache behind it. `audio/echo.ts` renders impulse responses and drives the convolvers. All but the convolvers are tested
  in Node.
- A sound's key hashes the synth's version, its id, its numbers and the sample rate, so an edited cue is a new sound.
- `procgen/serve.ts` answers a new `sound` job, so a game's own worker entry needs no change.
- When a level loads, the bank drops every sound that neither it nor its neighbours name.
- While the game is paused, loops fall silent. Music plays on, as before.
- The echo returns into the effects bus before its volume, so the volume setting and the meter cover both. Interface
  sounds and music have no echo.

## 4. Checks

In Node: the walk finds cues through prefabs, children, overrides, rules, `after`, `emit`, music and weapons, and lists
neighbouring levels; every example level's sounds exist; the bank prepares through a worker, then the cache, falls back to
the page when a worker fails, and drops what is no longer wanted; impulse responses repeat, decay and differ by side; loop
choice keeps to its limits and does not flicker.

In the browser (`tests/accept/sound-playback.spec.ts`, the sandbox's new `sounds` level), the plan's accept list:

1. No cue the level's content names renders on the main thread during play, there and in crypt, arena, depths and skirmish.
2. A moving source changes its left and right levels.
3. A looping source stops and is released with its entity.
4. The same cue rings longer in a place with echo.
5. Loading the level again and leaving it returns every count to where it began.

## 5. Left open

- Doppler, and walls that muffle a sound (occlusion).
- An echo for each source's own place. One echo plays at a time, the listener's.

## 6. What was built

| Part | Where |
|---|---|
| `sounds` (event sounds and loops) and `echo-zone` | `packages/engine/src/audio/sim/index.ts` |
| The `echo` kind, `loops` in `audio-settings` | `audio/kinds.ts` |
| The walk that finds a level's sounds, and the levels it leads to | `audio/names.ts` |
| Sound requests, their keys, impulse responses | `audio/render.ts` |
| Rendered sounds by key: worker, cache, late list, release | `audio/bank.ts` |
| The `sound` job | `procgen/pool.ts`, `procgen/serve.ts` |
| Zones and crossfading convolvers | `audio/echo.ts` |
| The choice of looping sources | `audio/voices.ts` |
| Following, loops, echo, preparing levels, `sides`, new `stats` | `audio/plugin.ts` |
| Starter echoes `room`, `hall`, `cave` | `packages/engine/content-audio/audio.kdl` |
| The `sounds` level, on the sandbox's Levels menu in English and French | `examples/sandbox/content/` |
| Node tests | `audio/playback.test.ts` |
| Browser checks (`npm run accept:sound-playback`), and `late` held empty in the play-throughs of crypt, arena, depths and skirmish | `tests/accept/` |

In one run on the build machine, the sandbox's chime stayed above the check's floor for 634 ms in the open and 2,448 ms in
the cave.

## 7. Where it differs from the design

- **Records found by listing.** The arena's play-through failed at first: its enemies come from `wave` records, which
  kit code finds by their set's name, so no reference led to their sounds. The walk now also starts from every record of a
  kind that no reference field points to.
- **`sound-requested` takes a `cue` reference.** It was plain text. A rule that emits it by hand is now checked and followed.
- **`weaponSounds` follows the shooter.** It used to fix the sound where the shot was fired.
- **An entity with a parent sounds where it is.** E9 read its local position as if it were a world position.

## 8. What was not done

- Section 5: Doppler, occlusion, and an echo for each source.
- A new sound for an entity that game code makes from an id held as plain text is not found ahead of play. It plays, and
  `late` lists it.
- Music files are still fetched when their track starts.
- No example game but the sandbox uses loops or echo yet. Crypt and depths are the natural first ones.
- Whether the starter echoes sound right is for a person to judge. The checks measure levels only.
