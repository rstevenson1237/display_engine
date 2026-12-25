# artgen-v0.17.0: exact maps, kits that meet, and approved examples

- **Purpose:** What this image_tools release changes for the engine.
- **For:** Robert, and anyone who works on generated levels and art.
- **Version:** 1, 2026-12-25. The release is
  [`artgen-v0.17.0`](https://github.com/rstevenson1237/image_tools/releases/tag/artgen-v0.17.0) (image_tools commit `0b94d68`):
  `artgen-generate` 0.17.0, `artgen-mapgen` 0.16.0, and `artgen-runtime` 1.6.0 and `soundgen` 0.1.0, both unchanged. The
  [last audit](artgen-v0.16.0.md) covers 0.16.0.

## 1. Summary

The release fixes every finding the engine had sent to artgen, so the engine's work-arounds are gone. Recipe bundles must be exported
again, because `GENERATION` is now 2.

## 2. The findings it fixes

| Finding | Fix | What the engine did |
|---|---|---|
| Generated maps may differ between browsers ([118](https://github.com/rstevenson1237/image_tools/issues/118)) | The terrain, dungeon and tile map generators use only exact maths | The replay promise covers `dungeon` and `terrain-map`. `accept:generators` stays as the guard |
| Kit pieces a hair narrower than the cell, and posts in the walls' plane ([121](https://github.com/rstevenson1237/image_tools/issues/121)) | End faces lie on the cell's edge, with a check, `kit-edges`. Posts stand 5 mm proud | The kit view no longer scales pieces. The crypt kit was generated again |
| No example with an approved kit or approved variants ([122](https://github.com/rstevenson1237/image_tools/issues/122)) | `ward-kit` in billboard-crawler, `urn` in iso-dungeon | The sandbox draws the urn in place of a barrel with a hand-added approval. Tests use both as released |

## 3. What was compared

Old and new libraries, from the same requests, in Node:

| Made | Result |
|---|---|
| 60 terrain maps, as the engine's generator returns them | The same, every bit |
| 180 dungeons (60 seeds at three shares of cave rooms) and the crypt fixture | The same |
| The barrel at variants 0, 1, 5 and 20 | The same bytes |
| The crypt kit | Different, as the release says |

20 maps and 20 dungeons are also the same in Node and Chromium. Firefox and Safari were not run: that they agree rests on artgen using
only operations whose rounding JavaScript fixes.

Levels are generated again once, because the mapgen version is part of their cache key, and so are generated models.

## 4. New things the engine does not use

- **Hex maps:** a terrain map may carry `hexes: { on, set }`, an icon in every hex. The `terrain-map` generator ignores it.
- **`frame-edge`:** a check in artgen's tools for sprites cut off by their frame. Games with the tools get it.
- Settlements keep inexact maths. The engine does not generate them.
