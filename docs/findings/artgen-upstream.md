# Findings for artgen

What the engine found in artgen that artgen should fix or add, and what the engine does meanwhile
([feedback.md](../feedback.md)). Remove an entry when an artgen release fixes it and the work-around is gone. All entries still
stand in 0.16.0.

| Found | artgen version | Finding | Engine work-around |
|---|---|---|---|
| E12 | 0.15.0 | Generated kit floor tiles are 1.9999 m wide, leaving hairline cracks between tiles | The kit view grows floors and walls by 0.2% (packages/engine/src/procgen/kit-view.ts) |
| E12 | 0.15.0 | No released example has an approved kit, so a game cannot test a dungeon kit without building one | examples/depths/recipes/kit-bundle.ts builds the bundle from image_tools' bench crypt kit |
| E12 | 0.15.0 | Kits have no tile variants, and stairs need a level with a second storey, which the engine does not build | One tile per class; levels have no stairs |
| E7 | 0.15.0 | No released example has a `vary` approval for a recipe | The sandbox's recipe fixture has a hand-added 64-variant approval |
| 0.2.0 | 0.15.0 | mapgen's generators use `Math.sin`, `pow` and others that JavaScript engines may round differently, so a map may differ between browsers ([image_tools 118](https://github.com/rstevenson1237/image_tools/issues/118)) | None. `accept:generators` compares Node with Chromium, and the starter skill states the limit |
