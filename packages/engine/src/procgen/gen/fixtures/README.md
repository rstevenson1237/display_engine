# Map fixtures

Artgen map files copied from [image_tools](https://github.com/rstevenson1237/image_tools) at commit `a32fa50`
(release `artgen-v0.15.0`), for the E12 level builders' tests (docs/design/E12-levels-from-maps.md):

| File | Source in image_tools | What |
|---|---|---|
| `m-crypts.dungeon.json` | `packages/artgen-cli/fixtures/setting-builder/shrine-crypts/dungeon.json` | A hand-written artgen dungeon file (format 2): five rooms, an arch, a door and a secret door, two stairs symbols |
| `keep.map.json` | `packages/artgen-cli/fixtures/setting-builder/keep/map.json` | An artgen terrain map (format 1): 66 × 54 map units, a rise, a wood and a road |

They are text files; artgen's own `dungeon` and `map` commands make files like them.
