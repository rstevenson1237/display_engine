# E7: generation at load time

- **Purpose:** Build phase E7: the `procgen` module of [the plan](../PLAN.md) section 7.1. Generators that run when a
  level loads, the key that names each result, the cache, the worker pool, progress, and the engine's own generators
  for terrain, scatter and sky, with dungeons from `artgen-mapgen`.
- **For:** The session that builds E7, and the phases that use generated worlds: E10 (paths across terrain), E12
  (levels from dungeon and terrain maps) and E14 (strategy maps).
- **Version:** 1, 2026-12-07. Status: built 2026-12-07 (sections 10 to 12).
- **Read first:** [the plan](../PLAN.md) section 7 and phase E7, [the data contract](E1-E2-data-contract.md) sections
  4.7 and 5.4, and [the artgen generation design](A1-A3-artgen-generation.md) section 7. This note changes the data
  contract in one place: `defineGenerator` gains the functions that run a generator (section 3.1).

## 1. Summary

A level's `generate` nodes became requests in E2. E7 runs them. Each request is a generator name, its settings and a
seed. The generator turns them into a result: plain numbers and typed arrays. Loading the level then turns the result
into entities and named places (anchors). Six decisions shape the rest:

1. **A generator is simulation code, and its result is a pure function of the request.** Generators live in
   `procgen/gen/`, under the simulation rules. The sim can always run one itself, so a test in Node, a restored save
   and a level that a rule loads mid-game all get the same world with no browser.
2. **The client only runs them early.** Before `engine.loadLevel` loads a level in the sim, the client works out the
   same requests, reads what it can from the cache and sends the rest to background workers. Each result goes into a
   store the sim reads first. Because a result depends only on its request, where it was made cannot change the game,
   and the state hash does not include the store.
3. **Results are not saved.** A save holds the entities a result made, as it holds any entity, but not the result.
   After a restore the sim makes the result again (from the store or by running the generator), so heights, anchors
   and walls come back without bloating the save.
4. **A key names a result.** The key is the FNV-1a 64-bit hash of the generator name, its version, every setting with
   defaults filled in, and the seed. The cache and the store are keyed by it. Bumping a generator's version makes every
   old result unreachable.
5. **Seeds come from the game seed unless the level fixes one.** `generate "terrain" seed=42` gives the same terrain in
   every game. Without `seed`, the request's seed is `seedFor(gameSeed, 'generate', level, index)`: a new world for
   each game seed, the same world for the same game seed.
6. **The artgen part waits.** Generating artgen recipes at load time needs package A1's release. image_tools has
   merged A1 to A6, but the one release Robert chose has not been cut (the newest is `artgen-v0.14.0`, from before A1).
   This phase builds everything that part needs (keys, cache, pool, progress) and leaves the recipe job type to a
   short follow-up (section 9). *Update 2026-12-09:* the release is out as `artgen-v0.15.0` and is installed; see
   [docs/findings/artgen-v0.15.0.md](../findings/artgen-v0.15.0.md).

## 2. Content

### 2.1. Generators

Each generator is written as a `generate "<name>"` node in a level. Every setting has a default. Sizes are metres.

```kdl
level "outdoors" {
    environment {
        sky top="#3a6ea5" horizon="#c9dcef" bottom="#55606a" stars=0 sun-size=4
        sun "#fff4e0" intensity=1.4 { direction -0.5 -0.7 -0.4 }
    }
    generate "terrain" seed=3 size=64 cells=64 height=5 feature=20 octaves=4 roughness=0.5 flat=6 {
        colors low="#4b6b3a" high="#9a8f6a"
    }
    generate "scatter" prefab="rock" seed=4 density=1.5 spacing=2.5 radius=30 clear=6 max-slope=30
    generate "scatter" prefab="tree" density=0.8 spacing=3 radius=30 clear=8
}
```

| Generator | Settings (default) | Result | What loading the level does |
|---|---|---|---|
| `terrain` | `seed`; `size` (64, the square's side); `cells` (64 per side); `height` (6, the highest point above the lowest); `feature` (24, metres across the largest hills); `octaves` (4); `roughness` (0.5, each octave's share of the last); `flat` (0, a radius at the centre kept level, blending out over the same distance again); `at` (0 0 0, the centre); `colors` `low` and `high` | `heights`: `(cells + 1)²` heights, row by row along x then z, lowest 0 | One entity with `Transform` at `at` and a `terrain` component holding the key and the size. The physics module gives it a heightfield collider; the procgen view draws it |
| `scatter` | `seed`; `prefab` (a prefab ref, required); `density` (1 per 100 m²); `spacing` (2, the least distance between two); `radius` (20, a circle round `at`); `clear` (0, a circle round `at` left empty); `max-slope` (90 degrees); `at`; `turn` (#true: a random yaw) | `points`: x and z of each point, `turns`, `seeds` | One entity per point from `prefab`, standing on the terrain (the highest `terrain` entity under it, or `at.y`), skipping points steeper than `max-slope` |
| `dungeon` | `seed`; `cols` (40); `rows` (30); `rooms` (8); `min-size` (3); `max-size` (8); `caves` (0.15); `round` (0.1); `loops` (0.25); `doors` (0.6); `corridor-width` (1); `spacing` (2); `cell` (2, metres per cell); `wall-height` (3); `at`; `colors` `floor` and `wall` | `cells`: `cols × rows` owners (−1 rock, else an index into `owners`), `owners` (`room:<id>` or `corridor:<n>`), `rooms` (id and centre, in cells), `doors` (cell, kind) | One entity with a `dungeon` component (key, cell size, wall height). Anchors `room-1` to `room-N` at the room centres, in file order of the rooms, and `entrance` at the first room. The procgen view draws floors and wall blocks. Colliders and doors are E12's level builder |

`seed` is optional on every generator (decision 5). A setting a generator does not use is an error at compile time,
as E2 already checks.

### 2.2. The sky

The sky is drawn every frame by a shader, so it needs no generator. E3's two-colour sky gains settings:

| `sky` setting | Default | Meaning |
|---|---|---|
| `top`, `bottom` | as E3 | Colours straight up and straight down |
| `horizon` | none | A third colour at the horizon. Without it the sky blends top to bottom as in E3 |
| `sun-size` | 0 | The sun's disc, in degrees across, drawn along the `sun` block's direction in its colour. 0 draws none |
| `stars` | 0 | The share of the sky's star cells lit, 0 to 1. Stars fade out below the horizon |
| `seed` | 0 | Where the stars are |

The stars come from a hash of the view direction in the shader. A stored picture checks the look.

## 3. Interfaces

### 3.1. Defining a generator (core)

`defineGenerator` keeps its E2 form and gains three optional functions. A generator with none of them is still only a
schema, as the E2 test fixtures are; loading a level skips it with a warning.

```ts
interface GenerateContext { readonly level: string; readonly index: number; readonly key: string; readonly seed: number }

defineGenerator('terrain', schema, {
  version: 1,
  /** Pure. Settings with defaults filled, and the seed, to a result of numbers, strings, arrays and typed arrays. */
  generate(settings, seed): TerrainResult,
  /** Once, when the level loads: make entities. Runs before the level's spawns. */
  place(world, result, settings, ctx): void,
  /** When the level loads and after every restore: fill what is not saved, such as anchors. */
  publish(world, result, settings, ctx): void,
});
```

### 3.2. Running requests (content)

`content/generate.ts` holds what both the sim and the client call:

| Name | What it does |
|---|---|
| `Generated` | An unsaved resource: the results store, a map from key to result |
| `levelRequests(content, registry, gameSeed, level)` | Every runnable request of a level, in file order: generator, settings with defaults, seed, key |
| `requestKey(name, version, settings, seed)` | The key of decision 4 |
| `resultOf(world, request)` | The stored result, or runs the generator and stores it |
| `runLevelGenerators(world, level)` | For each request in order: `resultOf`, `place`, `publish`. `loadLevel` calls it after clearing the old level and before the spawns, so a spawn can stand at an anchor. The store then holds only this level's results |
| `republishLevel(world)` | After a restore: `resultOf` and `publish` for the current level, no `place`. The content plugin's `load` calls it |

A generator that throws is skipped with a warning naming the generator, the level and the key. The level loads
without it (plan 11.3: a missing asset never stops the game).

### 3.3. The procgen module

| Export | Layer | What it is |
|---|---|---|
| `display-engine/procgen/gen` | simulation | `Terrain` and `DungeonMap` components; the `terrain`, `scatter` and `dungeon` generators; `procgenContent`, the plugin content configs and Node tests list; `heightAt(world, x, z)`; `encodeResult` and `decodeResult`; the noise functions |
| `display-engine/procgen` | client | `procgenPlugin(options)`: `procgenContent` plus the terrain and dungeon views and the client part that runs requests early; `GenCache`; `WorkerPool`; the worker entry `serveGenerators(generators)` |

**Noise.** Value noise on an integer lattice, hashed with `Math.imul`, smoothed with the quintic fade, summed in
octaves. It uses only adds, multiplies and floors, so every JavaScript engine gives the same bits.

**Encoding.** A result is stored and sent as one `ArrayBuffer`: a 4-byte header length, a JSON header in which every
typed array is replaced by `{ "$array": "<type>", "at": <offset>, "length": <n> }`, then each array's bytes, aligned
to 8. `decodeResult(encodeResult(r))` equals `r`, and the same result always encodes to the same bytes, which is what
"byte-identical" is checked on.

### 3.4. The client part

`procgenPlugin({ worker, workers, cacheName, cacheLimit })`:

- `worker`: makes one worker. Default: the engine's own entry, which serves the engine's generators. A game with its
  own generators writes a three-line worker that calls `serveGenerators([...engineGenerators, ...mine])` and passes
  its factory.
- `workers`: how many. Default: one fewer than `navigator.hardwareConcurrency`, at least 1 and at most 4.
- `cacheName`: the Cache Storage cache. Default `display-engine-gen-1`. `cacheLimit`: 200 MB, oldest used first out.

The engine gains one hook for it. A client part may have `prepareLevel(id, progress)`, which `engine.loadLevel` awaits
before it preloads assets. Progress counts requests first, then assets.

For each request of the level, in order:

1. Already in the store: nothing to do.
2. In the memory cache or Cache Storage: decode it and put it in the store.
3. Otherwise send it to a worker. Identical keys are sent once. A result comes back as transferred bytes, is written
   to Cache Storage, decoded and stored.

If a worker fails or none can be made, the request is left out of the store and the sim runs it during `loadLevel`,
which logs that it ran on the main thread. A level that a rule loads mid-game also runs its generators in the sim.

`stats()` reports `{ generated, memoryHits, cacheHits, failed, workerMs, mainMs }` for checks.

### 3.5. Drawing

- **Terrain view.** One mesh per `terrain` entity: an indexed grid with smooth normals and vertex colours blended
  from `low` to `high` by height. Built when the view is made, freed with it.
- **Dungeon view.** One `InstancedMesh` of boxes for the walls (each rock cell next to floor) and one plane per floor
  run, in the dungeon's colours. E12 replaces it with kit pieces.
- **Scatter** makes ordinary entities, so their own views draw them.

### 3.6. Physics

The physics module gives an entity with a `terrain` component a fixed heightfield collider from the stored heights.
It reads them through `terrainHeights(world, e)`, so physics needs `procgenContent` installed only when a level
generates terrain. The collider is rebuilt when the entity's body is made, so after a restore it comes back with the
republished heights.

## 4. Files

```text
packages/engine/src/content/generate.ts        Generated, levelRequests, requestKey, resultOf, runLevelGenerators, republishLevel
packages/engine/src/procgen/gen/index.ts       procgenContent and exports
packages/engine/src/procgen/gen/noise.ts       hash, value noise, fbm
packages/engine/src/procgen/gen/codec.ts       encodeResult, decodeResult
packages/engine/src/procgen/gen/terrain.ts     Terrain, the terrain generator, heightAt, terrainHeights
packages/engine/src/procgen/gen/scatter.ts     the scatter generator
packages/engine/src/procgen/gen/dungeon.ts     DungeonMap, the dungeon generator over artgen-mapgen
packages/engine/src/procgen/cache.ts           GenCache: memory and Cache Storage, size limit
packages/engine/src/procgen/pool.ts            WorkerPool
packages/engine/src/procgen/worker.ts          serveGenerators, and the engine's default worker entry
packages/engine/src/procgen/views.ts           terrain and dungeon views
packages/engine/src/procgen/plugin.ts          procgenPlugin and its client part
examples/sandbox/content/levels/outdoors.kdl   terrain, rocks and trees, a sky with a sun
examples/sandbox/content/levels/dungeon.kdl    a dungeon from a seed, with greybox markers at anchors
tests/accept/procgen.spec.ts                   the browser checks
```

`artgen-mapgen` 0.14.0 is added to the engine from the `artgen-v0.14.0` release. The dungeon generator imports only
`artgen-mapgen/dungeon/index.js`, which draws nothing and needs no WebAssembly.

## 5. Tests in Node

1. Noise and each generator give byte-identical encodings on two runs, and a fixed hash for one request each, so a
   change in output is seen.
2. `requestKey` is the same whatever order settings are written in and whether a default is written out, and differs
   when the seed, a setting or the version differs.
3. The codec round-trips every typed array type and nested data.
4. A level with generators loads in a sim, and two sims with the same seed and commands have equal hashes after 300
   ticks. A different game seed gives a different terrain unless the level fixes the seed.
5. A result already in the store is used, not made again (a counting generator).
6. Save and restore: the restored sim has the same anchors and terrain heights, and runs on to the same hash.
7. A throwing generator warns and the level still loads.
8. Scatter: no two points closer than `spacing`, none inside `clear`, all inside `radius`, all on the terrain's height.
9. Dungeon: anchors `room-1` to `room-N` exist at room centres, the cells match `artgen-mapgen` run directly.
10. Physics: a ray cast down onto generated terrain hits at `heightAt` within 2 cm at many points, and a character
    body stands on it.
11. The pool, with fake workers: no more than `workers` jobs at once, identical keys sent once, a worker error marks
    the request failed. The cache, with a fake Cache Storage: hit, miss, and eviction of the oldest used beyond the
    limit.
12. Timing: the 128-cell terrain, 400-point scatter and default dungeon each generate within 50 ms in Node, so even the
    main-thread fallback stays inside one slow frame.

## 6. Browser checks

`tests/accept/procgen.spec.ts`, on the sandbox:

1. **Outdoors picture.** The `outdoors` level, a fixed camera, a stored picture.
2. **Dungeon picture**, top-down, stored.
3. **Same dungeon in the browser as in Node.** The hook reports the hash of each result's encoding. The check
   computes the same requests in Node and compares.
4. **A second load reads the cache.** Load `outdoors`, reload the page, load it again: `generated` is 0 and
   `cacheHits` is the request count.
5. **No frame blocked over 50 ms.** With the cache emptied, load a large level (`outdoors-large`: a 192-cell terrain and
   two dense scatters) while a long-task observer runs. No main-thread task during generation takes over 50 ms, and
   generation happened in workers (`workerMs` above 0).

## 7. Decisions open for review

None needs Robert before building. These were chosen as the default reading of the plan:

| Point | Chosen | Alternative |
|---|---|---|
| Who runs generators | The sim always can; the client runs them early | Only the client, with the sim waiting: breaks Node tests and restores |
| Where scatter points stand | On terrain, resolved when placing, so generators stay independent and run in parallel | Scatter takes the terrain result as input: a dependency order in the pool |
| Dungeon colliders and doors | E12 | Now: E12 rebuilds them from kit pieces anyway |
| Scatter as entities | Yes, every point an entity | Instanced decoration with no entities: E16, if the benchmark asks |

## 8. Order of work

1. Content side: `defineGenerator` options, `content/generate.ts`, loading and restoring, with tests 2, 4 to 7.
2. `procgen/gen`: noise, codec, terrain, scatter, dungeon, with tests 1, 3, 8, 9, 12.
3. Physics heightfield, test 10.
4. Client: cache, pool, worker, views, plugin, the engine's `prepareLevel` hook, test 11.
5. Sandbox levels and the browser checks.
6. Close this note.

## 9. The artgen part, for when A1 is released

*Built 2026-12-09 on `artgen-v0.15.0`; see the closing parts, 10 to 12, for what was built and where it differs.*

Unchanged from [the artgen generation design](A1-A3-artgen-generation.md) section 7, on top of this phase:

- `art-model … bake="load"` adds a request of a new job type, `recipe`, to `levelRequests`. Its key is
  `artgen-generate`'s `requestKey`, not the engine's.
- The worker entry gains a `recipe` job that imports `artgen-generate` and the recipe bundle, and returns `.glb` bytes
  (or arrays, with A6). The cache already stores bytes by key.
- The model view takes a generated model from the store when there is one, and the greybox shape until then.
- Accept: the artgen note's section 7.4.

## 10. What was built

- **Running generators in the sim.** `defineGenerator` takes `version`, `generate`, `place` and `publish`.
  `content/generate.ts` has `Generated`, `GenerateStats`, `levelRequests`, `requestKey`, `resultOf`,
  `runLevelGenerators` and `republishLevel`. `loadLevel` clears the anchors and runs the level's generators before
  its spawns. A generator that throws is skipped with a warning and the level still loads.
- **`display-engine/procgen/gen`** (simulation): value noise and fBm on `Math.imul` hashes; the codec and
  `hashBytes`; the `terrain`, `scatter` and `dungeon` generators with the `Terrain` and `DungeonMap` components;
  `heightAt`, `sampleTerrain`, `terrainHeights`; `procgenContent`. The dungeon runs `artgen-mapgen` 0.14.0 from the
  `artgen-v0.14.0` release and publishes `room-1` to `room-N` and `entrance`.
- **Physics.** An entity with `terrain` gets a fixed heightfield collider. A ray down meets it within 2 cm of
  `heightAt`, and a character body stands on it.
- **`display-engine/procgen`** (client): `GenCache` (memory, then Cache Storage, 200 MB, oldest used out first),
  `WorkerPool` (one fewer than the cores, 1 to 4, identical keys shared, a failed worker retired), `serveGenerators`
  and the default worker entry, the terrain and dungeon views, and `procgenPlugin()`. `ClientPart.prepareLevel` lets
  `engine.loadLevel` wait for results; progress counts results, then assets.
- **The sky** gains `horizon`, `sun-size`, `stars` and `seed`, drawn in the sky shader every frame.
- **The sandbox** gains the levels `outdoors`, `outdoors-large`, `night` and `dungeon`, orbit records named for them,
  and `hook.prepare`. `tests/accept/procgen.spec.ts` has seven checks: three stored pictures; the dungeon, terrain and
  scatter from the browser's workers equal Node's byte for byte; a reload reads all three results from the cache;
  no long task while `outdoors-large` generates; and leaving the levels frees their meshes and results.
- **The artgen part (section 9), built 2026-12-09 on `artgen-v0.15.0`.** `art-model` gains `bake="load"`, `vary`
  and `param` children; the `model` kind gains `variants`, which `art:sync` writes from the recipe bundle
  (`<export>/recipes/recipes.json`), with a `model` record (`file=""`) for each model recipe that has no exported file.
  A generated model is the asset `model-gen:<recipe>/<variant>[?<param>=<value>…]`. Its loader (`ModelGenerator` in
  `artgen/generated.ts`) reads the bundle, works out the key with `artgen-generate`'s `requestKey`, reads the cache
  (`display-engine-art-<generation>`, memory then Cache Storage), or sends a `recipe` job to the worker pool, then
  parses the `.glb` on the page one model per task. The engine's worker entry imports `artgen-generate/models` and
  the recipe modules only when a recipe job comes. The variant is `1 + (seed mod variants)` from the entity's
  `Origin.seed`, or its root's for a child. `artgenPlugin({ procgen })` shares the procgen plugin's pool; without it the
  artgen plugin makes its own. `ModelView` draws the greybox of the record's size until the model arrives.
- **`ViewType.entityAssets`.** `engine.loadLevel` preloads, after the sim has made the level's entities, the assets
  that depend on an entity: here a varied model's key, which needs the entity's seed. Progress counts them last.
- **The sandbox's `barrels` level**: twenty barrels from one varied prefab and one at variant 0, from image_tools'
  iso-dungeon barrel with a 64-variant approval added (`public/assets/README.md`), and `barrels-refused`.
  `tests/accept/artgen-load.spec.ts` checks the artgen note's section 7.4: at least ten distinct models among the
  twenty (a stored picture); a reload generates nothing and reads every model from the cache; a save restored after
  the level was loaded again gives each barrel its saved variant; a refused request draws a greybox with one warning
  naming the reason; no long task while 18 models generate; variant 0 from the browser is byte for byte the file Node
  generates; leaving the level frees the models.
- **Measured** (this container, SwiftShader, 4 cores): the `barrels` level generates 18 models in about 1.4 s of wall
  time, 3.2 s of worker time over three workers, and 0.25 s of page time parsing, with no task over 50 ms.
- **Measured** (this container, SwiftShader): `outdoors-large` (two 192-cell terrains and two scatters over a 70 m
  radius) generates in about 55 ms of wall time in workers, with 0.4 ms of page time and no long task. Loading it in
  the sim with its results stored takes 3 to 6 ms in Node; without them, 42 ms.

## 11. Where it differs from the design

- **A `restored` hook instead of the content plugin's `load`.** `load` runs only for a plugin that saved something,
  and the content plugin saves nothing. `Plugin` gained `restored(sim)`, which runs after every plugin's `load`.
- **A `Grounds` resource.** Inside a tick, `place` only queues new entities, so the scatter placed in the same load
  could not find the terrain entity. The terrain's `publish` records where each terrain stands, and `heightAt` reads
  that, filtered to the results the store still holds.
- **Rapier's triangle split.** Rapier splits each heightfield cell from (x1, z0) to (x0, z1). `sampleTerrain` and the
  terrain mesh use the same split, so heights agree with the collider to 2 cm. A ray straight down through a vertex
  can slip between Rapier's triangles; the test samples off the lattice.
- **Physics imports `procgen/gen`** for the `Terrain` component and its heights, as it imports `scene` for `Shape`.
  Both are in the simulation layer.
- **`hashBytes` is two 32-bit FNV lanes**, not a true 64-bit FNV, to avoid BigInt. It is only for comparing encodings.
- **Generator prefabs are preloaded.** The engine's `levelAssets` now includes the prefab named by any generator
  setting that refers to a prefab, such as scatter's, so their assets preload with the level.
- **The dungeon's version** was 1000 plus the `artgen-mapgen` minor version (from 0.14.1: `10000 + minor × 100 + patch`), so a new release regenerates every
  dungeon.
- **`display-engine/procgen/serve`** is its own entry, so a game's worker can import `serveGenerators` without
  running the engine's default worker.
- **The 50 ms check measures generation**, the `prepare` step, with a long-task observer and frame gaps. Placing a
  level's entities in the sim is part of loading, not generation, and is measured above in Node.

- **Recipe requests are not in `levelRequests`.** Section 9 put them there. A varied model's key needs the entity's
  seed, which exists only once the sim has spawned the entity, and the key comes from `artgen-generate`, a client
  package. So a generated model is an ordinary asset: a prefab's unvaried model preloads with the level's assets, and
  a varied one in the new `entityAssets` step after the sim loads the level. Entities a rule spawns later generate
  theirs when their view is made. The sim never sees any of it, as the artgen note's 7.2 requires.
- **The worker returns `.glb` bytes, not arrays.** Parsing `.glb` on the page was cheap once images skip three.js's
  blob URL and fetch: `GLTFLoader` gets a plugin that decodes embedded images with `createImageBitmap` straight from
  their bytes, the same texture three.js would make. Before that, a parse cost 30 to 60 ms of page time, nearly all
  in `URL.createObjectURL` and `fetch`; after it, about 14 ms, one model per task.
- **A refused request warns rather than logs an error.** It goes through the asset store's warning, like every missing
  asset ("asset model-gen:barrel/0?hoops=2 is missing: barrel: {…} refused: hoops is not an open parameter (open:
  bulge). Drawing a placeholder"), once. The generator remembers the failure and does not retry it in the session.
- **Failed checks warn.** A generated model whose checks fail is still used; each failed check is a warning naming the
  model, variant and check.
- **The engine's Vite plugin sets `worker.format` to `es`** when the game sets none, because the worker imports
  `artgen-generate` lazily, which classic workers cannot do in a build.
- **The cache is its own**, `display-engine-art-<generation>` (artgen note 7.3), apart from the generators' cache.

- **From artgen 0.17.0** the `barrels` level is `urns`: the released urn has approved variants of its own, so the approval added by
  hand is gone. The cache is `display-engine-art-2`, because artgen's generation is 2.

## 12. What was not done

- **The artgen part, not done.** Sprites from recipes (`generateSprites`); arrays transferred from the worker
  (C6.5), since parsing `.glb` proved cheap enough; reading `RecipeEntry.model.game` into colliders and speeds in the
  content build (C7.3); articulated and kit models in the model view; `unreviewed` is an option a game passes
  (`import.meta.env.DEV`), not set by the engine itself. `art:sync` runs `artgen export --models` but not
  `--recipes` for a game with artgen installed. A varied prefab keeps every variant its level's entities drew until
  the level ends.
- **Dungeon colliders, doors and kit pieces**, and terrain from an artgen terrain map: E12's level builders.
- **A level that a rule loads mid-game** runs its generators in the sim, on the main thread, with no workers. The
  generators' timing test keeps each under 50 ms at the sizes tested, but a game with very large requests should load
  such levels through `engine.loadLevel`.
- **A restore into a fresh page** regenerates the current level's results in the sim. E15 can run `prepare` first.
- **Scatter makes one entity per point.** Instanced decoration with no entities is E16's, if the benchmark asks.
- **No loading screen.** Progress is reported; E8 draws it.
