# Fixture art

These files are build outputs of artgen, copied from the billboard-crawler example in
[image_tools](https://github.com/rstevenson1237/image_tools):

| File | Made by | Recipe in image_tools | Copied at |
|---|---|---|---|
| `main/pack.json`, `main/main-0.png`, `main/main-0.n.png`, `main/main-0.aseprite.json` | `artgen export` | `examples/billboard-crawler/art/` | commit `c659e8f` (release `artgen-v0.14.0`), through `examples/smoke` |
| `models/warden.rigged.glb`, `models/models.json` | `artgen export --models` | `examples/billboard-crawler/art/assets/character/warden` | commit `5fdc603` |
| `recipes/recipes.json`, `recipes/modules/urn.aa5cd462.js`, `recipes/modules/urn.finish.aa5cd462.js` | `artgen export --recipes` | `examples/iso-dungeon/art/assets/prop/urn` | commit `0b94d68` (release `artgen-v0.17.0`) |

`made/` and `models/made/` are not artgen's: `npm run art:sync` makes them from the makers in `../../src/makers/`.

The recipe bundle is the example's `public/assets/recipes/recipes.json` with every recipe but `urn` removed. The urn is approved
for variants 1 to 64 with `belly` and `lid` open. The sandbox's `urns` level generates these models while it loads
(docs/design/E7-generation.md section 9).

They are test fixtures, kept so the sandbox's checks run with no network and no artgen install. The plan's rule that
every binary asset has a recipe (docs/PLAN.md section 11.3) is met by the recipes in image_tools.

`npm run art:sync` reads this folder and writes `../../art.gen/art.kdl`, the generated content layer that names each
sprite and model (docs/design/E3-render-and-art.md section 8.2). A game with artgen's committed install gets the same
folder from `artgen export --models` instead.
