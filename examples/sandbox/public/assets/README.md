# Fixture art

These files are build outputs of artgen, copied from the billboard-crawler example in
[image_tools](https://github.com/rstevenson1237/image_tools):

| File | Made by | Recipe in image_tools | Copied at |
|---|---|---|---|
| `main/pack.json`, `main/main-0.png`, `main/main-0.n.png`, `main/main-0.aseprite.json` | `artgen export` | `examples/billboard-crawler/art/` | commit `c659e8f` (release `artgen-v0.14.0`), through `examples/smoke` |
| `models/warden.rigged.glb`, `models/models.json` | `artgen export --models` | `examples/billboard-crawler/art/assets/character/warden` | commit `5fdc603` |
| `recipes/recipes.json`, `recipes/modules/barrel.77cec0f8.js`, `recipes/modules/barrel.finish.77cec0f8.js` | `artgen export --recipes` | `examples/iso-dungeon/art/assets/prop/barrel` | commit `a32fa50` (release `artgen-v0.15.0`), through `packages/engine/src/artgen/fixtures/recipes` |

The recipe bundle holds only the barrel, and its entry has one addition: a `vary` block approving variants 1 to 64 with
`bulge` open (`{ "variants": 64, "open": { "bulge": { "min": 0.05, "max": 0.2 } }, "sourceHash": "77cec0f8b73b2be0",
"direction": 2, "swept": 76 }`). That is the approval image_tools' own sweep test (`sweep.test.ts`, its GENERATE.md
section 11) gives a copy of this barrel after `artgen sweep` passes; the released example has no approved variants. A
game gets the block from `artgen sweep barrel` and `artgen approve barrel`, then `artgen export --recipes`. The
sandbox's `barrels` level generates these models while it loads (docs/design/E7-generation.md section 9).

They are test fixtures, kept so the sandbox's checks run with no network and no artgen install. The plan's rule that
every binary asset has a recipe (docs/PLAN.md section 11.3) is met by the recipes in image_tools.

`npm run art:sync` reads this folder and writes `../../art.gen/art.kdl`, the generated content layer that names each
sprite and model (docs/design/E3-render-and-art.md section 8.2). A game with artgen's committed install gets the same
folder from `artgen export --models` instead.
