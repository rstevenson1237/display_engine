# E16: effects and graphics performance

- **Purpose:** Build phase E16: the items of PLAN.md section 8.2 that were left to it: batching, colour by palette,
  shader particles, artgen effects on anchors, sprite stand-ins for distant models, shadow tuning, budgets in the debug
  overlay, and the benchmark page.
- **For:** The session that builds E16, and E17 (the scaffold wires budgets and the overlay the way the examples do).
- **Version:** 1, 2026-12-10. A short note: the plan marks E16 as a Sonnet phase with no Opus design step. Status:
  built 2026-12-10 (sections 8 to 10).
- **Read first:** [the plan](../PLAN.md) sections 8 and phase E16, [the E3 design](E3-render-and-art.md) sections 4
  to 6 (views, the asset store, quality), [the E14 design](E14-strategy-kit.md) section 5 (the skirmish) and
  [the E15 design](E15-save-load-replay.md) section 4.4 (the debug panel).

## 1. Summary

Everything in this phase is drawing. The sim gains only data: components that say how an entity is drawn, and one
event and one action that ask for an effect. Seven decisions shape it:

1. **Batching is a flag on the drawable.** `shape … batch=#true` and `art-model … batch=#true` (static models only)
   put the entity's meshes into one `InstancedMesh` per geometry and material, owned by the host's `Batches`. The
   entity keeps its root object, so placing, hiding (`Hidden`, the strategy fog) and rising sites work unchanged:
   each frame the batch copies the world matrix of a small anchor object under the root. Opt-in, because a batch
   shares one shadow setting and one draw order.
2. **Palette colour swaps exact colours in the shader.** A `palette` record lists key colours and named rows of
   replacements. `recolor "<palette>" row="<row>"` on an entity patches its materials (shapes and models) so a texel
   or material colour equal to a key draws as that key's colour in the row. Materials are shared per source material,
   palette and row, so textures are never copied. In a batch the row is a per-instance attribute, so two teams cost
   no extra draw call. An empty `row` takes the entity's kit-common `team` name.
3. **Particles move in the vertex shader.** A `particles` record (count, life, speed, spread, gravity, sizes,
   colours, blending) is drawn by one `Points` object per record with a ring buffer of `max` particles. A burst writes
   each particle's start point, velocity and birth time once; the shader places it from the frame's time. Nothing
   the particles do is game state.
4. **An effect is a record the sim names, the view plays.** An `effect` record plays `particles`, an artgen pack's
   effect sprite, or both, at a named anchor of the entity: a node of its model, a named anchor of its sprite, or its
   origin, plus an offset. `effects { on "<event>" "<effect>" }` plays one when an event names the entity, as
   `sound-on` does; the `spawn-effect` rule action raises `effect-requested`. A looping effect (a lamp's flicker)
   is `effects { always "<effect>" }`.
5. **Stand-ins are baked, not authored.** `art-model … stand-in=40` gives the distance past which the model is drawn
   as a billboard. The first time a model needs one, the engine renders it from eight headings into a small atlas
   (unlit, so palette keys stay exact), and every distant entity of that model draws as one instance of one batch.
6. **Shadows fit the view.** The sun's shadow box follows the point the camera looks at, its size is the quality's
   `shadow-distance`, and it moves in whole shadow texels so edges do not shimmer. Lamp shadows may be redrawn every
   n-th frame (`local-shadow-every`), staggered between lamps.
7. **Budgets are content; the overlay and the checks read them.** A `budget` record per level (or `default`) holds
   the most draw calls, triangles and textures a frame may use and the most milliseconds a tick may take. The debug
   overlay (`?debug=1`) shows the frame against them; a Node test holds every game's tick to its budget and a
   browser check holds every game's draw calls to theirs.

## 2. Data (simulation side)

In `scene/` (core layer), beside the other drawing data:

```kdl
shape "box" color="#40c8b0" batch=#true          // Shape gains batch (default #false)
art-model "barrel" batch=#true                   // ArtModel gains batch (static models; rigged ones ignore it)
recolor "teams" row="red"                        // Recolor: palette ref, row ("" = the entity's team)

palette "teams" {                                // PaletteKind
    key "#b8bcc8" "#d8c890"                      // up to 8 key colours
    row "blue" "#4a8cff" "#5a9cff"               // one colour per key; up to 8 rows
    row "red" "#ff5a4a" "#ff7a6a"
}
art-model "warden" stand-in=40                   // ArtModel gains stand-in (metres, 0 = never) and stand-in-size (px)
budget "default" calls=400 triangles=500000 textures=64 tick-ms=8   // BudgetKind; a level's id overrides
quality "medium" … shadow-distance=30 local-shadow-every=1           // QualityKind gains both
```

In a new module `effects/` (client layer) with its simulation half `effects/sim/`:

```kdl
particles "sparks" count=24 max=2048 life=0.5 speed=4 spread=60 gravity=-9 size=0.12 size-end=0.02 \
    color="#ffd080" color-end="#ff4020" blend="add"
effect "muzzle" particles="sparks" anchor="muzzle" { offset 0 0 0.2 }
effect "flicker" sprite="lamp-flicker" anchor="" loop=#true { offset 0 0.3 0 }
effects { on "rts-fired" "muzzle"; always "flicker" }        // Effects component
spawn-effect "burst" entity="gate"                           // rule action → effect-requested
```

`kit-common` gains one system: an entity with `recolor` row `""` and a `team` takes the team's name as its row.

## 3. The client side

- `render/batch.ts`: `Batches` (on the engine as `engine.batches`): `slot(geometry, material, shadows)` returns a slot
  with an anchor `Object3D`; `flush()` after the views sync writes the visible slots' matrices (and palette rows) into
  one `InstancedMesh` per key, growing capacity by doubling, freeing an `InstancedMesh` when its last slot goes.
- `render/palette.ts`: `paletteMaterial(source, palette, row | 'instanced')` patches a Lambert or Standard material
  with `onBeforeCompile` (keys and rows as uniforms, a `customProgramCacheKey` per key count), cached by source
  material; released with the last user. `PaletteSet` is held by the host.
- `render/stand-in.ts`: `StandIns`: bakes a model's atlas into a `WebGLRenderTarget` (8 headings in a row), keeps one
  billboard batch per model, and frees both when the model's last user goes.
- `effects/`: `effectsPlugin({ ui? })`: listens for events as the audio plugin does, plays particles (`ParticleField`
  per record) and pack effect sprites (artgen `EffectPlayer`), finds anchors in the entity's views.
- `debug/budgets.ts`: `budgetOverlay()`: the overlay, and `state` for checks.
- `EngineStats` gains `instances` and `batches`.

## 4. The benchmark

`examples/bench`: one page, five fixed scenes, each drawn at each quality for 240 timed frames after 60 warm-up frames
on the browser's own frame loop:

| Scene | What it measures |
|---|---|
| `props` | 2,000 crates and barrels, batched, then the same unbatched |
| `units` | 200 rigged wardens in two team colours walking a field; stand-ins past 30 m |
| `particles` | 20,000 live particles |
| `lamps` | the depths hall with eight shadowed lamps: `local-shadows` 0, 2, 4 and 8 |
| `terrain` | 160 m of terrain and 600 scattered rocks under the sun's shadow |

The page prints one text block (browser, graphics card from `WEBGL_debug_renderer_info`, canvas size, and per scene
and quality the median, 95th and 99th percentile frame times, draw calls and triangles) with a Copy button.
`npm run session -- bench` runs the page in headless Chromium and prints the block, which proves the page works; the
numbers mean nothing in software drawing. Robert runs the published page on his hardware and the block goes into
`docs/metrics/`.

## 5. Checks

- **Node:** palette keys and rows load and are checked (a row's length equals the keys'); `recolor ""` takes the team;
  `effects` raise nothing in the sim and `spawn-effect` raises `effect-requested`; every game's start level holds its
  `budget` tick time over 300 ticks (`tools/session/budgets.test.ts`).
- **Browser:** batched shapes draw in one call per batch and hide under `Hidden`; a palette row recolours without a new
  texture; a burst of particles is one draw call and frees on level unload; a model past its stand-in distance draws as
  a billboard instance and back again; the bench page runs every scene and prints its block; 200 wardens in two
  colours use the same number of textures as one; every game holds its `budget` draw calls and triangles at its start;
  nothing leaks after a level is unloaded.

## 6. Not in this phase

- Choosing a quality from a start-up measurement (E8 left it here): it needs real numbers from the benchmark first.
- GPU-side culling, occlusion, WebGPU.
- Instanced scatter with no entities (E7 left it here): scatter entities batch with `batch=#true`, which the benchmark
  measures first.

## 7. Order of work

1. This note. 2. Budgets, stats and the overlay. 3. Batching. 4. Palettes. 5. Particles and effects. 6. Stand-ins.
7. Shadow tuning. 8. The bench page and `session bench`. 9. Using them in the examples and the checks. 10. Closing notes.

## 8. What was built

| Part | Where |
|---|---|
| `batch` on `shape` and `art-model`, `recolor`, `palette`, `budget`, quality's `shadow-distance` and `local-shadow-every`, `art-model`'s `stand-in` and `stand-in-size` | `packages/engine/src/scene/` |
| Batches: one `InstancedMesh` per geometry, material and shadow setting, sharing the source's buffers, with a per-instance palette row | `render/batch.ts` (`engine.batches`), used by `render/greybox.ts` and `artgen/views.ts` |
| Palette materials: copies that share textures, patched after the map is read, a uniform row or each instance's | `render/palette.ts` (`engine.palettes`), `PaletteSwap` in `render/greybox.ts` |
| Stand-ins: eight headings baked unlit into a render target, one batch per model, drawn as a camera-facing card | `render/stand-in.ts`, `ModelView.far` |
| Shadow fitting: the sun's box follows the view and moves in whole texels; lamp shadows redrawn every n-th frame, staggered | `render/lights.ts` |
| Frame counts cover every pass (scene, shadows, overlays): `renderer.info` resets once a frame | `render/engine.ts` |
| The effects module: `particles`, `effect`, `effects`, `effect-requested`, `spawn-effect` (simulation); shader particles, artgen effect sprites, anchors on model nodes and sprite anchors, packs loaded with the level | `effects/sim/`, `effects/particles.ts`, `effects/plugin.ts` |
| Team rows from kit-common's `team` | `teamColorsSystem` in `kit-common/sim/health.ts` |
| The budgets overlay (`?debug=1`) and `budgetOf` | `debug/budgets.ts` |
| A `budget` record in every game; their pages list the overlay and report it | `examples/*/content/budget.kdl` |
| The skirmish in team colours, its units and buildings batched, muzzle flashes; sparks where crypt and depths shots land; sparks on arena strikes; flames over the depths hall's torches | the examples' `look.kdl` and prefabs |
| The benchmark page: six scenes, qualities per scene, graphics card times where the browser offers them, Copy button | `examples/bench` |
| `npm run session -- bench` | `tools/session/` |
| How to run the bench and file results | `docs/metrics/README.md` |
| Checks: Node (`kit-common/sim/look.test.ts`, `render/batch.test.ts`, `render/palette.test.ts`, `tools/session/budgets.test.ts`); browser (`tests/accept/effects.spec.ts`, `tests/accept/budgets.spec.ts`) | |

Measured here (software drawing, so only counts mean anything): the 2,000 props draw in 5 calls batched against about
2,000 unbatched; 200 wardens draw in about 60 calls with 140 of them as stand-ins, and use the same material textures
as one warden; the games' start levels draw 9 to 93 calls. Mean ticks in Node: 0.003 ms (rts-slice) to 0.95 ms
(depths).

## 9. Where it differs from the design

- **The stand-in distance is on `art-model`, not the `model` record.** `art:sync` writes model records into the last
  content layer, so a game could not have set it without copying the record. Per prefab also lets a unit and a prop
  of one model differ.
- **Stand-ins are lit as an upright card.** Baked unlit, so palette keys stay exact, they would glare beside lit
  models; the stand-in shader lights them as a card facing the camera, tipped up a little.
- **Skinned models cost a texture each.** three.js gives every skeleton a bone texture, so "one texture set per unit
  type" is counted over the textures the scene's materials draw from (the bench's `materialTextures`), and the
  `units` budget allows the bone textures.
- **Frame counts changed meaning.** `engine.stats().calls` and `triangles` used to show only the last pass of a frame
  (an overlay such as the first-person weapon drew last, so the crypt reported 3 calls). They now count the whole
  frame.
- **`effects { on … }` gained `field` and `at`.** An event names several entities (`damaged` has `entity` and
  `source`); `field` says which one plays the effect. `at` plays it at a point the event carries, such as a shot's
  `point`.
- **The benchmark has six scenes.** `props-unbatched` measures what batching saves; `terrain` became `field`, flat
  ground with batched rocks and trees, so the bench needs no generation workers.
- **The bench page's buttons and status are English in TypeScript.** It is a developer tool, not a game; its text is
  not player-facing.

## 10. What was not done

- **Numbers from real hardware.** Robert runs the published bench page and the results go into `docs/metrics/`
  (README there). The `lamps` scene answers the open question from the kit review: what each shadowed lamp costs.
- **Choosing a quality from a start-up measurement** (E8 left it here): it should follow those numbers.
- **artgen units for the skirmish.** There is still no unit art but the warden; the skirmish's greybox units take team
  colours and batching, and the bench shows two hundred wardens in two colours with stand-ins.
- **Batched static models draw their first level of detail only**, and batched models get no stand-in.
- **Stand-ins do not animate**: each heading is the model at rest.
- **Instanced scatter with no entities** (E7): scatter's entities batch with `batch=#true`, which the `field` scene
  measures; whether entities themselves cost too much waits for the numbers.
- **Frame-time budgets are not checked here**: the overlay shows them; only real cards can hold them.
