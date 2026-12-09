# Recipe bundle fixture

One recipe of artgen's recipe bundle, for `../../generate.test.ts`. These files are build outputs of
`artgen export --recipes`, copied from the iso-dungeon example in
[image_tools](https://github.com/rstevenson1237/image_tools) at commit `a32fa50` (release `artgen-v0.15.0`):

| File | Source in that example |
|---|---|
| `recipes.json` | `public/assets/recipes/recipes.json`, with every recipe but `barrel` removed |
| `modules/barrel.77cec0f8.js`, `modules/barrel.finish.77cec0f8.js` | `public/assets/recipes/modules/` |

To regenerate: export the example's recipes with that release (`artgen export --recipes` in
`examples/iso-dungeon`) and copy the same files. The bundle's `generator` line reads `artgen 0.14.0` because image_tools
exported it before the release raised its version; the data is the release's (it carries A5's `model.game`).
