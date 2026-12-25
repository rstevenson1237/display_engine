# Recipe bundle fixture

Two recipes of artgen's recipe bundle, for `../../generate.test.ts` and `../../generated.test.ts`: `barrel`, which has no approved
variants, and `urn`, approved for 64. These files are build outputs of `artgen export --recipes`, copied from the iso-dungeon example
in [image_tools](https://github.com/rstevenson1237/image_tools) at commit `0b94d68` (release `artgen-v0.17.0`):

| File | Source in that example |
|---|---|
| `recipes.json` | `public/assets/recipes/recipes.json`, with every recipe but `barrel` and `urn` removed |
| `modules/barrel.*.js`, `modules/urn.*.js` | `public/assets/recipes/modules/` |

To update: copy the same files from the example at the new release's tag.
