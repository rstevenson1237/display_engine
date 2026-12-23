# artgen-v0.16.0: maps and the first soundgen, imported and audited

- **Purpose:** What this image_tools release changes for the engine, and how its new `soundgen` library compares with
  the handoff.
- **For:** Robert, and the sessions that build E19 (generated sound and music) and E20 (the listening page).
- **Version:** 1, 2026-12-23. The release is
  [`artgen-v0.16.0`](https://github.com/rstevenson1237/image_tools/releases/tag/artgen-v0.16.0) (image_tools commit
  `099ab89`): `artgen-generate` 0.16.0, `artgen-mapgen` 0.15.0, `artgen-runtime` 1.6.0 (unchanged) and, new, `soundgen`
  0.1.0. The [last audit](artgen-v0.15.0.md) covers 0.15.0.

## 1. Summary

Nothing blocks the engine and nothing in it had to change but version numbers. The release is mostly map drawing, which
the engine does not use, and `soundgen`, which it did not use yet. **E19 and E20 are now unblocked.**

## 2. What changes for the engine

| Library | Change | Effect on the engine |
|---|---|---|
| `artgen-runtime` | None. Only the README in the package differs | None |
| `artgen-generate` | Its hash functions moved to another package | None. `GENERATION` is still 1 and the stored keys hold, so cached models stay valid |
| `artgen-mapgen` | Labels, ships, water, open rooms, shafts, turned grids, settlements | Dungeons are the same (below), but are made again once, because the mapgen version is part of their cache key |

180 generated dungeons (60 seeds at three shares of cave rooms), the crypt fixture and the terrain fixture gave the same
layout and floor grid under mapgen 0.14.1 and 0.15.0. The committed recipes (the barrel at variants 0, 1, 5 and 20, and the crypt kit)
gave the same bytes under `artgen-generate` 0.15.0 and 0.16.0.

**New things a dungeon file can now hold.** The dungeon generator reads such files, but gives these no meaning of their
own. No test covers them:

- `rooms[].fill: "open"`, a room under the sky, is floor like any other. A level with `ceiling=#true` would roof it.
- `rooms[].flooded` and `hulls` are ignored.
- The exits `shaft-up` and `shaft-down` become anchors (`shaft-down-1`) and can place a prefab, as stairs do.

## 3. soundgen 0.1.0 against the handoff

The spec is [the handoff](../handoff/image_tools-soundgen-S1-S3.md). image_tools' `docs/SOUNDGEN.md` is the same document
with "Built" sections added; read those before designing E19.

Checked here in Node, with the released file: it exports the seven names of Part D plus `VERSION` and `GENERATION`
(1), it is 28 KB against a budget of 60, its 25 bench sounds and 10 bench tunes pass their own checks, a sound rendered
twice gives the same bytes, returned keys equal `soundKey` and `tuneKey`, a tune's layers have equal lengths, and a
misspelled field is refused by name. Not checked here: Chromium, or how anything sounds. image_tools records matching samples in
Chromium 159, and that Robert listened to the bench set on 2026-12-22.

What E19 should know, from image_tools' notes:

| Point | What was built |
|---|---|
| Variants | Variant 0 keeps the written pitch and the others spread around it. A sound's samples depend on how many `variants` it has |
| `tone` | Follows the engine's own synth for `vibrato` (a fraction of the pitch), `repeat` and `cutoff`. Saw and square are smoothed, so the engine's may sound slightly brighter |
| Loops | A `flow` or `scatter` at least as long as its `loop` goes round it with no join. Wind and rain need this |
| `scrape` | Does not slide in pitch: the spec has no field for it |
| Limits beyond the handoff | `loop` is 0 or at least 0.05 s, `scatter` at most 400 pieces, a sound at most 32 blocks |
| `FIELDS` | Grouped as `sound`, `block`, `blocks.<kind>`, `tune`, `layer`, `style`, `options` |
| `from` on a layer | Comes back as an empty string when not given |
| Checks | `checkSound` and `checkTune` take an optional third argument, the seed and rate |

## 4. What the engine took

- The three library URLs, in the engine and the smoke example, and `MAPGEN_VERSION`.
- The `artgen-dist-v0.16.0` tag for new games (`ARTGEN_DIST` and the starter skill).
- `soundgen` was not installed with this update. [Phase E19](../design/E19-generated-sound.md) installed it.
- The committed art fixtures are unchanged: art output did not change.
- All four [open findings for artgen](artgen-upstream.md) still stand. The code and examples they name did not change.
