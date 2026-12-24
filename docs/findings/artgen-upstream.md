# Findings for artgen

What the engine found in artgen that artgen should fix or add, and what the engine does meanwhile
([feedback.md](../feedback.md)). Remove an entry when an artgen release fixes it and the work-around is gone. All entries still
stand in 0.16.0.

| Found | artgen version | Finding | Engine work-around |
|---|---|---|---|
| E12 | 0.15.0 | Generated kit floors and walls are 1.9999 m wide, leaving hairline cracks between tiles, and a post's faces lie in the plane of the walls beside it ([image_tools 121](https://github.com/rstevenson1237/image_tools/issues/121)) | The kit view stretches floors, ceilings and walls to one cell plus 0.01%, and draws posts 2% wider (packages/engine/src/procgen/kit-view.ts) |
| E12 | 0.15.0 | No released example has an approved kit, so a game cannot test a dungeon kit without building one ([image_tools 122](https://github.com/rstevenson1237/image_tools/issues/122)) | examples/depths/recipes/kit-bundle.ts builds the bundle from image_tools' bench crypt kit |
| E7 | 0.15.0 | No released example has a `vary` approval for a recipe ([image_tools 122](https://github.com/rstevenson1237/image_tools/issues/122)) | The sandbox's recipe fixture has a hand-added 64-variant approval |
| 0.2.0 | 0.15.0 | mapgen's generators use `Math.sin`, `pow` and others that JavaScript engines may round differently, so a map may differ between browsers ([image_tools 118](https://github.com/rstevenson1237/image_tools/issues/118)) | None. `accept:generators` compares Node with Chromium, and the starter skill states the limit |

Two limits are the engine's own, not artgen's ([E12 design note](../design/E12-levels-from-maps.md) sections 11 and 13): it draws the first
frame of a map tile that has variants, and it does not place a kit's stairs, which need a level with a second storey.
