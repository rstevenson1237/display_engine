# Findings for artgen

What the engine found in artgen that artgen should fix or add, and what the engine does meanwhile
([feedback.md](../feedback.md)). Remove an entry when an artgen release fixes it and the work-around is gone. All entries still
stand in 0.16.0.

| Found | artgen version | Finding | Engine work-around |
|---|---|---|---|
| E12 | 0.15.0 | Generated kit floor tiles are 1.9999 m wide, leaving hairline cracks between tiles | The kit view grows floors and walls by 0.2% (packages/engine/src/procgen/kit-view.ts) |
| E12 | 0.15.0 | No released example has an approved kit, so a game cannot test a dungeon kit without building one | examples/depths/recipes/kit-bundle.ts builds the bundle from image_tools' bench crypt kit |
| E12 | 0.15.0 | Kits have no hinged door, stair or tile-variant pieces | Doors slide; levels have no stairs; one tile per class |
| E7 | 0.15.0 | No released example has a `vary` approval for a recipe | The sandbox's recipe fixture has a hand-added 64-variant approval |
