# Fixture art

Copied from `examples/sandbox/public/assets`, whose README names where each file comes from in
[image_tools](https://github.com/rstevenson1237/image_tools):

| File | Made by | Recipe in image_tools |
|---|---|---|
| `main/pack.json`, `main/main-0.png`, `main/main-0.n.png`, `main/main-0.aseprite.json` | `artgen export` | `examples/billboard-crawler/art/` |
| `models/warden.rigged.glb`, `models/models.json` (the warden's entry) | `artgen export --models` | `examples/billboard-crawler/art/assets/character/warden` |

The bench draws two hundred wardens in two team colours and the pack's `lamp-flicker` effect. The warden's texture
uses six exact palette colours; `content/bench.kdl` names two of them as the team palette's keys.

`npm run art:sync` reads this folder and writes `../../art.gen/art.kdl`.
