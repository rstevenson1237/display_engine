# E24: maps, sound and sprites move into the engine

- **Purpose:** Move the code that the engine and the games already run on from `image_tools` into this repository: the terrain, dungeon
  and tile map generators with their symbols, the sound generator, and the sprite player.
- **For:** The session that builds E24, and anyone who later changes a generated map or sound.
- **Version:** 1, 2026-12-25. Status: built 2026-12-25 (sections 6 to 8).
- **Read first:** [the plan](../PLAN.md) phase E24. What the generators do is unchanged: [E7](E7-generation.md) and
  [E12](E12-levels-from-maps.md) say how levels use the maps, [E19](E19-generated-sound.md) how the engine uses the sounds, and
  [E3](E3-render-and-art.md) how it draws the sprites.

## 1. Summary

Robert decided on 2026-12-25 that this repository is the one home for games. The engine installed this code from `image_tools`
releases, so a fix to a map meant a release there, then a release here. After this phase it is changed, tested and released here.
Five decisions shape the move:

1. **Nothing it makes may change.** A map from a seed, a sound's samples and every stored key stay the same to the bit. Saves, replays
   and sound approvals depend on them. The code is therefore moved, not rewritten, and its tests come with it.
2. **It obeys this repository's compiler and boundary rules.** Meeting the stricter compiler takes only type annotations, which are
   gone at run time.
3. **It keeps its own shared helpers,** in `primitives`. `core` has random numbers and exact maths of its own, but swapping them in would
   change every map.
4. **The 3D model maker stays outside.** `artgen-generate` is still installed from an artgen release.
5. **It is published under MIT,** as the rest of the engine is.

## 2. Where it comes from

Everything comes from `rstevenson1237/image_tools` at commit `0b94d68`, which is artgen 0.17.0.

| Package there | Folder here | Layer | Import in a game |
|---|---|---|---|
| `artgen-mapgen` 0.16.0 | `maps/terrain`, `maps/dungeon`, `maps/tiles` | Simulation | `display-engine/maps/terrain`, `/maps/dungeon`, `/maps/tiles`, or all of them as `display-engine/maps` |
| `soundgen` 0.1.0 | `soundgen` | Core | `display-engine/soundgen` |
| `artgen-runtime` 1.6.0 | `sprites` | Client | `display-engine/sprites`, `/sprites/three`, `/sprites/canvas2d` |
| Part of `artgen-primitives` 0.17.0 | `primitives` | Core | None. It is internal |

A game that imported the old packages changes only the import:

| Before | After |
|---|---|
| `artgen-mapgen/map/index.js` | `display-engine/maps/terrain` |
| `artgen-mapgen/dungeon/index.js` | `display-engine/maps/dungeon` |
| `artgen-mapgen/tilemap/index.js` | `display-engine/maps/tiles` |
| `artgen-runtime`, `artgen-runtime/three` | `display-engine/sprites`, `display-engine/sprites/three` |
| `soundgen` | `display-engine/soundgen` |

## 3. What stays in image_tools

- **Settlement maps.** Generating, drawing, checking and editing them stays. Four files (about 1,000 lines) come across in
  `maps/settlement`, because `settlementTiles` needs the file format, the layout and the colours. They have no entry point of their own.
- **The workflow parts of `artgen-mapgen`:** its review subjects, its map direction and its JSON schemas, which serve artgen's commands.
- **Drawing SVG to pixels** (`initSvg`, `rasterizeSvg`), which needs a WebAssembly library. Maps still draw to SVG text.
- **The Pixi.js adapter** of the sprite player. The engine draws with three.js.

## 4. Simulation rules

`procgen/gen` builds levels from `maps`, so `maps`, `primitives` and `soundgen` follow the rules for simulation code. The generators
already used only exact maths. Six files break a rule for a reason that does not reach a generated level, such as `Math.sin` in the code
that draws a map to SVG. `SIM_EXCEPTIONS` in `tools/boundaries/config.ts` lists each file, the names it may use and why.

`settlementTiles` is the one tile map that engines may round differently. Simulation code must not call it.

## 5. How it is checked

| Check | What it holds |
|---|---|
| The moved unit tests | Everything they held in `image_tools` |
| `maps/digests.json`, 438 digests written by the released `artgen-mapgen` 0.16.0 | Every bit of 80 terrain maps and 40 dungeons, their layouts and tiles, and the bundled layouts. Node compares those of the first eight seeds, and all the layouts |
| `soundgen/keys.json` and `soundgen/bench/hashes.json`, moved unchanged | Cache keys, and the samples of the bench set |
| `npm run accept:maps` | All 438 digests and all the sample hashes, in Chromium |

**When a map must change on purpose,** raise `MAPGEN_VERSION` (`procgen/gen/dungeon.ts`), so cached levels are made again, write
`digests.json` again from `engineCases()`, and say so in the changelog: old seeds then give other levels. For a sound, raise `GENERATION`
in `soundgen/version.ts` and run its tests with `SOUNDGEN_WRITE_BENCH=1`.

## 6. What was built

- The four folders in section 2, with their tests, and eight entry points.
- The engine, the smoke example and the depths' recipe script use them. `artgen-mapgen`, `artgen-runtime` and `soundgen` are no longer
  installed, and neither are `artgen-primitives`, `artgen-workflow` and `resvg`, which came with them. `fflate`, which writes PNG files,
  is now a direct dependency.
- The proof that nothing changed. With types and comments removed, 101 of the 104 moved source files are the same as the originals but
  for their import paths. The other three differ in where two test helpers find their files, and in how `soundgen` states its version.
  The old and new code were also run side by side: 438 map digests, 120 drawings, fact sheets, checks and tile files, and 300 sound
  hashes and keys, with no difference.

## 7. Where it differs from the design

- The size test of the sprite player's core is built with Vite, not with esbuild directly.
- `soundgen`'s test of its released bundle became a test of its sources, because there is no separate bundle now.
- The pack test loads the pack that the examples draw, in place of three packs from `image_tools`' own examples.

## 8. What was not done

- **No release.** Games get this with the next engine release, which needs Robert's yes.
- **The games were not moved** from `artgen-mapgen` to the new imports. Their installed releases keep working.
- **`image_tools` was not changed.** It still holds its own copy. A fix made here does not reach it.
- **Speed in the browser** is not checked. `image_tools` had a limit of 50 ms a sound, which a shared test machine makes unreliable.
- **Unused code was kept,** such as the lighting reference for adapters and cell noise, so that the move stays easy to compare.
