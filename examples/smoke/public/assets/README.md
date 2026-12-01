# Fixture art

These files are build outputs of artgen, copied from the billboard-crawler example in
[image_tools](https://github.com/rstevenson1237/image_tools) at commit `c659e8f` (release `artgen-v0.14.0`):

| File | Made by | Recipe in image_tools |
|---|---|---|
| `main/pack.json`, `main/main-0.png`, `main/main-0.n.png`, `main/main-0.aseprite.json` | `artgen export` | `examples/billboard-crawler/art/` |
| `models/warden.rigged.glb` | `artgen rig warden --out public/assets/models` | `examples/billboard-crawler/art/assets/character/warden` |

They are test fixtures, kept so the smoke check runs with no network and no artgen install. The plan's rule that every
binary asset has a recipe (docs/PLAN.md section 11.3) is met by the recipes in image_tools. From phase E3, the engine's
own examples get their art from `npm run art:sync` instead.
