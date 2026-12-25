# The depths' art

| File | Made by | Source |
|---|---|---|
| `recipes/recipes.json`, `recipes/modules/crypt-kit.00d8b6e7.js` | `node examples/depths/recipes/kit-bundle.ts <image_tools>` | image_tools `packages/artgen-core/bench/a4/crypt-kit` (recipe and brief) and `bench/p6/direction.json`, commit `0b94d68` (release `artgen-v0.17.0`) |
| `models/scenes/hall.glb` | `node examples/depths/recipes/hall-scene.ts` | the boxes and nodes listed in that script |
| `main/pack.json`, `main/main-0.png`, `main/main-0.n.png`, `main/main-0.aseprite.json` | `artgen export` | copied from `examples/sandbox/public/assets/main`; its README names the source |

The crypt kit is generated in the page from its recipe, in the procgen workers, the first time a dungeon level loads
(docs/design/E7-generation.md section 9). The released examples' approved kit is a hospital ward, not a crypt, so `kit-bundle.ts`
does what `artgen approve` and `artgen export --recipes` would: it runs the generator once, refuses to write if any of
its checks fail (kit-seams and kit-edges among them), and writes the bundle with the kit's `model` and `kit` blocks.

The sprite pack has one tile, `linoleum`, which the vale binds to its grass class to show tile-drawn ground; a game
binds its own tiles from `artgen export`.

`npm run art:sync` reads this folder and writes `../../art.gen/art.kdl`, which names the kit's model and the `kit`
record (cell, height, door size and pieces) the dungeon builder reads.
