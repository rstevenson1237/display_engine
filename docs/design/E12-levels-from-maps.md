# E12: levels from data, maps and seeds

- **Purpose:** Build phase E12 of [the plan](../PLAN.md): the full level format, level rules, a prefab library, import
  of a glTF scene whose nodes name prefabs, the builders that turn artgen dungeon and terrain maps into levels, ground
  drawn from artgen tile maps, and moving between levels.
- **For:** The session that builds E12, and the phases that build on its levels: E13 and E14 (arenas and skirmish maps
  on generated ground), E15 (saves across a level change) and E17 (game repos that start from these levels).
- **Version:** 2, 2026-12-10. Status: built (sections 9 to 11 close the phase).
- **Read first:** [the plan](../PLAN.md) phase E12, [the data contract](E1-E2-data-contract.md) sections 5.4 and 5.5,
  [the E7 design](E7-generation.md) sections 2 and 3, [the artgen 3D breadth design](A4-A6-artgen-3d-breadth.md)
  sections 4.7 and 7.2, and [the artgen v0.15.0 findings](../findings/artgen-v0.15.0.md). This note changes the data
  contract in two places: a new field kind, `file` (section 2.1), and `load-level` gains `at` (section 2.5).

## 1. Summary

E2 gave levels spawns and rules, E7 ran generators, E11 gave doors and triggers. E12 joins them into levels made from
artgen's maps, and lets a game move between them. Seven decisions shape the rest:

1. **Map files are content.** An artgen dungeon file (`dungeon.json`), terrain map (`map.json`) or glTF scene is read
   by the content compiler, at build time, into the compiled content. The sim never reads a file, so Node tests, the
   page and a restored save see the same map. A setting of the new field kind `t.file()` is written as a path and
   compiled to the file's data.
2. **A builder is a generator with a plan.** The `dungeon` generator gains `map` (build from a dungeon file instead of
   generating one) and `kit` (a `kit` record: cell size, wall height and thickness, door width, piece names). A pure
   function, `planDungeon(result, kit, seed)`, turns the cells into kit pieces (each floor, wall, post, doorway and
   door with its place, turn and variant) and solid boxes. Physics, navigation and the view all read the same plan,
   from the results store, so walls are never saved and come back after a restore, as terrain does in E7.
3. **Colliders come from the kit's dimensions**, which are brief data, not from generated geometry (artgen note 7.2).
   One fixed body per dungeon holds a box per wall run, floor run and post. A game with no kit model still gets every
   collider, and draws greybox pieces of the same sizes.
4. **The kit model is generated at load.** artgen's `crypt-kit` recipe (A4d) generates in Node in about 1.5 s with
   every check passing, `kit-seams` included. A `kit` record names a `model`; the view draws each piece type of that
   model with one `InstancedMesh`. Until the model arrives, or without one, it draws greybox boxes.
5. **Doors are entities, walls are not.** Each map door becomes an entity from the kit's `door-prefab` (kit-common's
   `door`, which rises when opened), named `door-1` to `door-N`, so a rule can open one by name. Its look is the kit's
   `door` piece through a `kit-piece` component.
6. **A terrain map is terrain plus a tile grid.** `generate "terrain-map"` runs artgen-mapgen's `generateMap` and
   `mapTiles` on a `map.json`: heights become E7 terrain (heightfield collider, `heightAt`, nav grid), and the tile grid
   becomes the ground's picture (each cell drawn from a sprite tile bound to its class, or its class colour) and blocks
   navigation where its class is solid (deep water).
7. **Moving between levels keeps what persists.** `load-level "<level>" at="<anchor>"` loads the level and keeps every
   entity with `persist`, moving it to the anchor. A spawn in the new level that names an entity that persisted is
   skipped, so the player is never made twice.

## 2. The level format

### 2.1. Map files

A new field kind, `file`, joins the closed list of the data contract (3.1). It is for kinds and generator settings, not
components.

| | |
|---|---|
| Written | A path: `map="maps/crypt.dungeon.json"` |
| Looked up | In each content layer folder, last layer first, then in the game's asset folder (`assets` in `content.config.ts`, default `public/assets`) |
| `.json` | Parsed |
| `.glb` | The glTF JSON chunk, parsed (no buffers); `.gltf` is parsed as JSON |
| Compiled | `{ "path": "<path>", "data": <the data> }` |
| Missing | `E-MISSING-FILE`, naming every folder searched |

`compileContent` takes a `readFile(path)` option for this; the Node reader and the Vite plugin pass one. Because the
data is part of a generator's settings, it is part of the request's key (E7 decision 4): editing the map makes a new
result.

### 2.2. Level nodes

| Node | New in E12 | Meaning |
|---|---|---|
| `anchor "<name>" { at x y z }` | yes | A hand-placed anchor, published before generators run. A generator's anchor of the same name wins |
| `scene "<model>" at=… facing=…` | yes | Imports a glTF scene (section 5) |
| `generate`, `spawn`, `on`, blocks | no | As E2 and E7 |

Anchors that builders publish:

| Builder | Anchors |
|---|---|
| `dungeon` | `room-1` to `room-N` (file order), `room:<id>` (the map's room id), `entrance` (the first room), `far` (the room farthest from the entrance by walking), `door-1` to `door-N`, `stairs-down-N` and `stairs-up-N` (room exits), `exit-N` (corridor ends with an `exit`) |
| `terrain-map` | `label-N` for each map label and `symbol-N` for each symbol, at ground height, and `centre` |

### 2.3. Prefab library

`KIT_COMMON_CONTENT` (`display-engine/content/node`), a content layer a game lists after `ENGINE_CONTENT` when it uses
kit-common. A game replaces any of them by id.

| Prefab | What |
|---|---|
| `solid` | A fixed box collider, 1 m cube; a scene node sets its size |
| `trigger` | A sensor box and a `zone "trigger"`; a spawn or scene node renames the zone |
| `door` | A kinematic slab with `door lift=2.6 time=1`, drawn as the kit's `door` piece when it has `kit-piece` |
| `door-locked` | `door` with `locked-by="key"` |
| `exit` | A pale disc and a sensor with `zone "exit" team="player"` |
| `marker` | A small greybox post, for checks and level sketches |

### 2.4. Rules

E2's rules and E11's actions already open a door from a trigger with no code:

```kdl
spawn "trigger" name="plate" { zone "plate"; at 0 0 -6 }
on "zone-entered" zone="plate" once=#true {
    open-door "door-2"
}
```

E12 adds no rule syntax (data contract 5.5, "where rules stop"). It adds `at` to `load-level` and checks that a rule
naming a builder's entity (`door-3`) works, since those names exist only once the level loads.

### 2.5. Moving between levels

- `persist` (content module): an entity with it survives `loadLevel`. Its children go with it.
- `load-level "<level>" at="<anchor>"`: after loading, each persisting entity stands at the anchor (the first at the
  anchor, others on a 1 m grid round it), facing as before. Without `at`, a persisting entity keeps its place unless a
  spawn of the new level carries its name, which moves it to that spawn's place.
- A spawn whose `name` is held by a persisting entity is skipped.
- `level-loaded` gains `from`, the level before.
- The engine already notices a level change made by a rule (E7); its assets preload when the views ask for them.

## 3. The dungeon builder

### 3.1. Settings

`generate "dungeon"` keeps E7's settings and adds:

| Setting | Default | Meaning |
|---|---|---|
| `map` | none | A dungeon file (`t.file`). When set, the map is read, not generated, and `cols`, `rows`, `rooms` and the generation settings are ignored |
| `kit` | none | A `kit` record. Without one, E7's greybox blocks are drawn and no colliders are made, as in E7 |
| `door-prefab` | `door` | The prefab of each `door`, `double` and `portcullis` door |
| `locked-prefab` | `door-locked` | The prefab of each `locked` door |
| `ceiling` | `#false` | Ceiling pieces over every floor cell |
| `symbol` children | none | `symbol "<kind>" prefab="<id>"`: each map symbol of that kind becomes an entity of that prefab |

A dungeon file's own `scale.perCell` is for print; a level uses the kit's `cell` (artgen note 4.7.8). `secret` doors
are walls; `arch` doors are an `arch` piece with no door entity.

### 3.2. Kits

```kdl
kit "crypt-kit" cell=2 height=3 wall=0.4 floor=0.2 door-width=1 model="crypt-kit" {
    pieces "floor" "floor_2" "floor_3" "wall" "wall_2" "wall_3" "post" "doorway" "door" "arch" "ceiling"
}
```

| Field | Meaning |
|---|---|
| `cell`, `height`, `wall`, `floor` | Metres, as the brief's `kit` block |
| `door-width` | The doorway's opening, metres. Colliders leave it open |
| `model` | The kit's `model` record (optional). Without it, greybox |
| `pieces` | The piece names the model holds, `<kind>` or `<kind>_<n>` for a variant |
| `colors` | `floor`, `wall`, `door`: greybox colours |

`art:sync` writes a `kit` record for every recipe whose `can` lists `kit`, from `RecipeEntry.kit`, with the door width
from the doorway's collision boxes in `model.game.pieces`. A game may write one by hand for a greybox kit.

### 3.3. The plan

`planDungeon(result, kit, seed)` (pure):

1. **Floors**: a `floor` piece per floor cell, its variant `1 + hash(x, y, seed) mod n` over the kit's floor variants.
2. **Walls**: a `wall` piece on each edge between a floor cell and rock, at the edge's midpoint, turned so +z faces the
   floor; variant as for floors.
3. **Doors**: each map door snaps to the nearest cell edge that has floor on both sides with different owners (a room
   and a corridor). That edge gets a `doorway` (or `arch`) piece, and the door an entity. A door with no such edge
   within 1.5 cells is dropped with a warning.
4. **Posts** at every grid corner that ends a wall or doorway edge.
5. **Solids**: floor runs per row as boxes `floor` thick below y = 0; wall edges merged into straight runs as boxes
   `wall` thick and `height` tall; a doorway's two jambs, leaving `door-width` open; posts.
6. **Rooms**: each room's centre cell, and the walking distance between rooms on the floor cells for `far`.

The plan is cached per result key in an unsaved resource, `DungeonPlans`.

### 3.4. Drawing

`dungeonView` draws a `DungeonMap` with a kit: one `InstancedMesh` per piece name, from the kit model's root node of
that name, or a greybox box of the piece's size. Without a kit, E7's greybox blocks. `kit-piece` on an entity (a door)
draws that piece at the entity, following its transform. Freed with the view, as in E7.

## 4. The terrain-map builder

```kdl
generate "terrain-map" map="maps/keep.map.json" cell=2 height=12 {
    tile "grass" sprite="grass-tile"
    tile "water" color="#3a6e9a"
}
```

| Setting | Default | Meaning |
|---|---|---|
| `map` | required | A terrain map file (`t.file`) |
| `cell` | 2 | Metres per map unit |
| `height` | 10 | Metres of the highest ground above the waterline |
| `detail` | 1 | Height samples per map unit |
| `at` | 0 0 0 | The centre |
| `tile` children | none | Per tile class: `sprite` (a tile sprite, drawn per cell) or `color` |

**Result**: E7's `TerrainResult` (square: the longer side; the rest is water at height 0), plus `tiles`: the tile grid's
`cols`, `rows`, `cells` and `classes` (id, colour, solid), and the map's labels and symbols in map units.

**Place**: one entity with `Terrain` (so physics, `heightAt` and navigation treat it as E7 terrain) and `Ground` (the
key and the tile bindings). The nav grid's bake also blocks cells whose tile class is solid (`groundSolidAt`).

**Drawing**: the terrain view, when the entity has `Ground`, textures the terrain with a picture of the tile grid: each
cell is its class's sprite frame (the variant by artgen-runtime's `cellHash`), or a flat cell of its colour. The
picture is at most 4096 px a side, nearest-filtered.

## 5. glTF scenes

```kdl
model "hall" file="scenes/hall.glb"
level "hall" {
    scene "hall"
}
```

At build time the compiler reads the model's file (section 2.1) from `models/<file>`, where pages load it, and walks its nodes, composing transforms:

| Node | Becomes |
|---|---|
| `extras.prefab` (or a name `@<prefab>`, Blender's `.001` suffix ignored) | A spawn of that prefab at the node's position and rotation. `extras.name` sets the `Name`; `extras.zone` renames a `zone`; other `extras` are ignored |
| A prefab node with a mesh, where the prefab has a `Collider` | The collider's size and offset fit the mesh's bounds (accessor min and max) times the node's scale |
| Any other node | Drawn, as part of the model |

The level gains one more spawn: an entity with `art-model "<model>"` at the scene's place, which draws the whole file.
Prefab nodes should be empties; any mesh they have is drawn with the scene.

## 6. Files

```text
packages/engine/src/core/schema.ts                 t.file()
packages/engine/src/content/decode.ts, compile.ts  file fields, readFile, scene and anchor nodes
packages/engine/src/content/scene.ts               glTF scene import
packages/engine/src/content/level.ts, rules.ts     persist, anchors, load-level at
packages/engine/src/content/dev/node.ts, vite.ts   readFile from layers and the asset folder
packages/engine/src/procgen/gen/kit.ts             the kit kind, KitPiece
packages/engine/src/procgen/gen/plan.ts            planDungeon, DungeonPlans, dungeonSolids
packages/engine/src/procgen/gen/dungeon.ts         map, kit, prefabs, symbols, anchors
packages/engine/src/procgen/gen/terrain-map.ts     the terrain-map generator, Ground, groundSolidAt
packages/engine/src/physics/world.ts               a dungeon's fixed body
packages/engine/src/nav/bake.ts                    dungeon solids and solid ground
packages/engine/src/procgen/kit-view.ts            kit pieces drawn instanced, kit-piece
packages/engine/src/procgen/ground.ts              the tile-ground picture
packages/engine/src/kit-common/content/            the prefab library
packages/engine/src/kit-fps/sim/bot.ts             FpsBot: the E11 scripted player's moves along a nav path
packages/engine/src/artgen/dev/                    art:sync writes kit records
examples/depths/                                   the example: four levels, the bot, Node and browser checks
tests/accept/depths.spec.ts                        the browser checks
```

## 7. Checks

**Node** (engine): `t.file` decodes and reports a missing file; the scene import places prefabs with composed
transforms and fits colliders; hand anchors and builder anchors; `persist` and `load-level at`; the plan (every floor
cell has a floor piece, every floor-rock edge a wall, doors on room-corridor edges, solids leave doorways open, same
plan twice); a ray down onto a dungeon floor and into a wall hits the kit's dimensions; a nav path crosses a built
dungeon through its doors; terrain-map heights and tiles match artgen-mapgen run directly; solid ground blocks the nav
grid; the plan of a 20-room dungeon takes under 20 ms.

**Node** (`examples/depths/src/play.test.ts`), the plan's accept:

1. The artgen dungeon file (`m-crypts`, from image_tools' fixtures) loads as a first-person level, and the scripted
   player walks from `entrance` to the exit at `far`, opening doors on the way.
2. Its exit loads the seeded 20-room dungeon with the player kept (`load-level at="entrance"`), and the player crosses
   it to its exit too. Same hash twice; a save restored halfway ends in the same hash.
3. The terrain map loads as terrain, and four units path across it to the far side, around water.
4. In the glTF hall, walking onto the plate opens the door by a level rule; the player walks through to the exit.

**Browser** (`tests/accept/depths.spec.ts`): the bot crosses the file dungeon and the seeded one in the page; a stored
picture of a kit-built room (the artgen note's seam check: no seam lines between pieces); the kit model is generated
at load and drawn instanced (a draw call per piece name); the terrain map's tile ground in a stored picture; the hall's
door opens from the plate; leaving each level frees its meshes.

## 8. Decisions open for review

None needs Robert before building. Chosen as the default reading of the plan:

| Point | Chosen | Alternative |
|---|---|---|
| When map files are read | Build time, into content | At load in the page: the sim would wait on the network, and Node tests would need files |
| Walls | Unsaved, rebuilt from the plan | Entities: hundreds per dungeon in every save |
| Door look | The kit's `door` piece rising with kit-common's `door` | The articulated hinge leaf turning: needs E3's model view to turn joints (artgen note 7.1), E14's |
| Round rooms | Stepped walls along the cells (artgen note 4.7.8) | Curved walls: not possible with a grid kit |

## 9. What was built

- **The level format.** `t.file()` fields read by the compiler from the content layers, then the asset folder
  (`DataFiles`, `dataFiles` in `content/dev/node.ts`, `memoryFiles` for tests); `.glb` gives its JSON chunk. Levels
  take `anchor "<name>" { at … }` and `scene "<model>" at= facing=`. `scenePlacements` walks a glTF scene's nodes; a
  scene spawns each prefab node (turned and moved with the scene, `extras.name`, `extras.zone`, colliders fitted to
  mesh bounds) and one `art-model` entity that draws the file. `persist` keeps an entity through `load-level`, whose
  `at=` places kept entities at an anchor; a spawn whose name a kept entity holds is skipped. `level-loaded` gained
  `from`. Hand anchors are published before generators and again after a restore.
- **The dungeon builder.** `generate "dungeon"` gained `map`, `kit`, `door-prefab`, `locked-prefab`, `ceiling`,
  `nav-cell` and `symbol` children. Its result now carries symbols, room exits, `ends` and `far` (the room farthest by
  walking, secret doors shut); anchors are `entrance`, `far`, `room-N`, `room:<id>`, `door-N`, `exit-N` and
  `<symbol>-N`. `planDungeon` turns a result and a `kit` record into pieces and solid boxes, cached in `DungeonPlans`.
  Physics makes one fixed body of cuboids per dungeon; the nav plugin bakes a grid over each kit dungeon. Doors are
  `kit-door` entities named `door-N`, drawn as the kit's door piece through `kit-piece`.
- **The terrain-map builder.** `generate "terrain-map"` runs artgen-mapgen's map and tile grid: E7 terrain heights
  plus `Ground` (the tile grid and tile bindings). `groundSolidAt` blocks nav cells on solid classes. The terrain view
  draws the ground as a nearest-filtered picture of the grid, each cell its class's tile sprite or colour.
- **Drawing kits.** `KitPieces` draws a plan with one `InstancedMesh` per piece mesh, greybox until the kit's
  generated model loads. `art:sync` writes a `kit` record for every recipe that `can` `kit`.
- **The prefab library**: `packages/engine/content-kit-common/prefabs.kdl` (`KIT_COMMON_CONTENT`): `solid`, `trigger`,
  `door`, `door-locked`, `kit-door`, `kit-door-locked`, `exit`, `marker`.
- **`FpsBot`** in kit-fps: the E11 bot's moves (shoot what it sees, use a door ahead once) along a nav-grid path to a
  named anchor, with `goTo`.
- **`examples/depths`**: `file` (the m-crypts dungeon file), `seeded` (20 rooms from seed 12), `hall` (a glTF scene
  written by `recipes/hall-scene.ts`; a rule opens its door from a pressure plate) and `vale` (the keep terrain map,
  four walkers). The crypt kit is generated in the page from a recipe bundle written by `recipes/kit-bundle.ts` from
  image_tools' bench kit. The bot crosses `file`, `seeded` and `hall` as one persisting player in about 2,260 ticks.
- **Checks.** Node: `content/levels.test.ts`, `procgen/gen/build.test.ts`, `procgen/gen/terrain-map.test.ts` and
  `examples/depths/src/play.test.ts` (crossing, same hash twice, replay, save and restore in the seeded dungeon, the
  vale's walkers). Browser: `tests/accept/depths.spec.ts` with three stored pictures (a kit room, the hall, the vale),
  a gap check that counts background pixels showing between kit pieces (none), the bot's crossing with its recording
  replayed in the page and in Node, and two rounds of every level ending with equal views, assets, geometries and
  textures.

## 10. Where it differs from the design

- **Model files** for `scene` are read from `models/<file>` under the asset folder, where pages load them, not from the
  asset folder's root.
- **Default door prefabs** are `kit-door` and `kit-door-locked`, sized from the kit, not `door`, so the library's
  greybox `door` stays a plain slab for hand-made levels.
- **The prefab library** lives in `packages/engine/content-kit-common/`, a content layer games list
  (`KIT_COMMON_CONTENT`), not in `kit-common/content/`.
- **The dungeon nav grid** has its own cell, `nav-cell` (0.4 m by default): at 0.5 m a 1 m doorway closed for a 0.3 m
  agent.
- **Seams.** Generated kit floors are 1.9999 m wide, so pieces that only met edge to edge left dotted cracks. The view
  grows floors and ceilings by 0.2% along the ground and walls along their run; the gap check then finds none.
- **The leak check** compares a second round of levels with the first, because the sun's shadow map is kept for the
  next level that has a sun (render's lights, since E3): it is made once, not once per load.
- **The seeded dungeon's ghouls** stand off the bot's way, so the crossing has no fight; the E11 crypt already checks
  fighting.

## 11. What was not done

- Tile variants by artgen-runtime's `cellHash`: each class draws its first frame.
- Portcullises are single `kit-door` entities. (Double doors and hinged doors came later: section 13.)
- `stairs-down` pieces are not placed; a stairs symbol becomes the prefab its `symbol` names.
- The recipe bundle is assembled by `recipes/kit-bundle.ts` from image_tools' bench kit, because no released example
  has an approved kit. Once one does, `artgen export --recipes` replaces the script.
- The vale's grass uses the fixture pack's one tile, `linoleum`; outdoor tiles wait for an artgen tile set.


## 12. Kit review, 2026-12-10

Robert saw walls flash and light come through walls in the depths. Both had causes in this phase's view code.

- **Flashing walls.** Measured on the generated crypt kit: a post's core faces lie at ±0.2 m, in the very plane of the
  wall faces beside it, so posts and walls fought for the same pixels in strips 3 m tall at every corner and joint.
  The 0.2% growth of section 10 also made 4 mm coplanar overlaps along every floor seam and wall joint. The kit view
  now stretches floors, ceilings and walls to exactly one cell plus 0.01% (a fifth of a millimetre, under a pixel) and
  draws posts 2% wider, 4 mm proud of the walls. A jitter check (the camera moved by 0.7 mm steps) counted 85% fewer
  flickering pixels in the seeded dungeon; the magenta gap check still finds no gaps.
- **Light through walls.** No point light cast a shadow, so a lamp in the next room lit the floor on the near side of
  a wall. The dungeon lamps and the player's lantern now ask for shadows (`cast-shadow=#true`), and the renderer
  rations them: each frame the `local-shadows` nearest lamps that ask for one get it (quality low 0, medium 2, high 4),
  drawn into `local-shadow-size` maps (medium 256, high 512 a side; a point light draws six, so CI's software drawing
  timed out at the sun's 1024),
  and the others free their maps. `engine.stats().localShadows` reports how many drew a shadow.
- For image_tools: kit floors and walls are 1.999885 m, not 2 m, and the post's core faces are coplanar with the
  walls'. The engine works round both; the kit would be cleaner without them.
- Lamp shadow maps are kept and handed from lamp to lamp rather than disposed: three.js never frees a point light's
  depth cube, so each disposed map leaked a texture. Doors drawn from the kit cast no shadow at first, because with
  lamp shadows on each door left one texture behind when its level went. The cause was three.js's shared distance
  material, which drew the door's kit texture in the lamp's shadow pass; doors now cast with a plain one (section 13).

## 13. Low-priority kit gaps, 2026-12-11

The kit review's low rows for this phase, done with the pieces the crypt kit already has. Measured on the generated
kit: the door leaf is 0.9 m wide with its hinge at x = -0.45; the double doorway's opening is 1.5 m, and its two
leaves are 0.675 m each, hinged at x = ±0.7. Every leaf opens toward the piece's +z.

- **Hinged doors.** kit-common's `door` gained `swing` (degrees) and `hinge` (metres along the door's x). With a swing,
  `doorsSystem` turns the door's body about the hinge instead of raising it, so the collider turns with the leaf, and it
  turns away from whoever opened it (`side`, saved). A rule that opens a door with no opener turns it toward +z.
  `kit-door` and `kit-door-locked` swing 90°; the builder sets the hinge from the kit's `door-hinge`, which `art:sync`
  now reads from the door piece's hinge leaf (or the opening's -x edge without one).
- **Double doors.** A map door of the `double` kind takes the kit's `doorway-double` and is drawn as `door-double`,
  with jambs, lintel and door collider sized from the kit's `double-width` (written by `art:sync` from the double
  doorway's jambs). Its two leaves sit on one body, so a double door rises; kits without the double pieces keep the
  single doorway.
- **Door shadows** came back with a plain distance material (section 12, last bullet).

Not done: double doors whose two leaves each swing (they would need two door entities, and `door-N` anchors count
one); portcullises; `stairs-down` pieces, which need a level with a second storey under the stairs, since the kit's
colliders give a flat floor there; tile variants and outdoor tiles, which wait for an artgen tile set with more than one
frame.

## 14. artgen 0.17.0, 2026-12-25

- **No more scaling.** Kit pieces now end exactly on the cell's edge and posts stand 5 mm proud of the walls, so the kit view draws
  every piece at its own size. The stretch and the wider posts of sections 10 and 12 are gone. The gap check still finds none.
- **The crypt kit stays.** An example now has an approved kit, but it is a hospital ward. The depths keep the crypt kit and its script;
  the engine's tests use the ward kit as released.
- **The same level in every browser.** artgen's map generators use only exact maths, so the replay promise covers dungeons and terrain maps.
- **Correction to section 13:** artgen has map tiles with several variants. Drawing them is the engine's own open work.
