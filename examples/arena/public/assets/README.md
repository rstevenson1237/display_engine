# Fixture art

These files are build outputs of artgen, copied from the sandbox's fixture art (`examples/sandbox/public/assets`),
which copied them from the billboard-crawler example in [image_tools](https://github.com/rstevenson1237/image_tools):

| File | Made by | Recipe in image_tools | Copied at |
|---|---|---|---|
| `models/warden.rigged.glb`, `models/models.json` | `artgen export --models` | `examples/billboard-crawler/art/assets/character/warden` | commit `5fdc603`, through `examples/sandbox` |

The arena's fighters all draw the warden. Its `attack` clip (0.5 s) times every swing and its `hurt` clip (0.25 s)
every stagger, scaled by each prefab's `animator rate` (docs/design/E13-third-person-kit.md section 4).

They are test fixtures, kept so the arena's checks run with no network and no artgen install. The plan's rule that
every binary asset has a recipe (docs/PLAN.md section 11.3) is met by the recipe in image_tools.

`npm run art:sync` reads this folder and writes `../../art.gen/art.kdl`, the generated content layer that names the
model (docs/design/E3-render-and-art.md section 8.2).
