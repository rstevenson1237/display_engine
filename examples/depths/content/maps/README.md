# Maps

Artgen map files, copied from `packages/engine/src/procgen/gen/fixtures/` (whose README names their source in
image_tools, commit `a32fa50`):

| File | Level | What |
|---|---|---|
| `m-crypts.dungeon.json` | `file` | An artgen dungeon file: five rooms, two arches, a door and a secret door, stairs up and down |
| `keep.map.json` | `vale` | An artgen terrain map: 66 × 54 map units, a rise, a wood and a road |

They are text; artgen's `dungeon` and `map` commands write files like them. Levels name them with `map=`, relative to
a content layer; the compiler reads them into the generated content, so the page loads nothing more.
