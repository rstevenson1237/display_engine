# Kit recipe fixture

A modular building kit as artgen exports it, for `../../generate.test.ts`. These files are build outputs of
`artgen export --recipes`, copied from the billboard-crawler example in
[image_tools](https://github.com/rstevenson1237/image_tools) at commit `0b94d68` (release `artgen-v0.17.0`):

| File | Source in that example |
|---|---|
| `recipes.json` | `public/assets/recipes/recipes.json`, with every recipe but `ward-kit` removed |
| `modules/ward-kit.*.js` | `public/assets/recipes/modules/` |

To update: copy the same files from the example at the new release's tag.
