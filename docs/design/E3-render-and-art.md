# E3: drawing the world and loading art

- **Purpose:** Build phase E3: the `render`, `assets` and `artgen` modules, the data they read, the `art:sync` script,
  the animation-state component and the sandbox example.
- **For:** The sessions that build E3, and later phases that draw something (E4 cameras, E7 generation, E16 effects).
- **Version:** 1, 2026-12-05. Status: built 2026-12-05 (sections 13 to 15).
- **Read first:** [the plan](../PLAN.md) sections 5, 7.2, 8 and phase E3, and [the data contract](E1-E2-data-contract.md)
  sections 3 to 5. This note builds on both and changes neither.

## Contents

- [1. Summary](#1-summary)
- [2. What was checked](#2-what-was-checked)
- [3. Where each part lives](#3-where-each-part-lives)
- [4. The data drawing reads](#4-the-data-drawing-reads)
- [5. The browser host](#5-the-browser-host)
- [6. Views](#6-views)
- [7. Assets](#7-assets)
- [8. The artgen bridge and art:sync](#8-the-artgen-bridge-and-artsync)
- [9. The sandbox](#9-the-sandbox)
- [10. Files to create](#10-files-to-create)
- [11. Tests that define done](#11-tests-that-define-done)
- [12. Left open for the build sessions](#12-left-open-for-the-build-sessions)
- [13. What was built](#13-what-was-built)
- [14. Where it differs from the design](#14-where-it-differs-from-the-design)
- [15. What was not done](#15-what-was-not-done)

## 1. Summary

The simulation holds plain data: a `Shape`, an `ArtModel`, an `Animator`. The browser host, `createEngine`, owns a sim,
turns real time into ticks, and after each frame's ticks makes the three.js scene match the world. Each kind of
drawable is a **view**: a factory that makes a three.js object for an entity, updates it each frame from the entity's
data, and frees it when the entity no longer needs it. Views are matched to the world by a full pass every frame, so a
spawn, a despawn, a restore and a content reload all need no special case.

Five decisions shape the rest:

1. **The data side of drawing is simulation code.** Components and kinds that prefabs name (`shape`, `art-model`,
   `animator`, `light`) live in a new `scene` module in the core layer. Content checks them in Node, and game systems
   set them, without importing anything from the browser side.
2. **The asset manifest is content.** `art:sync` writes artgen's export as KDL records (`model`, `sprite`) into a
   generated content layer. A prefab's `art-model "warden"` is then checked by the existing content compiler, typed ids
   come from `content.gen.ts`, and the simulation reads clip lengths and heights with `content.get`.
3. **Animation time comes from ticks.** `Animator` holds the state and the tick it began. A view computes the clip time
   from the sim's tick and the blend fraction, never from a clock. A fixed number of ticks therefore gives a fixed
   picture, which is what browser checks compare.
4. **Every loaded thing is counted.** Assets are acquired and released by key. A view acquires what it draws and
   releases it when freed. A level's preload is one more holder. When the last holder lets go, the asset's textures and
   geometry are disposed. Leak tests compare counts.
5. **Tuning numbers ship as an engine content layer.** The pixel profile's internal height, the quality presets and
   the tick-blend snap distance are KDL records in `packages/engine/content/`, which a game lists as its first layer.
   This is the first use of the engine layer that E2 built but left empty.

## 2. What was checked

| Question | Result |
|---|---|
| Is artgen's runtime still installable? | Yes. `artgen-runtime-1.5.0.tgz` downloads from the `artgen-v0.14.0` release, and `examples/smoke` already depends on it |
| What does artgen's three.js adapter offer? | `loadPack`, `threeAdapter`, `threeLitAdapter`, `tileTexture`, `billboardAngle` and `riggedModel` (runtime 1.5). `riggedModel` plays a clip per state through an `AnimationMixer`, cross-fades, and picks a level of detail by camera distance |
| What does `artgen export --models` write? | `models/models.json` with each model's file, clips (duration, loop), height, bounds and level-of-detail distances, beside `<pack>/pack.json`. `art:sync` can build the manifest from those two files without reading a `.glb` |
| Can the engine run the artgen command line? | Only in a game repo with artgen's committed install (`tools/artgen/`, `art/`). This repo has none yet. The plan puts the repo's own art direction after E3. `art:sync` therefore reads an export folder, and runs the export first only when the install is there |
| Has the A1–A6 artgen release landed? | Not yet (image_tools `main` is on A4). Nothing in E3 needs it. The four open artgen choices were settled on 2026-12-01 and only touch E7, E12 and E14 |
| Does the existing fixture art cover the accept? | Yes. `examples/smoke/public/assets/` holds the ghoul (8 facings, idle and walk, normal map), the linoleum and ward-wall tiles, and the rigged warden (4 clips, 12 bones, 3 levels of detail), copied from billboard-crawler with a README |

## 3. Where each part lives

| Module | Layer | Simulation rules | Entry point | Holds |
|---|---|---|---|---|
| `scene` | core | yes | `display-engine/scene` | Components, kinds and the level block in section 4, and `scenePlugin` |
| `assets` | client | no | `display-engine/assets` | The asset store, groups, placeholders (section 7) |
| `render` | client | no | `display-engine/render` | `createEngine`, views, greybox, lights, environment, profiles, quality, recovery, debug lines (sections 5 and 6) |
| `artgen` | client | no | `display-engine/artgen` | Loaders and views for artgen packs and models (section 8) |
| `artgen/dev` | client | no | `display-engine/artgen/node` | `art:sync` in Node |

`scene` is a new name in `ENGINE_AREAS`. `render` depends on `assets`; `artgen` depends on both. `createEngine` lives
in `render` because the frame loop exists to draw. Later client modules (input, audio, ui) join it as plugins with
frame-stage systems, not by editing it.

## 4. The data drawing reads

All of this is in `scene`, registered by `scenePlugin`. Names follow the data contract: `ArtModel` is `art-model`.

### 4.1. Components

| Component | Fields | Notes |
|---|---|---|
| `Shape` | `kind` one of `box`, `sphere`, `capsule`, `cylinder`, `cone`, `plane` (arg); `size` vec3 (1, 1, 1); `color` (`#a0a0a0`); `castShadow` bool (true); `receiveShadow` bool (true) | A greybox shape. `size` is the bounding box in metres. The shape stands on the entity's origin (its base at y = 0), except `plane`, which lies flat at y = 0 with `size` x by z |
| `ArtModel` | `model` ref `model` (arg); `scale` num (1) | Draws the model. Its clip follows `Animator` when the entity has one |
| `ArtSprite` | `sprite` ref `sprite` (arg); `lit` bool (false); `variant` int (0) | A billboard. Facing comes from the entity's yaw and the camera. Its state follows `Animator` |
| `ArtSurface` | `tile` ref `sprite` (arg); `tileSize` num (1) | Puts a repeating tile on the entity's `Shape`, one tile per `tileSize` metres |
| `Animator` | `state` text (`idle`, state); `since` int (0, state); `rate` num (1, state) | The animation state and the tick it began. Set it with `setAnimation(world, e, state)`, which writes `since` only when the state changes |
| `Light` | `kind` one of `point`, `spot`, `directional` (arg); `color` (`#ffffff`); `intensity` num (1); `range` num (0 = no limit); `decay` num (2); `angle` angle (30°, spot only); `castShadow` bool (false) | A light at the entity. A spot or directional light points along the entity's +z |
| `Hidden` | none | The entity keeps its views but they are not drawn |

`Animator` holds only state fields, so reload never resets an animation. `rate` lets a system speed the walk clip up
to match movement. The simulation may read clip lengths from the `model` record (4.2), so a system can time an attack
in ticks without loading a file.

### 4.2. Kinds

| Kind | Fields | Written by |
|---|---|---|
| `model` | `file` text (empty = no file yet); `rigged` bool; `height` num; `bounds` struct `{ min vec3, max vec3 }`; `clips` list of struct `{ state (arg), duration, loop }` (`each: 'clip'`); `lods` list of num | `art:sync`, or by hand as a stand-in before the art exists |
| `sprite` | `pack` ref `pack`; `kind` text; `states` list of text; `facings` int; `size` vec2 (pixels); `anchor` vec2 (pixels) | `art:sync` |
| `pack` | `pixelsPerMetre` num (32); `normals` bool (false) | By hand, in the game's content. The pack's files are at `<asset base>/<id>/pack.json`, artgen's layout |
| `display` | `internalHeight` int (0 = full resolution); `maxPixelRatio` num (2); `antialias` bool | The engine layer, ids `pixel` and `smooth`. `game.profile` picks one |
| `quality` | `resolutionScale` num; `shadowMapSize` int (0 = no shadows); `drawDistance` num | The engine layer, ids `low`, `medium`, `high` |
| `render-settings` | `quality` ref `quality` (`medium`); `snapDistance` num (2) | The engine layer, one record with id `default`. A game record of the same id replaces it |

**A stand-in model.** Before a model exists, a game writes `model "orc" height=1.8` by hand. Its `file` is empty, so the
view draws a placeholder capsule of that height. When `art:sync` later writes a `model "orc"` record into the generated
layer, which comes after the game's own, it replaces the stand-in whole. Art is never a blocker, and the prefab never
changes.

### 4.3. The `environment` level block

```kdl
environment background="#06070c" {
    fog "#06070c" near=2.5 far=9
    ambient "#8090b0" intensity=0.35
    sky top="#101828" bottom="#06070c"
    sun "#fff0d0" intensity=1.2 {
        direction -0.4 -1 -0.3
    }
}
```

Every part is optional. `sky` draws a gradient dome and overrides `background`. `sun` is a directional light that
casts shadows when the quality allows. A level without the block draws on black with a dim ambient light.

### 4.4. The engine content layer

`packages/engine/content/render.kdl`:

```kdl
display "pixel" internal-height=200 max-pixel-ratio=1 antialias=#false
display "smooth" internal-height=0 max-pixel-ratio=2 antialias=#true
quality "low" resolution-scale=0.75 shadow-map-size=0 draw-distance=40
quality "medium" resolution-scale=1 shadow-map-size=1024 draw-distance=80
quality "high" resolution-scale=1 shadow-map-size=2048 draw-distance=160
render-settings "default" quality="medium" snap-distance=2
```

`display-engine/content/node` exports `ENGINE_CONTENT`, the folder's absolute path, so a game writes
`layers: [ENGINE_CONTENT, 'content', 'art.gen']`. A game that draws nothing need not list it.

## 5. The browser host

```ts
const engine = await createEngine({
  canvas,                       // an HTMLCanvasElement, or a parent element to make one in
  content,                      // loadContent(json), as for createSim
  plugins: [game, artgenPlugin()],
  seed: 1,
  loop: 'auto',                 // 'auto' runs on requestAnimationFrame; 'manual' waits for engine.advance
  assetBase: import.meta.env.BASE_URL + 'assets/',
});
await engine.loadLevel('sandbox');     // preloads the level's assets with progress, then loads it in the sim
engine.camera                          // the three.js camera; E4 replaces it with rigs
engine.advance(ticks, alpha)           // manual mode: run ticks, then draw one frame at blend fraction alpha
engine.setQuality('low')
engine.debug.line(from, to, '#ff0000') // drawn on the next frame only
engine.stats()                         // { views, assets, geometries, textures, programs, calls, triangles }
engine.dispose()
```

### 5.1. One frame

`auto` mode follows the plan's section 5.2:

1. Add the real time since the last frame to an accumulator, capped at 0.25 s.
2. While the accumulator holds a whole tick and fewer than 5 ticks have run this frame: copy each viewed entity's
   current transform to its previous transform, run one tick, subtract one tick. After 5 ticks, drop the rest.
3. Run the frame stages `input`, `update`, `camera`, `sync`, `render`, `ui` with `alpha` = accumulator ÷ tick length.

`manual` mode does steps 2 and 3 for a given tick count and alpha. Browser checks use it, so no clock touches a picture.

`loadLevel` is a host call, not a command, because it fetches files. It asks the content for the level's spawns, walks
each spawn's prefab (and its children) for asset references, preloads them as the group `level:<id>` with a progress
callback, calls the sim's `loadLevel`, then releases the previous level's group. A level change requested by a rule
(`load-level`) is noticed after the tick and runs the same preload; the old level's entities are already gone, so its
views free themselves on the next frame. Tick-time `load-level` does not wait for the preload: assets that are not
ready draw as placeholders for a few frames and then appear.

### 5.2. Blending between ticks

The host keeps, for each entity with a view, the world transform after the last tick and the one before it. In `sync`
it places the entity's root object at the blend: positions mixed linearly, rotations by spherical blend, scales
linearly. An entity seen for the first time uses its current transform for both. When the position moves more than
`snapDistance` in one tick, the view jumps instead of sliding. This is client state and is never saved.

### 5.3. Display profiles and resizing

- `pixel`: the drawing buffer is `internalHeight` pixels high and as wide as the canvas's aspect ratio gives. The canvas
  is stretched to its box with `image-rendering: pixelated`. Textures use nearest filtering (artgen's already do).
- `smooth`: the buffer matches the canvas box times `min(devicePixelRatio, maxPixelRatio)` times `resolutionScale`.

A `ResizeObserver` on the canvas recomputes the buffer size and the camera's aspect ratio. The canvas fills its parent.

### 5.4. Quality

`setQuality(id)` applies the record: buffer scale, shadow map size (0 turns shadow maps off), and the camera's far plane
and fog limit at `drawDistance`. The start value is `render-settings.quality`. Choosing a value from a start-up
measurement, and saving the player's choice, belong with the settings store in E8.

### 5.5. Losing the graphics context

On `webglcontextlost` the host calls `preventDefault()` and stops drawing; ticks keep running. On
`webglcontextrestored` three.js rebuilds its own state, every texture, geometry and program uploads again on the next
draw (the asset store keeps the source images and arrays), and the host draws. `engine.stats().contextLosses` counts
losses. The check forces a loss through `WEBGL_lose_context` and compares the picture after restore with the stored one.

### 5.6. Debug lines

`engine.debug.line(a, b, color)`, `box(min, max, color)` and `cross(at, size, color)` add to one `LineSegments` whose
buffer grows as needed and is cleared after each frame. Debug lines are never drawn in a frame unless called during it.

## 6. Views

```ts
export interface ViewType<C extends readonly Component[]> {
  name: string;
  needs: C;                                      // the entity must have all of these
  create(ctx: ViewContext, e: Entity): View;
}
export interface View {
  object: Object3D;                              // added under the entity's root object
  update(ctx: ViewContext, e: Entity, frame: FrameInfo): void;   // every frame, after blending
  dispose(): void;                               // free three.js objects, release assets
}
// FrameInfo: { tick, alpha, dt, camera }. ViewContext: { world, content, assets, scene, warn }.
```

- Plugins list view types in a new `views` field that `createEngine` reads; the sim ignores it.
- In `sync`, for each view type, the host runs the type's query. An entity in the query without a view gets one. A view
  whose entity left the query (despawned, restored away, component removed) is disposed. Each entity with any view has
  one root `Object3D`; the root goes when its last view does.
- `update` reads data every frame. A view that builds geometry from data (a `Shape`'s size) keeps the values it built
  with and rebuilds only when they change, so content reload works with no hook.
- `Hidden` sets the root's `visible` to false.
- The world is locked during frame stages (data contract 9.2), so a view cannot change game state.

The render module provides views for `Shape`, `Light` and `ArtSurface` on a shape (a textured material in place of the
plain one). The artgen module provides views for `ArtModel` and `ArtSprite`.

**Greybox shapes** share one geometry per kind and size and one `MeshLambertMaterial` per colour, through the asset
store (keys such as `geometry:box:1,2,1`), so a thousand crates cost one geometry and one material.

**Animation.** A view with an `Animator` computes `t = ((tick − since) + alpha) × dt × rate` seconds. When the state
differs from the one playing, it starts that clip, cross-fading for a rigged model. It then sets the clip to `t`
(advancing by the difference from the last frame, or restarting when `t` went backwards, as after a restore). A state
the asset lacks plays `idle`, and warns once.

**Levels of detail.** `riggedModel` already holds artgen's levels and picks one by camera distance; the view calls it
with the camera each frame. Levels for static models wait for artgen package A5 (plan 7.3).

## 7. Assets

```ts
const store = createAssetStore({ base, loaders, warn });
const handle = store.acquire<T>('model:warden');   // { key, value: T | undefined, ready: Promise<T>, failed: boolean }
store.release(handle);
const group = store.group('level:sandbox');
await group.preload(['model:warden', 'pack:main'], (done, total) => …);
group.release();
store.stats();        // { live, loading, failed, byKind }
```

- A key is `<kind>:<id>`. A loader per kind turns the id into a value and a dispose function. The render module
  registers `geometry` and `material`; the artgen module registers `pack`, `pack-lit`, `model` and `tile`.
- Each key has one load and a holder count. `acquire` adds a holder and starts the load if needed; `release` removes
  one, and at zero the store disposes the value. A key released while loading is disposed when its load ends.
- **A failed or unknown asset never stops the game.** The handle reports `failed`, the store warns once per key with
  the reason, and views draw a placeholder: a magenta and black checked box at the size the content gives (a model's
  bounds or height, a sprite's size over `pixelsPerMetre`, or 1 m). The placeholder's geometry and material are
  themselves store assets.
- A group is a named list of holders. `preload` acquires each key and resolves when all are loaded or failed.
- The typed manifest is the content: `Models`, `Sprites` and `Packs` in `content.gen.ts` are the typed ids, and the
  records hold what loading needs.

## 8. The artgen bridge and art:sync

### 8.1. The bridge

`artgenPlugin()` returns a plugin with the loaders in section 7 and the two views:

- `pack:<id>` loads `<base><id>/pack.json` with `threeAdapter({ pixelsPerUnit })`; `pack-lit:<id>` uses
  `threeLitAdapter` with normals when the pack record says it has them. Disposing calls `pack.dispose()`.
- `model:<id>` loads `<base>models/<file>` with `GLTFLoader` through `riggedModel` for rigged files, plain glTF
  otherwise. The cached value is the loaded file. Each view clones it with `SkeletonUtils.clone`, so many wardens share
  geometry and textures but have their own skeletons and mixers.
- `tile:<pack>/<id>` makes `tileTexture` once per tile, shared by every surface; a surface sets its own repeat on a
  clone of the texture that shares the image.
- The `ArtSprite` view makes `pack.sprite(id)` under the entity root, picks the facing each frame with
  `billboardAngle(yaw, root, camera)`, and plays the `Animator` state.

### 8.2. art:sync

`npm run art:sync` runs `node packages/engine/src/artgen/dev/cli.ts sync` for every example whose `content.config.ts`
has an `art` section; `art:sync -- --check` fails when a generated file is stale, and `content:check` runs it.

```ts
export default defineContentConfig({
  title: 'sandbox',
  layers: [ENGINE_CONTENT, 'content', 'art.gen'],
  plugins: [scenePlugin, game],
  art: { exportDir: 'public/assets' },
});
```

1. If the game has `tools/artgen/artgen.js` and `art/artgen.config.json`, run `node tools/artgen/artgen.js export
   --models` first, and read `exportDir` from that config's `export.packDir`. Otherwise use the export already there.
2. Read every `<exportDir>/<pack>/pack.json` and `<exportDir>/models/models.json`.
3. Write `art.gen/art.kdl`: one `sprite` record per pack asset and one `model` record per model, sorted by id, with a
   header saying it is generated.
4. Run the content build, so `content.gen.ts` gains the typed ids.

Fixture art copied from image_tools keeps its README naming the source example and recipes.

## 9. The sandbox

`examples/sandbox/` is the example for this phase and the place to look at anything drawn later.

- **Content.** Floor and walls as `shape` with the linoleum and ward-wall surfaces; a row of greybox shapes (box,
  sphere, capsule, cylinder, cone) in different colours; a lamp `light "point"`; the warden prefab
  (`art-model "warden" scale=0.8`, `animator`, `patrol`); the ghoul prefab (`art-sprite "ghoul" lit=#true`,
  `animator state="walk"`); a level `sandbox` with the environment from section 4.3; a level `empty`.
- **Game code.** One component and one system in `src/sim/`: `Patrol` (a list of points, a speed, the next point and
  a wait, all from KDL) moves the entity toward its next point each tick, turns it to face the way it walks, and sets
  `Animator` to `walk`, or `idle` while it waits.
- **Camera.** A fixed camera that orbits the room's centre by an angle the page reads from its hook, until E4.
- **Test hook.** `ready` after the first frame. `info` holds `stats()`, the warden's clip and level of detail, the
  ghoul's facing name, and the renderer name. Methods for checks: `step(ticks, alpha)`, `orbit(angle)`,
  `loadLevel(id)`, `loseContext()` and `restoreContext()`.
- **Stress.** `?movers=1000` adds a thousand patrolling greybox shapes and reports frame and tick times in `info`.

## 10. Files to create

```text
packages/engine/content/render.kdl         the engine content layer (4.4)
packages/engine/src/scene/
  components.ts   Shape, ArtModel, ArtSprite, ArtSurface, Animator, Light, Hidden, setAnimation
  kinds.ts        model, sprite, pack, display, quality, render-settings, the environment block
  plugin.ts       scenePlugin
  index.ts
packages/engine/src/assets/
  store.ts        the store, holders, groups, stats
  placeholder.ts  the checked placeholder
  index.ts
packages/engine/src/render/
  engine.ts       createEngine, the frame loop, manual mode, loadLevel, stats
  views.ts        view types, the per-frame match, entity roots
  blend.ts        previous and current transforms, snapping
  greybox.ts      Shape geometries and materials, ArtSurface on shapes
  lights.ts       Light and the environment block
  display.ts      profiles, quality, resizing
  recovery.ts     context loss and restore
  debug.ts        debug lines
  index.ts
packages/engine/src/artgen/
  loaders.ts      pack, pack-lit, model and tile loaders
  views.ts        ArtModel and ArtSprite views
  plugin.ts       artgenPlugin
  index.ts
  dev/sync.ts     reading an export, writing art.gen/art.kdl
  dev/cli.ts      art:sync and --check
examples/sandbox/                           section 9
tests/accept/sandbox.spec.ts               the browser checks in 11.2
```

Each `.ts` file under `scene`, `assets` and `artgen/dev`, and `blend.ts` and `views.ts` in render, has a test file
beside it that runs in Node. The rest of render and artgen is covered by the browser checks.

## 11. Tests that define done

### 11.1. In Node

1. Every `scene` component and kind decodes from KDL, and the engine content layer checks and compiles.
2. A stand-in `model` in the game layer is replaced whole by the generated layer's record of the same id.
3. `setAnimation` writes `since` only when the state changes, and an `Animator` survives save, restore and reload.
4. The asset store: one load per key whatever the holder count; disposal at zero holders; a key released while
   loading is disposed when the load ends; a failed load warns once and reports `failed`; a group's `release` frees
   exactly what its `preload` took.
5. The view match, with a stand-in view type that counts objects: spawn creates, despawn disposes, removing a component
   disposes, restore rebuilds, and after 1,000 random spawns and despawns the live count equals the matching entities.
6. Blending: half way between two ticks gives the midpoint and the half rotation; a jump past `snapDistance` snaps.
7. `art:sync` turns the fixture export into the expected `art.kdl`, and `--check` fails after the export changes.
8. **Tick budget.** The sandbox's sim with 1,000 patrolling entities costs under 4 ms a tick (median of 200 ticks).

### 11.2. In the browser (`npm run accept:sandbox`)

1. **Pictures.** After 30 fixed ticks the sandbox matches `sandbox-front.png`: greybox shapes, textured room, the
   warden mid-walk on its path, the ghoul. Orbited by 135°, it matches `sandbox-orbit.png`, and the hook reports a
   different ghoul facing.
2. **Walking.** After 60 more ticks the warden is at a different place, its clip is `walk`, and it faces its next point.
3. **Leaks.** From the `empty` level, load `sandbox`, then `empty` again: `stats()` views, assets, geometries and
   textures return to their first values.
4. **Recovery.** Lose and restore the context: the next frame matches `sandbox-front.png` and `contextLosses` is 1.
5. **Placeholder.** A prefab naming a model whose file is missing draws the placeholder and logs one warning, and the
   page keeps running.
6. **Profiles.** With `profile="pixel"` the drawing buffer is 200 pixels high whatever the canvas size; resizing the
   page keeps it so and updates the aspect ratio.

## 12. Left open for the build sessions

- How the per-frame view match is stored, as long as test 11.1.5 holds and 1,000 views cost under 1 ms a frame.
- Whether greybox materials are Lambert or Standard in the `smooth` profile.
- The exact placeholder pattern and colours.
- How the sandbox lays out its room, as long as the pictures show every part named in 11.2.1.
- Whether `examples/smoke` is rebuilt on the engine or kept as the raw three.js reference.

Decided against, so do not add them: a second scene graph or component for parenting views (use `Parent`), a clock
anywhere in animation, views that write to the world, and asset loading inside a tick.

## 13. What was built

| Part | Where |
|---|---|
| The `scene` module: `Shape`, `ArtModel`, `ArtSprite`, `ArtSurface`, `Animator`, `Light`, `Hidden`, `setAnimation`, the six kinds, the `environment` block, `scenePlugin` | `packages/engine/src/scene/` |
| The engine content layer (display profiles, quality presets, render settings) and `ENGINE_CONTENT` | `packages/engine/content/render.kdl`, `content/dev/node.ts` |
| The asset store: one load per key, holder counts, disposal at zero, release while loading, warn-once failures, groups with progress, the checked placeholder | `packages/engine/src/assets/` |
| `createEngine`: auto and manual loops, at most 5 ticks a frame, frame stages, level preload and group swap (also for rule-driven level changes), `setQuality`, `stats`, context loss and restore, resize every frame | `render/engine.ts` |
| Views matched every frame, entity roots, `Hidden` | `render/views.ts` |
| Tick blending with snapping | `render/blend.ts` |
| Greybox geometry and materials shared through the store, tiles on shapes | `render/greybox.ts` |
| Lights, the environment (background, fog, ambient, sky dome, sun with shadows) | `render/lights.ts` |
| Display profiles and buffer sizing | `render/display.ts` |
| Debug lines | `render/debug.ts` |
| Clip time from ticks | `render/anim.ts` |
| The artgen bridge: `pack`, `pack-lit`, `model`, `tile` loaders; `ArtModel` and `ArtSprite` views with clip playback, levels of detail, facing from the camera; `artgenPlugin` | `packages/engine/src/artgen/` |
| `npm run art:sync` and its `check`, which `content:check` now runs | `artgen/dev/`, root `package.json` |
| The sandbox: room, five greybox shapes, the lamp, the warden on its patrol, the ghoul, the `empty` and `missing` levels, `?movers=1000` | `examples/sandbox/` |
| Seven browser checks | `tests/accept/sandbox.spec.ts` (`npm run accept:sandbox`) |

All of 11.1 passes in Node (tests 1 to 3 in `scene/scene.test.ts` and `content/dev/node.test.ts`, 4 in
`assets/store.test.ts`, 5 in `render/views.test.ts`, 6 in `render/blend.test.ts`, 7 in `artgen/dev/sync.test.ts`, 8 in
`examples/sandbox/src/game.test.ts`). All of 11.2 passes in headless Chromium, plus a seventh check that runs the
thousand movers in the page: about 0.5 ms a tick and 10 ms to draw a frame in software drawing.

## 14. Where it differs from the design

- **Tiles live in the geometry, not in a cloned texture.** A shape with an `ArtSurface` gets its own geometry whose UVs
  count tiles (`geometry:box:8,2,0.2:1`), so every surface shares one texture per tile with no clones. Boxes tile each
  face by that face's own size.
- **`ArtSurface` is drawn by the shape view**, which reads the optional component, rather than by a view of its own.
- **Single values in a level block are properties**, as everywhere since E2: `environment background="#06070c" { … }`.
  Section 4.3's example was written with a child node before the build found that.
- **Billboards cancel their entity's rotation.** The entity's yaw picks the facing; the sprite itself stays upright and
  unturned. A lit billboard is also turned to the camera in the view, because artgen's adapter does it in
  `onBeforeRender`, one frame too late for a single drawn frame. Both are worth raising with image_tools.
- **Model copies dispose their skeletons.** Each copy of a rigged model gets its own skeletons from
  `SkeletonUtils.clone`, and three.js makes a bone texture for each when it is first drawn. The view frees them.
- **The leak check runs one round first.** three.js makes a few objects once per renderer on first use, such as the
  lookup texture its physically based materials share, and keeps them until the renderer goes. The check loads and
  unloads the level once, then measures a second round, which returns exactly to its start.
- **A rigged model shows the placeholder for its first frame.** `riggedModel` answers through a promise even with a
  loaded file, so the model appears on the next frame. Checks step past it.
- **The sandbox's orbit and stress settings are KDL kinds** (`orbit`, `stress`) of its own plugin, so no tuning number
  sits in its TypeScript.
- **`examples/smoke` is kept** as the raw three.js reference that E0 checks; the sandbox is the engine's example.
- **`artgen-runtime` is now a dependency of the engine package**, at the same release file the smoke example uses.

## 15. What was not done

- Choosing a quality preset from a start-up measurement, and saving the player's choice: E8, with the settings store.
- Levels of detail for static models: they wait for artgen package A5. Rigged models use artgen's levels.
- Theme colours from the art direction's palette: E8, with the 2D layer.
- Colliders from model bounds: E5. The bounds are in the `model` records already.
- A session command that runs a level for some ticks in Node. `npm run session -- screenshot sandbox` shows the page.
- Reload does not yet re-preload assets: a prefab changed to name a new model draws a placeholder until its file loads,
  which the view's own holder starts. The E2 gap stays too: reload does not touch a prefab's child entities.
- The repo has no artgen install of its own, so `art:sync` here reads the committed fixture export. Running
  `artgen export` first is written but untested until a game in the repo has `tools/artgen/`.
