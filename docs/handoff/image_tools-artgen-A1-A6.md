# artgen generation and 3D breadth: handoff for image_tools packages A1 to A6

- **Purpose:** Give everything needed to design and build artgen work packages A1 to A6 in `image_tools`, with no
  other document, and fix what the game engine relies on from them.
- **For:** The sessions that build A1 to A6 in `image_tools`, in a project that has no access to the engine's repo.
- **Version:** 2, 2026-12-01. Written against `image_tools` at commit `c659e8f` (release `artgen-v0.14.0`).
- **Status:** Built, and released 2026-12-09 in `artgen-v0.15.0`: [the audit](../findings/artgen-v0.15.0.md) says where it differs.
- **Sources:** This document joins four documents from the engine repo, `rstevenson1237/display_engine`: the plan
  (`docs/PLAN.md`, sections 4.2 and 7), the A1–A3 design (`docs/design/A1-A3-artgen-generation.md`), the A4–A6 design
  (`docs/design/A4-A6-artgen-3d-breadth.md`), and one field of the data contract. Parts B and C are those two designs
  in full. Where this document and a source differ, the source in the engine repo wins, and the difference is a bug in
  this document.

## Contents

- [Part S. Start here](#part-s-start-here)
- [Part B. The A1–A3 design: the generation library, the recipe bundle and reviewed variants](#part-b-the-a1a3-design-the-generation-library-the-recipe-bundle-and-reviewed-variants)
- [Part C. The A4–A6 design: more 3D kinds, game data and speed](#part-c-the-a4a6-design-more-3d-kinds-game-data-and-speed)
- [Part D. The engine-facing contract](#part-d-the-engine-facing-contract)
- [Part E. Decisions, open points and the release checklist](#part-e-decisions-open-points-and-the-release-checklist)

**How the section numbers work.** Each part numbers its own sections with its letter: B4.5 is section 4.5 of Part B.
A reference to another document names it, such as "RIGS3D section 7", which is `docs/RIGS3D.md` in `image_tools`.

## Part S. Start here

### S1. What you are building, in one paragraph

A game built on a three.js engine should be able to ship artgen *recipes* (the small JavaScript modules that draw an
asset) and turn them into models or sprites while a level loads, in a background worker, with many reviewed variants
of one recipe. Today only artgen's command line can do that, and only to files. Packages A1 to A3 make it possible:
a browser-safe generation library (A1), an export of recipes and models that the library reads (A2), and approval of
a counted set of variants (A3). Packages A4 to A6 widen what can be generated and make it usable in games: more kinds
of 3D model (A4), the data a game needs from a model (A5), and speed (A6).

### S2. The engine, as far as artgen needs to know it

The engine is `display-engine`, a TypeScript package on three.js 0.187, built in phases E0 to E17. It is a separate
project. You do not need its code. These facts about it shape the artgen work:

- **Simulation and drawing are separate.** Game state changes only in fixed ticks, from player commands, other state
  and a seeded random number generator. The same game logic runs in Node with no screen. Two runs with the same seed
  and commands must end in the same state. Drawing, sound and menus read the state and never change it.
- **Content is KDL.** Everything that is not a rule lives in `content/*.kdl` files (KDL is a small document language):
  prefabs (entity templates), levels, tables and tuning numbers. A build step checks and compiles them into one data
  file. A prefab names its art like this:

  ```kdl
  prefab "warden" {
      art-model "warden" bake="load" vary=#true {
          param "height" 1.8
      }
      character-body radius=0.3 height=1.8
  }
  ```

- **Each entity has a seed.** The engine's data contract gives every entity an `Origin` component with a `seed`, a
  32-bit unsigned integer fixed when the entity is created and saved with it. The engine picks a variant number from
  it (Part B, section B7.1), so an entity keeps its look across save and load. This is the only part of the engine's
  data contract that artgen work touches.
- **The simulation never depends on a generated asset.** A generated model can differ between machines and arrives
  late, so collider sizes, heights, speeds and clip lengths reach the simulation from content or from build-time data,
  never from a model generated while the game runs (B7.2, C5.1).
- **Conventions are artgen's** (the plan's Decision 8): metres, y up, models face +z, and animation states named
  `idle`, `walk`, `attack` and `hurt`.
- **Toolchain is `image_tools`' own:** TypeScript 5.7, Vite 6, Vitest 4, Node 22, Playwright for browser checks.
- **Drawing uses WebGL 2** through three.js's `WebGLRenderer`. Asset generation runs in background workers on the
  processor.
- **The engine already uses artgen at build time.** Its `art:sync` script runs `artgen export` for sprite packs and
  `artgen rig` or `artgen mesh` per model, reads each model's clips, height and bounds, and writes a typed manifest.
  Its `artgen` module wraps `artgen-runtime` and its three.js adapter (`riggedModel`, `createPack`).

### S3. The two decisions behind this work

Both were approved by the repo owner on 2026-11-15. They are quoted from the plan.

**Decision 12. The repo holds recipes, and each asset says when it is generated.**

- **Chosen:** every asset is a recipe plus a seed. Each asset names one of two times to generate it. *Build* makes a
  file when the game is built: fast to start, one fixed result. *Load* makes it in a background worker when a level
  loads, and caches it: slower the first time, but one recipe gives many variants. Generated files are build outputs.
  Committing them is optional.
- **Alternative:** build time only, as artgen works today.
- **Why:** build time works now and keeps start-up fast. Load time is what makes "every goblin different" and "a new
  dungeon each run" possible without storing each result.

**Decision 13. artgen gains a generation library and wider 3D coverage.**

- **Chosen:** approve the work packages A1 to A6 as requests on `image_tools`. The engine does not wait for them. Each
  one unlocks a named engine feature when it lands.
- **Alternative:** the engine carries its own mesh and texture generator.
- **Why:** artgen already has the art direction, the palette, the meshing, the rigs and the review loop. A second
  generator would drift from it in look and scale.

### S4. What the plan asked for

This table is the plan's original summary of the six packages (its section 7.3). Parts B and C replace its detail.
Two things changed in design: A1 returns `.glb` file bytes, not raw mesh arrays (B4.3), and A6 adds the raw arrays
back as a second result form for speed (C6.5).

| Package | What artgen gains | What it unlocks in the engine | Until then |
|---|---|---|---|
| A1. Generation library | `artgen-core`'s asset renderer released as a browser library with one stable call | Generating artgen assets at load time | Build-time generation through the command line |
| A2. Recipe and model export | `artgen export --recipes` bundles approved recipes, the direction and their parameter lists. `--models` exports every model and lists them in `assets.ts` | A1 has something to run. `art:sync` gets simpler | `art:sync` drives the command line asset by asset |
| A3. Reviewed variant ranges | A brief declares which parameters may vary and how far. A sweep command runs the checks over the variants and draws a sheet for review | Variants made at load time are covered by an approval | One approved variant per brief |
| A4. More 3D templates | Props, buildings, modular wall and floor pieces, vegetation, vehicles with turrets, and rigs for quadrupeds and flyers | Strategy units, outdoor scenes, and dungeon levels built from pieces | Static meshes, greybox shapes, and textured cell blocks |
| A5. Game data in the output | A collision shape, stride length per walk cycle, the contact time of an attack, and levels of detail for static meshes | Better colliders, walk speed and hit timing with no hand tuning | Bounds, hand-tuned speeds, a fraction of clip length |
| A6. Speed | Fewer triangles on flat faces, faster character meshing, results as transferable arrays | Shorter first loads | Caching, and build-time generation for heavy assets |

The plan also set a condition on A3: artgen's strength is that a person approves each asset, and variants made while
the game loads are never seen by a reviewer. A3 keeps that promise by approving a counted set of variants that have
each passed the checks.

What the plan says is generated, and when:

| Asset | Generator | Generated at |
|---|---|---|
| Sprites, tiles, textures, effects, icons | artgen | Build today. Load after A1 |
| Static and rigged models | artgen | Build today. Load after A1 |
| Variants of one model (size, colours, parts) | artgen, the same recipe with other parameters or seed | Load, after A1 and A3 |
| Colour swaps and team colours | A palette row, on the graphics card | Every frame |
| Dungeons and settlements | `artgen-mapgen` library | Build or load |
| Terrain, scatter, sky, sounds | The engine's own generators | Build, load or every frame |

### S5. The six packages, their order and their size

| Package | Design | Needs | Rough size | Unlocks in the engine |
|---|---|---|---|---|
| A1. `artgen-generate` library | B4 | Nothing | M: mostly packaging and moving code out of the CLI | Load-time generation (E7) |
| A2. `export --recipes` and `--models` | B5 | A1 | S–M | A1 has a bundle to run. `art:sync` simplifies |
| A3. Reviewed variants: `vary`, `sweep`, `approve` | B6 | A2 | M | `vary=#true` in release builds |
| A4. Articulated models, rigged creatures, vehicles, buildings, plants, kits | C4 | A1 | L: four parts | Doors and kits (E11, E12), strategy units and buildings (E14), outdoor scenes |
| A5. Game data: collision, speed, events, sockets, levels of detail | C5 | A2, A3 | M | Colliders, walk speed and hit timing with no hand tuning |
| A6. Speed: benchmark, decimation, faster field, arrays | C6 | A1, ships with A5 | M | Short first loads, under the 50 ms frame rule |

Sizes follow the artgen plans: S is about one session, M two or three, L four or more. They are guesses.

```text
A1 → A2 → A3 ─┐
 └→ A4a → A4d → A4b → vehicles, buildings, plants
              └──────────────┴→ A5 → A6 → one release of A1 to A6
```

### S6. How to run the work in `image_tools`

Follow `image_tools`' own phase conventions, as the R7a and R7b notes (`docs/MESHES.md`, `docs/RIGS3D.md`) do:

1. **Bring the design in.** Copy Part B into `image_tools` as the design note for A1 to A3, and Part C for A4 to A6,
   for example `docs/GENERATE.md` and `docs/BREADTH3D.md`. Check each claim about the source against the current
   commit, since this was written at `c659e8f`.
2. **Build one package at a time,** to the accept list in its section. Every package keeps the standing guards green:
   `npm run check`, `npm test`, `check:packages`, `test:packages`, the strict boundary lint, the bench golden hashes,
   and the consumer fixtures (`scripts/artgen-consumer-ci.mjs`). No existing output changes until A5 and A6,
   which change command-line model output once (C6.6).
3. **Register what is new** as other phases have: operations in the operation registry, `OPERATIONS.md` and the Python
   client, brief fields in `artgen schema`, and the asset-production and artgen skills.
4. **Record what was built** in the same note: a "Built" section, where the build differs from the design, and what
   was not done, as `MESHES.md` and `RIGS3D.md` have.
5. **Release once.** The repo owner decided that A1 to A6 are all built first and then shipped as one `artgen-v0.x.0`
   release, with the library package files attached as today. Do not tag a release between packages (C6.6, E3).

### S7. Words used in this document

| Word | Meaning |
|---|---|
| Recipe | An artgen asset module, `base.vN.js`, exporting `meta`, `params`, `render` and `anchors`. It draws with `ctx.lib` and imports nothing |
| Finish | An optional second module that changes a sprite's pixels after the base draws it |
| Brief | An asset's entry in `art/briefs.yaml`: kind, view, size, states, and blocks such as `mesh`, `rigged` and `vary` |
| Direction | The locked art direction, `art/direction.json`: palette, ramps, materials, camera and scale |
| Bundle | `recipes.json` and the recipe modules that `artgen export --recipes` writes (B5) |
| Variant | A number. 0 is the recipe's defaults. Each number above 0 fixes every declared parameter from a hash of the parameter's name and the number |
| Open parameter | A parameter a game may set itself, inside the values a brief allows (B6.2) |
| Sweep | Generating and checking every approved variant of an asset (B6.3) |
| `GENERATION` | A whole number in the library that rises only when the bytes for an unchanged request can change (B4.1) |
| Key | A 16-digit hash of everything that decides a result's bytes (B4.4) |
| Form | What kind of model a result is: static, rigged, articulated, or kit (C4) |
| Level of detail | A copy of a model with fewer triangles, used when it is far from the camera |
| `.glb` | The binary form of glTF, the 3D file format artgen exports and three.js loads |
| Greybox | A plain untextured stand-in shape the engine draws until art arrives |
| E-phases | The engine's build phases. E7 generates assets at load time, E12 builds levels from maps, E14 is the strategy kit, E16 tunes graphics |

## Part B. The A1–A3 design: the generation library, the recipe bundle and reviewed variants

*This part is `docs/design/A1-A3-artgen-generation.md` from the engine repo, version 1 of 2026-11-15, with its sections numbered B1 to B8.*

### B1. Summary

A game should be able to ship an artgen *recipe* (the small JavaScript module that draws an asset) and turn it into a
model or sprites while a level loads. Today only artgen's command line can do that, and only to files.

The test in section B2 shows it already works in a browser worker with no change to artgen's code, only to how it is
packaged. So the work is mostly packaging and a stable interface. This note fixes five things:

1. **One library, `artgen-generate`.** It is a single browser-safe file with one call for models and one for sprites.
   It does no file or network access.
2. **The output is the file format artgen already writes.** A model comes back as the bytes of a `.glb` file (the
   binary form of glTF, the 3D format artgen exports). Sprites come back as a pack. The game loads them with the code
   it already uses for build-time assets.
3. **A recipe bundle.** `artgen export --recipes` writes the recipes, the art direction and their data in a form the
   library reads.
4. **A request has a key.** The same key always means the same bytes, so the game can cache results.
5. **Variants are numbered and approved by count.** An asset approved for 64 variants means variant numbers 1 to 64
   have each passed the checks. The game picks a number. It never invents parameter values.

**What you do with it.** In `image_tools`, build A1, then A2, then A3, each to the accept list in its section. In the engine
repo, build the artgen part of E7 from section B7 once A1 and A2 are released. Robert decided on 2026-12-01 that A1 to
A6 ship together as one artgen release, so in practice that is when the whole release lands.

**Qualifications.**

- Models were tested end to end. Sprites were not: the pieces exist in `artgen-core`, but nobody has run them at load
  time, and their cost is unknown.
- All timings are from one machine with software drawing. Treat them as rough sizes, not budgets.
- Node and Chromium did not always produce identical bytes for the same request (section B2). The promise in section
  4.5 is therefore per JavaScript engine, and section B7.2 keeps the game's rules independent of generated assets.

### B2. What was tested

A throwaway project bundled `artgen-core` from the `image_tools` source with esbuild, and called it as a library.

| Test | Result |
|---|---|
| Six real recipes from the example games, generated in Node with no files written | All six worked. The warden came out rigged with 3 levels of detail and 4 clips. Five props came out as static meshes. Every mesh and skin check passed |
| The same request twice, in Node | Byte-identical `.glb` output for the warden and for two barrel variants |
| The same request in Node 22 and in Chromium | The two barrel variants were byte-identical. The warden was not. The likely cause is trigonometry in the rig, which may differ in the last digit between engine versions. It was not investigated further |
| The library's bytes against the warden file committed in the example game | Different. This shows nothing either way: the test re-implemented the command line's steps, and the file is from an earlier release. Accept step 3 in section B4.7 is the real test |
| Variant numbers 0, 1 and 2 of recipes that declare parameters | Different meshes for the barrel and the rubble. The chest and pillar gave two distinct results across the three numbers |
| The library in a browser worker, in headless Chromium | The warden generated in 550 ms, was written as `.glb` bytes in 81 ms, and was parsed by three.js in 43 ms. Four barrel variants took 37 to 62 ms each to generate |
| The page while the worker ran | The longest gap between frames was 31 ms |
| Loading the result with artgen's existing runtime | `riggedModel` from `artgen-runtime` 1.5.0 played the generated warden unchanged. It was given a loader that parses bytes in place of one that fetches a file |
| Size of the library | 272 KB minified, 103 KB compressed with gzip, for the model path |

Time to generate in Node, for scale: the warden took about 0.98 s (0.09 s to draw the bind cell, 0.89 s to mesh, skin
and sample). Props took 41 to 134 ms each.

### B3. What artgen has today, and what has to move

#### B3.1. The pieces that exist

| Piece | Where | State |
|---|---|---|
| Draw a recipe over its states, facings and frames | `renderAsset` in [`artgen-core/src/render.ts` line 308](https://github.com/rstevenson1237/image_tools/blob/c659e8f/packages/artgen-core/src/render.ts#L308) | Browser-safe |
| The recipe contract: `meta`, `params`, `render`, `anchors` | `AssetModule` in [`render.ts` line 78](https://github.com/rstevenson1237/image_tools/blob/c659e8f/packages/artgen-core/src/render.ts#L78) | Browser-safe |
| Turn a variant number into parameter values | `resolveParams` in [`artgen-scene/src/t2/params.ts` line 34](https://github.com/rstevenson1237/image_tools/blob/c659e8f/packages/artgen-scene/src/t2/params.ts#L34) | Browser-safe |
| Mesh, skin, sample clips, write `.glb` | `buildMesh`, `buildRigged`, `meshGlb`, `riggedGlb` in `artgen-scene/src/mesh/` | Browser-safe, released |
| Pack sprite frames into atlases | `buildPack` in [`artgen-core/src/w2/pack.ts` line 201](https://github.com/rstevenson1237/image_tools/blob/c659e8f/packages/artgen-core/src/w2/pack.ts#L201) | Browser-safe, not released |
| Apply a finish pass to sprites | `applyFinish` in [`artgen-core/src/finish.ts` line 360](https://github.com/rstevenson1237/image_tools/blob/c659e8f/packages/artgen-core/src/finish.ts#L360) | Browser-safe, not released |

#### B3.2. Four things in the way

1. **`artgen-core` is not released as a library.** Recipes need it, because it builds the `ctx.lib` they draw with.
2. **The steps from recipe to model live in the command line**, in
   [`artgen-cli/src/mesh.ts`](https://github.com/rstevenson1237/image_tools/blob/c659e8f/packages/artgen-cli/src/mesh.ts),
   mixed with file writing. They are: finding the 3D scene of the bind cell (`scene3dOf`, line 28, and the bind brief
   at line 66), the scale in metres (`metresPerUnit`, line 42), the clip lengths, including the rule that a
   one-frame state lasts 2 seconds (line 72), and the mesh settings from the brief (`settingsOf`, line 90).
3. **The 3D scene is only reachable by drawing a sprite.** A recipe's `render` returns a picture and builds its
   `Scene3D` on the way. The model path draws the bind cell's picture and throws it away. That cost 93 ms of the
   warden's time in Node.
4. **`artgen-core` imports `yaml`** for reading briefs
   ([`w2/briefs.ts` line 5](https://github.com/rstevenson1237/image_tools/blob/c659e8f/packages/artgen-core/src/w2/briefs.ts#L5)).
   A bundle that reaches it drags in a Node-style package. The generation path does not need it.

A1 removes the first, second and fourth. The third is left as it is and listed in section B8.

### B4. A1: the generation library

#### B4.1. The package

- **Name:** `artgen-generate`, in `packages/artgen-generate`.
- **Form:** one ES module with no dependencies and no imports, built by bundling. It is attached to each release as
  `artgen-generate-<version>.tgz`, like the other library packages.
- **Limits:** no Node built-ins, no page objects (`window`, `document`), no `yaml`, no file or network access. It may
  use `performance.now` only for the timings it reports.
- **Size budget:** 350 KB minified for the model path and 500 KB with sprites. A test fails the build above that.
- **Version constants:** `VERSION` is the artgen release. `GENERATION` is a whole number that goes up only when the
  bytes produced for an unchanged request can change.

#### B4.2. The calls

```ts
/** One recipe as the bundle lists it (section B5.2), with its module loaded by the caller. */
export interface LoadedRecipe { entry: RecipeEntry; module: AssetModule; finish?: FinishModule }

/** What to generate. Every field is optional. */
export interface GenerateRequest {
  /** 0 is the recipe's defaults. A number above 0 samples every declared parameter from that number. */
  variant?: number;
  /** Fixed values for named parameters. These win over the variant's sampled values. */
  params?: Record<string, unknown>;
  /** Seed for noise the recipe draws from `ctx.rng`, and for texture grain. Default 1. */
  seed?: number;
}

/** Mesh settings. Each defaults to the brief's `mesh` block, then to artgen's default for the asset kind. */
export interface ModelOptions { budget?: number; mode?: MeshMode; texels?: number; look?: MeshLook; lods?: number; keys?: number }

export interface ModelResult {
  /** The bytes `artgen mesh` or `artgen rig` would write for the same request. */
  glb: Uint8Array;
  rigged: boolean;
  /** The same data the file carries in `extras.artgen`, so the caller need not parse the file to read it. */
  info: { metresPerUnit: number; height: number; bounds: [number, number, number, number, number, number];
          lods: { triangles: number; budget: number; distance: number }[];
          clips: Record<string, { duration: number; loop: boolean }> };
  checks: Check[];
  key: string;
  ms: { scene: number; build: number; encode: number };
}

export interface SpritesResult {
  /** A pack holding this one asset, as `createPack` in `artgen-runtime` takes it. */
  manifest: PackManifest;
  atlases: AtlasImage[];
  normals?: AtlasImage[];
  key: string;
}

export function generateModel(recipe: LoadedRecipe, direction: Direction, request?: GenerateRequest, options?: ModelOptions): ModelResult;
export function generateSprites(recipe: LoadedRecipe, direction: Direction, request?: GenerateRequest, options?: { normals?: boolean }): SpritesResult;

/** The cache key for a request. Needs only the bundle's data, not the loaded module. */
export function requestKey(entry: RecipeEntry, directionHash: string, what: 'model' | 'sprites', request?: GenerateRequest, options?: object): string;
```

Rules for the calls:

- **They are plain functions that return when done.** A model takes from 40 ms to about a second. The caller runs them
  in a worker. The library contains no worker code.
- **The caller loads the recipe module** with `import()`, because loading differs between Node, a worker and a
  bundler. The library never loads anything.
- **`generateModel` uses the latest base version of the recipe.** A finish pass changes sprite pixels and has no
  effect on a model. This matches `artgen mesh` and `artgen rig` today.
- **`generateSprites` applies the finish pass** when the bundle lists one, so the sprites match what was approved.
- **A rigged recipe gives a rigged model.** A recipe is rigged when its bind-cell scene carries a pose, as
  `artgen rig` decides today.

#### B4.3. Why the output is `.glb` bytes

The alternative was raw vertex arrays. The file bytes were chosen for four reasons:

- The game loads a generated model with exactly the code that loads a build-time file, including `riggedModel`.
- The bytes can go straight into a browser cache.
- One set of expected hashes covers the command line and the library, because they produce the same bytes.
- There is no second format to version.

The cost was measured: writing and parsing added 124 ms to the warden's 550 ms, and 13 to 33 ms to a barrel. If that
proves too much, a raw-array result can be added later without changing this one.

#### B4.4. The key

`requestKey` returns 16 hexadecimal digits: the FNV-1a 64-bit hash of these parts, joined by a zero byte.

1. `GENERATION`
2. `'model'` or `'sprites'`
3. the entry's `sourceHash`
4. the direction's hash
5. the variant number
6. the `params` overrides as JSON with keys sorted
7. the seed
8. the options as JSON with keys sorted, after defaults are filled in

Two requests with the same key produce the same bytes. A new artgen release that leaves `GENERATION` alone keeps
every cached result valid.

#### B4.5. What the library promises

- **Repeatable.** The same key gives byte-identical output on the same JavaScript engine.
- **Same as the command line.** For the same recipe and settings, `generateModel` returns the bytes `artgen rig` or
  `artgen mesh` writes. A1 achieves this by making the command line call the library.
- **Not promised:** identical bytes across JavaScript engines, or across versions of one engine. The test in section
  2 found a rigged model that differed between Node 22 and Chromium, while props matched. So expected hashes are
  checked in Node only, a cache belongs to one browser, and nothing may compare generated bytes between machines.

#### B4.6. What moves

| From `artgen-cli/src/mesh.ts` | To |
|---|---|
| Finding the bind cell's scene (`scene3dOf`, and the bind brief in `rigExport`) | `artgen-core`, as `modelScene(module, direction, brief, request)` |
| `metresPerUnit` | `artgen-scene`, beside `pxPerMetre` |
| Clip lengths from the brief's states, with the 2-second rule | `artgen-core`, as `clipSpecs(brief, direction)` |
| `settingsOf` | `artgen-core`, as `meshSettings(brief, options)` |

After the move, `rigExport` and `meshExport` call `generateModel` and write its bytes. Their outputs must not change:
the existing bench hashes guard this.

The `artgen-generate` bundle's entry imports only what the two calls need. It must not reach `w2/briefs.ts`.

#### B4.7. Accept for A1

1. `npm run check`, `npm test`, `check:packages`, `test:packages`, the boundary lint, the bench hashes and the
   consumer fixtures stay green. No existing output changes.
2. A bundle test: the built file has no `node:` import, no `yaml`, no `require`, and is under the size budget.
3. For every 3D-mode bench asset, `generateModel` returns exactly the bytes `artgen mesh` or `artgen rig` writes.
4. `requestKey` is stable: a stored table of requests and keys does not change.
5. A headless Chromium test runs the library in a worker, generates the bench rigged hero and one prop, and loads
   both through `artgen-runtime`. It generates each twice and requires identical bytes within the browser. It also
   records whether the bytes match Node's, without requiring it.
6. `generateSprites` on one bench sprite asset gives a pack that `createPack` loads, with the same frames as
   `artgen export` gives for that asset alone. Its time is recorded in this note.

### B5. A2: exporting recipes and models

#### B5.1. The command

`artgen export --recipes` writes a bundle the library can read. It is added to the existing `export` operation.

```text
public/assets/recipes/
  recipes.json                       the bundle (B5.2)
  modules/<id>.<hash8>.js            each recipe's module, copied unchanged
  modules/<id>.finish.<hash8>.js     its finish module, when it has one
src/art/recipes.ts                   typed ids, and each recipe's parameter names
```

- Paths come from `art/artgen.config.json`, under a new `export.recipeDir` and `export.recipesTs`.
- Only approved assets are written. `--include-drafts` adds the rest, with their status in the bundle, as the pack
  export does today.
- **A recipe module must have no `import` statement.** Recipes get everything through `ctx.lib`, and the two checked
  for this note have none. The export refuses a module that imports, and says which line.
- File names carry the first 8 digits of the source hash, so a changed recipe has a new address and old caches
  cannot serve it.

#### B5.2. The bundle

```ts
export interface RecipeBundle {
  format: 1;
  generator: string;                 // the artgen release that wrote it
  generation: number;                // GENERATION of that release
  direction: Direction;              // the locked art direction, in full
  directionHash: string;
  recipes: Record<string, RecipeEntry>;
}

export interface RecipeEntry {
  id: string;
  kind: string;
  brief: Brief;                      // as JSON
  module: string;                    // path relative to recipes.json
  finish?: string;
  version: string;                   // for example 'base.v3'
  sourceHash: string;                // over the module and the finish
  status: 'approved' | 'final' | 'draft';
  can: ('model' | 'rigged' | 'sprites')[];
  params: Record<string, ParamSpec>; // the declared parameters and their ranges
  vary?: VariantApproval;            // section B6.3. Absent until A3
  /** For variant 0, so a game can know sizes and clip lengths without generating. Present when `can` has a model. */
  model?: { height: number; bounds: [number, number, number, number, number, number];
            clips: Record<string, { duration: number; loop: boolean }>; lods: number[] };
}
```

#### B5.3. Models in the build-time export

`artgen export --models` does at build time what the plan's `art:sync` script works around today:

- For every asset whose latest base builds a 3D scene, write `<id>.rigged.glb` or `<id>.mesh.glb` to
  `export.modelDir`, by calling `generateModel` with variant 0.
- Add a `Models` object to the generated `src/art/assets.ts`, with each model's id, address, whether it is rigged,
  its clips with lengths, its height, its bounds and its levels of detail.

#### B5.4. Accept for A2

1. The three example games export recipes. Each bundle validates against a published JSON schema
   (`artgen schema recipes`).
2. For each exported recipe, loading it from the bundle and calling `generateModel` gives the same bytes as
   `artgen rig` or `artgen mesh` in that game.
3. A recipe with an `import` statement is refused, with its line.
4. `--models` writes a model per 3D asset in the billboard-crawler example. The example's `main.ts` then loads the
   warden through `Models.warden` in place of a hand-written path.
5. Running the export twice writes identical files.
6. The operation appears in the operation registry, `OPERATIONS.md` and the Python client, as other operations do.

### B6. A3: reviewed variants

#### B6.1. The problem

artgen's promise is that a person approves each asset. A variant generated while a game loads has never been seen by
anyone. A3 keeps the promise by approving a *counted set* of variants, each of which has passed the automated checks.

This works because of how artgen already samples. Variant number *n* fixes every declared parameter, from a hash of
the parameter's name and *n* (`resolveParams`, cited in B3.1). So "variants 1 to 64" is a finite list of exact
assets. It can be generated, checked and looked at.

#### B6.2. What a brief declares

```yaml
- id: barrel
  kind: prop
  vary:
    variants: 64            # variant numbers 1..64 may be used by a game
    open:                   # parameters a game may set itself, and the values allowed
      height: { min: 0.8, max: 1.2 }
      lid: [ true, false ]
```

- `variants` is how many variant numbers a game may use.
- `open` lists parameters a game may pass in `params`. Use it for a value the game's rules decide, such as a
  character's height, so that the model matches the game's own data. A parameter not listed in `open` may not be
  overridden by a game.
- A brief with no `vary` allows variant 0 only. That is every brief today.

#### B6.3. The sweep and the approval

`artgen sweep <asset> [--sample 16] [--sheet out.png]`:

1. Generates every variant from 1 to `variants`. For each `open` parameter it also generates the lowest, the highest
   and one middle value, on a sample of variants.
2. Runs the mesh and skin checks on each, and the sprite checks where the asset has sprites.
3. Reports each failure with its variant number and parameter values.
4. Draws a contact sheet of `--sample` variants, always including the ones nearest the extremes of each parameter.
5. Exits with status 1 if any variant fails a check.

`artgen approve <asset>` then records the approval of the set. It refuses unless the latest sweep passed for the
current source hash and direction version. The approval goes in the ledger and is exported in the bundle:

```ts
export interface VariantApproval {
  variants: number;
  open: Record<string, { min: number; max: number } | unknown[]>;
  sourceHash: string;        // the approval lapses when the recipe changes
  direction: number;         // and when the direction version changes
  swept: number;             // how many variants the sweep generated
}
```

#### B6.4. What the library enforces

`generateModel` and `generateSprites` check the request against the entry:

| Request | Without `vary` | With `vary` |
|---|---|---|
| Variant 0, no overrides | Allowed | Allowed |
| Variant 1 to `variants` | Refused | Allowed |
| A variant above `variants` | Refused | Refused |
| An override of an `open` parameter, inside its allowed values | Refused | Allowed |
| Any other override | Refused | Refused |

A refusal throws an error that names the asset, the request and the limit. Passing `{ unreviewed: true }` in the
options turns a refusal into a console warning. That switch is for development. A game's release build must not set it.

#### B6.5. Accept for A3

1. A brief's `vary` block validates, and `brief add --vary 64` writes one.
2. `artgen sweep` on a bench prop with two parameters generates every variant, and its sheet shows the extremes.
3. A recipe built to fail a check at one variant makes the sweep exit 1 and name that variant.
4. `artgen approve` refuses after the recipe changes, until the sweep is run again.
5. Each row of the table in B6.4 has a test.
6. The Asset Review tool shows the sweep sheet beside the asset. This may be a follow-up if the web work is large.

### B7. The engine side, in phase E7

#### B7.1. How a content file asks for a generated asset

```kdl
prefab "barrel" {
    art-model "barrel" bake="load" vary=#true
}

prefab "warden" {
    art-model "warden" bake="load" vary=#true {
        param "height" 1.8
    }
    character-body radius=0.3 height=1.8
}
```

| Property | Meaning |
|---|---|
| `bake="build"` (the default) | Use the file written by `artgen export --models`. Variant 0 only |
| `bake="load"` | Generate while the level loads |
| `vary=#true` | Pick a variant number from the entity's seed: `1 + (seed mod variants)`. Without it the variant is 0 |
| `param "<name>" <value>` | An override for an `open` parameter |

The entity's seed is `Origin.seed` from the data contract. It is fixed when the entity is created and saved with it,
so an entity keeps its look across save and load.

#### B7.2. The simulation never depends on a generated asset

This rule protects repeatability. A generated mesh can differ between machines (section B2 found one that did), and it
arrives late.

- Collider sizes, heights and speeds come from content files, never from a generated model's bounds.
- Clip lengths come from the bundle's `model.clips`, which describe variant 0 and are the same for every variant of a
  recipe, because clips come from the brief's states.
- When a parameter matters to the rules, such as height, the content file states it once and passes it to the recipe
  as an `open` parameter, as the warden above does.
- Until a model arrives, the entity shows a greybox shape of the content's size. Play does not wait for art after the
  level's loading screen ends.

#### B7.3. The worker pool and the cache

1. When a level loads, the engine collects every `bake="load"` request and works out each key with `requestKey`.
2. It looks each key up in the cache. Hits are loaded at once.
3. Misses are sent to a pool of module workers. The pool has one worker fewer than the processor's cores, at least 1
   and at most 4. Each worker imports `artgen-generate`, imports the recipe module, calls the library, and transfers
   the bytes back.
4. Results are parsed on the main thread with three.js's loader, spread across frames, and written to the cache.
5. The loading screen shows progress by request count.

| Part | Choice |
|---|---|
| Message to a worker | `{ key, recipe id, what, request, options }` |
| Message from a worker | `{ key, bytes, info, checks, ms }`, or `{ key, error }` |
| Cache | The browser's Cache Storage, one entry per key, under a cache named for the bundle's `generation` |
| Cache limit | 200 MB, oldest entries removed first. The number is a starting point for E7 to tune |
| A failed request | A greybox shape, a console error naming the recipe and request, and no retry in that session |
| Identical requests | Generated once and shared by every entity that asked |

#### B7.4. Accept for the artgen part of E7

1. Twenty entities from one varied prefab load with at least ten distinct models.
2. Reloading the page generates nothing and reads every model from the cache.
3. Saving and restoring a game gives each entity the same variant as before.
4. A request the library refuses shows a greybox shape and one clear error.
5. No frame takes longer than 50 ms while generation runs.
6. Generation in the browser and the build-time file for variant 0 show the same model.

### B8. Order of work and open points

**Order.** A1, then A2, then A3. The engine's E7 can start before any of them, on its own generators and on dungeons
from `artgen-mapgen`. The artgen part of E7 needs A1 and A2. `vary=#true` needs A3, and until then the engine sets
`unreviewed` in development builds only.

**Open points**, none of which blocks the work:

| Point | Where it is decided |
|---|---|
| Sprite generation cost at load time is unknown | A1 accept step 6 measures it |
| The model path draws a sprite it throws away | Later: an optional `scene(ctx)` export on a recipe, so the library can skip the drawing. Recipes without it keep working |
| Why the rigged model differs between Node and Chromium, and whether it can be made identical | A1 accept step 5 records it. Making it identical is optional, and would mean replacing the engine's trigonometry in the rig code |
| How big a sweep can be before it needs sampling | A3 build: generate all up to 256, sample above |
| Recipes are code, so a mod that ships a recipe runs code | Out of scope. Version 1 loads only the game's own bundle |

## Part C. The A4–A6 design: more 3D kinds, game data and speed

*This part is `docs/design/A4-A6-artgen-3d-breadth.md` from the engine repo, version 1 of 2026-12-01, with its sections numbered C1 to C8.*

### C1. Summary

After A1 to A3, a game can generate an artgen model while it loads, cache it, and use reviewed variants. But artgen
makes only two kinds of 3D model well: static meshes, and rigged humanoids. The engine's later phases need more:
dungeon levels built from pieces (E12), tanks with turrets, animals and buildings (E14), and trees for outdoor scenes.
They also need numbers from each model, such as how fast its walk cycle moves and when its attack lands. And the first
load must be quick.

This note fixes six things:

1. **One new model form, the articulated model.** A model made of rigid parts on named pivots, such as a turret, a
   barrel, a wheel, a chest lid or a door leaf. The game turns the pivots. Parts are not skinned, so a strategy game
   can draw 200 tanks with one instanced draw per part. Vehicles, props with moving parts and dungeon doors all use it.
2. **Rigged creatures.** The quadruped (and `large`), flyer and serpent rigs already exist in 3D. A4 adds a rigged
   template for each and removes the "humanoid only" refusal.
3. **New kinds with templates:** `vehicle`, `building`, `plant` and `kit`, each with a 3D template, a triangle budget
   and an accept asset. A `kit` is one model that holds every modular piece of a dungeon style: floor, wall, post,
   doorway, door and stairs, all in one texture.
4. **Game data in `extras.artgen.game`.** A collision shape, a ground speed per walk clip, timed events per clip (the
   attack's hit, each footstep), sockets for held items and effects, and levels of detail for every model form.
5. **Game rules still never read generated bytes.** A5's numbers are computed for variant 0 when the bundle is
   exported, and reach the simulation through the content build. This keeps the rule in section B7.2.
6. **A6 makes generation faster in four measured steps.** A1 to A6 ship as one artgen release, so command-line model
   output changes once and the library's first `GENERATION` already includes A5 and A6:
   fewer triangles on flat faces, a faster field, a scene without the sprite draw, and results as plain arrays that a
   worker can transfer.

**What you do with it.** In `image_tools`, build A4 in the order of section C4.9, then A5, then A6, each to the accept
list in its section, and release them with A1 to A3 as one artgen release (section C6.6). In the engine repo, E12 uses kits (section C7.2), E14 uses articulated vehicles, creatures and buildings,
and E7 gains the array path (section C7.4).

**Qualifications.**

- Nothing in this note was run. It was read from the `image_tools` source and its design notes at `c659e8f`. The
  timings quoted in section C6 come from the A1–A3 test and from `image_tools`' own R7a and R7b notes.
- The quadruped, flyer and serpent rigs have never been meshed and skinned in 3D. Section C4.3 names the two faults the
  code suggests, but there may be others.
- Section C8.2 lists the four choices that were Robert's to make. He accepted the recommended option for each on
  2026-12-01.

### C2. What was checked

Each claim below was read from the `image_tools` source at `c659e8f`.

| Question | Finding |
|---|---|
| Which 3D templates exist? | One: `templates/fp/character-rigged`, a biped. Every other 3D model in the repo is a hand-written recipe, such as the bench `p6/house` and `p6/car` |
| Which brief kinds exist? | `character`, `creature`, `prop`, `tile`, `tileset`, `texture`, `effect`, `viewmodel`, `ui-icon`, `layer` (`BRIEF_KINDS` in `artgen-core/src/w2/briefs.ts` line 10). There is no `vehicle` or `building` kind, although the mesh budgets in `artgen-scene/src/mesh/build.ts` and the placeholder stage name them, and the bench `pipeline/tank` brief uses `kind: vehicle` |
| Which body rigs exist? | `biped`, `quadruped` (and `large`), `flyer`, `serpent`, `turret` (`RIG_PLANS` in `artgen-scene/src/anim/rigs.ts` line 18). `bodyRig3d` accepts all of them |
| Can a rigged brief use a non-humanoid body? | No. `briefs.ts` line 132 refuses it: "rigged figures are humanoid for now" |
| Can the turret rig aim? | No. Its bones lie in the body's side plane, so the turret cannot turn about the vertical axis. Its only clip kicks the barrel on `attack` |
| Where is a static `.glb` centred? | On its footprint centre, with the ground at y = 0 (`mesh/gltf.ts` line 5). A rigged `.glb` is centred on the rig's origin instead |
| Do static meshes have levels of detail? | No. Only `buildRigged` makes levels (`mesh/rigged.ts` line 64). Each level is contoured again from the field, with its own budget search |
| How is grain noise made? | A hash per voxel cell of the model's own coordinates (`cellNoise` in `mesh/bake.ts` line 39). It has no continuity to keep across a seam |
| How are triangles spent on flat faces? | The budget sets the grid. There is no decimation. A plain crate uses 1,404 of its 1,500 triangles (R7a note, section 12) |
| Where does a dungeon's floor grid come from? | `floorGrid` in `artgen-mapgen/src/dungeon/floor.ts` line 48 gives each cell an owner (a room, a corridor, or rock). Door kinds are `door`, `secret`, `locked`, `portcullis`, `arch` and `double`. Room exits include `stairs-up` and `stairs-down` |

### C3. What artgen has in 3D today

#### C3.1. The pieces A4 to A6 build on

| Piece | Where | What it does |
|---|---|---|
| `Scene3D` and `Spec3` | `artgen-scene/src/t2/scene3d.ts` | The 3D-mode source: boxes, slabs, ellipsoids, capsules, distance functions, imported cells, groups and booleans. A spec may name a `bone` |
| The distance field | `mesh/field.ts` | Turns a scene into solids, each a signed distance function, with paint by the voxel rules |
| Dual contouring under a budget | `mesh/contour.ts`, `mesh/build.ts` | A binary search on the grid size for the largest grid under the triangle budget |
| UVs and baking | `mesh/uv.ts`, `mesh/bake.ts` | Box-projected charts, shelf packing, and colour, normal and roughness-metal maps baked from the true surface |
| Body rigs in 3D | `anim/rig3d.ts` | `bodyRig3d(plan, { height })`, with poses in model units and the plan's clips |
| Skinning and the rigged model | `mesh/skin.ts`, `mesh/rigged.ts` | Owner bones by nearest solid, blended joints, levels of detail, sampled clips, one `.glb` |
| Mesh and skin checks | `mesh/checks.ts`, `riggedChecks` | Closed mesh, budget, scale, UVs, texel density, skin weights, bone lengths, stretch |
| The runtime player | `artgen-runtime`, `riggedModel` | Plays clips and picks the level of detail in three.js |

#### C3.2. What is missing, by what the engine needs it for

| The engine needs | For | What is missing in artgen |
|---|---|---|
| Parts that the game turns: turrets, barrels, wheels, lids, doors | Tanks in E14, chests and doors in E11 and E12 | A model form with rigid parts on pivots. Today a model is one mesh, or one skinned mesh |
| Animated animals and flyers | Strategy units and creatures in E14 | Rigged templates for the quadruped, flyer and serpent rigs, and lifting the refusal |
| Dungeon pieces that join up | Levels from maps in E12 | A piece set with fixed sizes, origins and seams, in one texture |
| Buildings with a footprint and build stages | Placement and production in E14 | A `building` kind with footprint, entrance and stages |
| Trees and bushes that sway | Outdoor scenes in E12 and E14 | A `plant` kind with a sway weight per vertex |
| Collision shapes, walk speed, hit timing, sockets | Physics in E5, movement and combat in the kits | Nothing. Only bounds and clip lengths are exported |
| Levels of detail on static meshes | Drawing many props in E16 | Only rigged models have levels |
| Quicker first loads | E7's 50 ms frame rule and short loading screens | Decimation, a faster field, and a path that avoids encoding and parsing `.glb` on first load |

### C4. A4: more 3D kinds

#### C4.1. What A4 adds

| Part | Adds | Section |
|---|---|---|
| A4a | Articulated models: rigid parts on pivots, exported as a node tree, with clips on the pivots | 4.2 |
| A4b | Rigged creatures: templates for quadruped and large, flyer and serpent | 4.3 |
| A4c | Kinds `vehicle`, `building`, `plant` and `kit`, and the `prop` template in 3D | 4.4 to 4.7 |
| A4d | Kits: modular dungeon pieces in one model | 4.7 |

Every new template follows the existing rules in `templates/README.md`: role ramps only, sizes relative to the brief,
one model function shared by `render` and `anchors`, and every state and facing drawn from the same 3D source. So each
new 3D asset also renders as sprites in every view, and passes through the same review loop as any asset.

#### C4.2. Articulated models

##### C4.2.1. Why not skinning

A tank's turret could be a bone with every turret vertex weighted 1 to it. That would reuse `buildRigged` unchanged.
It was rejected for three reasons:

- **Instancing.** three.js cannot draw skinned meshes with `InstancedMesh` or `BatchedMesh`. A strategy scene with 200
  tanks needs one draw per part type, not 200 skinned draws. Rigid parts as separate meshes can be instanced.
- **The game drives the pivots.** A turret aims at a target every frame. With nodes, the engine sets one rotation on
  one node. With bones, it fights the animation mixer for the same bone.
- **Cost.** Skinning work on the graphics card and the skin data in the file buy nothing when every weight is 1.

##### C4.2.2. The joint set

A recipe declares its pivots with a new library call. It is the articulated counterpart of `ctx.lib.rigs.body3d`.

```ts
/** ctx.lib.rigs.parts3d: rigid parts on pivots, in model units and artgen's model frame (x right, y forward, z up). */
export function parts3d(joints: JointDef[], o?: { clips?: Record<string, JointClip> }): Articulation;

export interface JointDef {
  name: string;                     // e.g. 'hull', 'turret', 'barrel', 'wheel-fl', 'lid'
  parent?: string;                  // undefined for the root part, which never moves
  pivot: V3;                        // the pivot point in model units, in the model frame
  /** How the game may move it. 'fixed' is a part that only exists to group geometry. */
  kind: 'fixed' | 'yaw' | 'pitch' | 'roll' | 'spin' | 'hinge' | 'slide';
  /** The axis in the model frame, as a unit vector. Defaults: yaw z, pitch x, roll y, spin x, hinge z, slide z. */
  axis?: V3;
  /** Degrees (or model units for 'slide'). Absent means unlimited, which only 'yaw' and 'spin' may be. */
  limits?: [number, number];
  /** spin only: the wheel's radius in model units, so the engine can turn it from ground speed. */
  radius?: number;
}

/** A clip moves joints over t in [0, 1): degrees, or model units for 'slide'. */
export type JointClip = (t: number) => Record<string, number>;

export interface Articulation {
  joints: JointDef[];               // parents first
  /** The joint values for a state at t, from the clips (states without a clip hold every joint at 0). */
  pose(state: string, t: number, o?: { values?: Record<string, number> }): PartsPose;
}

export interface PartsPose {
  /** Each joint's value, and a function that moves a point of that part into the posed model. */
  values: Record<string, number>;
  place(joint: string, p: V3): V3;
  bind: boolean;                    // every joint at 0
}
```

How a recipe uses it:

- It builds its scene in the **bind pose** (every joint at 0) with `ctx.lib.t2.scene3d({ k, parts: pose })`, the
  counterpart of `{ pose }` for rigs. Each spec names its part with the existing `bone` field. A spec without a `bone`
  belongs to the root part.
- For sprites, the recipe draws other states by moving each part's points with `pose.place(joint, p)`. A rotated part
  is built from the same specs, transformed. Because `Spec3` only allows quarter turns, `place` is applied to the specs'
  defining points (box corners become an `sdf` box, capsule ends move, ellipsoid centres move). A4 adds
  `ctx.lib.t2.rigidSpec(spec, matrix)`, which returns an equivalent `sdf` spec for any rigid transform, so recipes do
  not write this by hand.
- Joint values in clips follow the brief's states. A tank's `attack` clip kicks the barrel back along `slide`. A
  chest's `open` clip turns the lid's `hinge` from 0 to −100. The engine plays a clip, or sets the value itself.

##### C4.2.3. Meshing

`buildArticulated(scene, o)` in `artgen-scene/src/mesh/articulated.ts`:

1. Group the field's solids by part (their `bone`). Paint stays inside a part: a slab recolours only solids of its own
   part, so a decal on the hull never paints the turret that sits over it.
2. Mesh each part's field on its own, with dual contouring, under the part's share of the budget. A part's share is its
   share of the scene's surface area, estimated from the voxel count of each part's surface, with at least 60 triangles.
3. Lay out **one** UV atlas over every part and bake it once. The model therefore has one material and one texture
   set, so every part of every tank of one type draws from the same textures.
4. Make the levels of detail as `buildRigged` does: each level a quarter of the previous budget and half the texel
   density, at most four levels, never below 60 triangles a part.
5. Sample each clip at `keys` points (default 16), as joint values.

Parts must not rely on each other to close. Each part is a closed mesh, and the `mesh-closed` check runs per part.

##### C4.2.4. The `.glb`

- **Frame.** glTF's, as for all artgen models: metres, y up, the model facing +z. The origin is the root part's
  footprint centre on the ground, as `meshGlb` has it today.
- **Nodes.** A root node named after the asset. Under it, one node per joint, in the joint tree, with its translation
  set so that the node's origin is the joint's pivot. Under each joint node, one mesh node per level of detail,
  named `<joint>_LOD<n>`, with its vertices relative to the pivot. A socket (section C5.5) is an empty node under its part.
- **One material** shared by every mesh, with the three baked textures, as R7a has them.
- **Animations.** One per state that has a clip, named by the state. Each animates the joint nodes' rotation (for
  `yaw`, `pitch`, `roll`, `spin`, `hinge`) or translation (for `slide`), `LINEAR`.
- **`extras.artgen.parts`:** for each joint, `{ name, parent, kind, axis, limits, radius, pivot }`, with `axis` and
  `pivot` in glTF's frame, `pivot` in metres and `radius` in metres.
- **`extras.artgen.lods`:** as for rigged models: per level, its name suffix, triangles, budget and switch distance.

Rotating parts and the `baked` look do not mix: light baked into a turret's colour turns with the turret. An
articulated model with a moving part and `look: 'baked'` gets a `parts-baked-light` flag.

##### C4.2.5. Checks

The mesh checks of R7a, per part, then:

| Id | When it is not `pass` |
|---|---|
| `parts-tree` | fail: a joint names a missing parent, the tree has a cycle, or there is more than one root |
| `parts-bound` | fail: a spec names a part that is not a joint. flag: a joint with no geometry, unless it is `fixed` or has sockets only |
| `parts-pivot` | flag: a moving part's pivot lies more than one voxel outside the part's own bounds and its parent's bounds |
| `parts-sweep` | flag: a part moved through 9 values across its limits (or a full turn) intersects a part that is not its parent or child by more than half a voxel. This catches a turret whose barrel cuts the hull when it aims down |
| `parts-budget` | fail: a level over its budget, summed over parts |
| `parts-baked-light` | flag: section C4.2.4 |

##### C4.2.6. In the library and the runtime

- `generateModel` (A1) returns an articulated model when the bind scene carries `parts`. `ModelResult` gains
  `form: 'static' | 'rigged' | 'articulated'`. `rigged` stays, equal to `form === 'rigged'`.
- `RecipeEntry.can` (A2) gains `'articulated'`.
- `artgen mesh` exports an articulated model as `<id>.parts.glb`. `artgen export --models` lists it in `Models` with
  `form: 'articulated'` and its parts.
- `artgen-runtime` gains `articulatedModel(loader, url)`. It returns `{ object, parts, set(joint, value), play(state),
  update(dtMs, camera?), lods, dispose }`. `set` clamps to the limits. `parts[name]` is the three.js node, so an engine
  can also drive it directly or collect it for instancing.

#### C4.3. Rigged creatures

The quadruped, flyer and serpent rigs already have poses, clips and anchors in 2D and 3D. A4 makes them usable as
rigged models.

**Templates.** `templates/fp/creature-rigged-quadruped`, `-flyer` and `-serpent`, each built along
`ctx.lib.rigs.body3d(plan, { height, proportions })` as `character-rigged` is. A brief with `rigged: true` and a
`body` of `quadruped`, `large`, `flyer` or `serpent` starts from the matching template. `large` uses the quadruped
template with the `large` proportion set. The refusal at `briefs.ts` line 132 is removed. `brief add --rigged --body
<body>` writes such a brief.

**What each template draws.**

| Body | Parts on bones | Bind pose | Notes |
|---|---|---|---|
| Quadruped, large | Barrel body as an ellipsoid along `spine`, neck and head capsules, four two-segment legs, tail, ears on `head` | idle at t = 0 | Height is the top of the back |
| Flyer | Body along `body`, head, tail, each wing as two thin slabs along `wing` and `wing_tip` | idle at t = 0, hovering | The origin is the shadow's centre on the ground. The body floats at the plan's `hover` height |
| Serpent | One capsule per `seg` bone, tapering to the tail, head on `seg0` | idle at t = 0 | Height is how high the head rears |

**Two faults to fix, found by reading the code.**

1. **Thin wings vanish.** Dual contouring loses a solid thinner than about one grid cell. At a 4,000-triangle budget a
   wing membrane may not survive in LOD1 or LOD2. A4 adds a check, `part-lost` (fail on LOD0, flag on later levels):
   a named part whose solids produce no triangles in a level. The flyer template gives wings a minimum thickness of
   1.5 grid cells at LOD0's grid, read from a new `ctx.lib.meshCell(budget)` estimate, and a later level may drop the
   membrane and keep the wing bones' capsules.
2. **Serpent lengths change.** RIGS3D section 7 notes that the serpent's rearing lifts change bone lengths in 3D, so
   `clip-lengths` flags it. Linear blend skinning stretches the mesh along a bone that changes length. A4 fixes the lift
   in `rigs.ts` so it rotates each segment up instead of moving its end, keeping lengths. The 2D serpent sprite must
   not change: the 2D path keeps the old lift unless `continuous` is set, as R7b did for root moves.

**Clips.** Every plan already has `idle`, `walk`, `attack` and `hurt`, so the engine's state names (Decision 8 in the
plan) need no mapping. A flyer's `walk` is its flight.

#### C4.4. Vehicles

A new brief kind, `vehicle`, with a 3D template, `templates/fp/vehicle`. A vehicle is an articulated model.

- **The template** builds a tracked tank: hull, turret (`yaw`, unlimited), barrel (`pitch`, −5° to 20°), and road
  wheels (`spin`, with `radius`). Brief parameters choose the layout:

  ```yaml
  - id: tank
    kind: vehicle
    parts: true                  # true: an articulated model; false: one static mesh
    vehicle:
      drive: tracks              # tracks | wheels | hover | none
      wheels: 6                  # per side, for tracks and wheels
      turret: true
      barrels: 1                 # 0 to 2
    height: 2.4                  # metres, as other briefs
  ```

- **Sprites.** The sprite views draw the turret aimed forward. A vehicle brief has `directions: 8` or 16 by default,
  as `render.ts` already allows for vehicles.
- **The 2D turret rig stays** for 2D vehicles. The 3D vehicle does not use it, because its turret cannot yaw
  (section C2).
- **Tracks are not animated.** A track's texture would have to scroll, but its texels sit in a shared atlas where they
  cannot scroll. The road wheels turn, and the tracks are static. Section C8.3 lists this.
- **Budget:** 3,000 triangles, as `MESH_BUDGETS` already has for `vehicle`.

#### C4.5. Buildings

A new kind, `building`, with `templates/fp/building`. A building is a static mesh, or an articulated one if it has a
door or a gate that opens.

- **Footprint in cells.** The brief gives `building.footprint: [w, d]` in grid cells and `building.cell` in metres
  (default 2). The template fills the footprint exactly, so the engine's placement grid and the model agree.
- **Template parameters:** `storeys` (1 to 3), `roof` (`gable`, `hip`, `flat`, `dome`), and `door` (which side).
- **Build stages as an open parameter.** A strategy game shows a building under construction. The template declares a
  parameter `stage` with the values `site`, `frame`, `done` and `ruin`. With A3, the brief's `vary.open.stage` allows
  all four, so the sweep checks each stage, and the game asks for each as a separate request with
  `params: { stage: 'frame' }`. Each stage is a separate cache entry, and stages share nothing at run time.
- **Sockets** (section C5.5): `entrance` (where units come out), `rally` (a default rally point in front of it), and
  `roof` (the top centre, for a health bar or a flag).
- **Budget:** 3,000 triangles, as `MESH_BUDGETS` already has for `building`.

The bench `p6/house` shows that buildings already work as hand-written recipes. The new kind adds the footprint, the
stages and the sockets that a game reads.

#### C4.6. Plants

A new kind, `plant`, with `templates/fp/plant`. A plant is a static mesh with a sway weight per vertex.

- **Template families**, chosen by `plant.form`: `tree` (a trunk of tapering capsules, branches, and leaf clusters as
  noisy ellipsoids), `bush` (leaf clusters only), `grass` (a clump of thin blades as slabs), and `rock` (a noisy
  ellipsoid, no sway).
- **Variation through parameters.** Trunk height, lean, branch count and crown size are declared parameters, so A3's
  variants give a forest of different trees from one approved recipe.
- **The sway weight.** Each vertex gets a weight from 0 (rooted) to 1 (moves most), from its height above the ground as
  a share of the plant's height, times a per-part stiffness (trunk 0.2, branches 0.6, leaves 1). The recipe sets
  stiffness with a new spec field, `sway`, which is inherited like `grain`. The `.glb` stores it as a custom vertex
  attribute named `_SWAY` (a float). three.js's `GLTFLoader` reads an unknown attribute under its lower-case name, so
  the engine's shader sees `_sway`. The engine adds the wind in a vertex shader. artgen does not animate plants.
- **Budget:** a new entry, 1,500 triangles for `plant`. A `grass` clump should brief its own budget near 200.
- **Leaves and alpha.** Leaves are solid geometry, not alpha-tested cards. This keeps one opaque material and the
  pixel-art look. It costs triangles, which is why section C5.6 gives plants levels of detail.

#### C4.7. Kits: modular dungeon pieces

##### C4.7.1. The idea

E12 turns an `artgen-mapgen` dungeon into a level. `floorGrid` gives each grid cell an owner: a room, a corridor or
rock. A level made from pieces needs a floor for each floor cell, a wall on each edge between floor and rock, a post
where walls meet, and a doorway and a door where a corridor enters a room.

This set of pieces is the **kit**. Building walls on edges with a post at each corner means a kit needs no separate
corner pieces: an inner corner, an outer corner, a T and a cross are all two to four walls and one post. This keeps a
kit to about eight pieces.

##### C4.7.2. One model per kit

A kit is one brief and one recipe. Its model holds every piece as a separate root-level node, all sharing one material
and one texture set.

- One generation, one cache entry and one texture upload for the whole dungeon style.
- One material, so the engine can draw each piece type with one `InstancedMesh`.
- One review: the kit is approved as a whole, from a sheet that shows every piece and a sample room built from them.

The alternative, a kit as many briefs, was rejected because pieces made separately get separate atlases, separate
texel grids and separate approvals, and their seams would not be checked together.

##### C4.7.3. The brief

```yaml
- id: crypt-kit
  kind: kit
  kit:
    cell: 2              # metres per grid cell
    height: 3            # wall height, metres
    wall: 0.4            # wall thickness, metres
    floor: 0.2           # floor slab thickness, metres
    pieces: [floor, wall, post, doorway, door, doorway-double, door-double, arch, stairs-down, ceiling]
    variants: { floor: 3, wall: 3 }   # extra versions of a piece, for variety
  mesh: { look: pbr }    # a kit must be pbr: section C4.7.6
```

The names in `pieces` come from a fixed list. Doorway names follow the `artgen-mapgen` door kinds, so the level builder
maps a map's door to a piece by name.

| Piece | Placed at | Origin and orientation in the `.glb` |
|---|---|---|
| `floor` | each floor cell | The cell's centre, top of the floor at y = 0. Spans x and z from −cell/2 to cell/2 |
| `ceiling` | each floor cell, optional | The cell's centre at y = `height`, facing down |
| `wall` | each edge between a floor cell and rock | The edge's midpoint at y = 0. Spans x from −cell/2 to cell/2. Its thickness is centred on z = 0. Its room side faces +z |
| `post` | each grid corner where at least one wall ends | The corner at y = 0. A square of side `wall`, as tall as the wall |
| `doorway`, `doorway-double` | an edge with a door | As `wall`, with an opening |
| `door`, `door-double` | in a doorway | An articulated part with a `hinge` joint at the opening's edge. Section C4.2 |
| `arch` | an edge with the `arch` kind, or an open connection | As `wall`, with an opening and no door |
| `portcullis` | an edge with the `portcullis` kind | As `doorway`, with a `slide` part that rises |
| `stairs-down`, `stairs-up` | a cell with a room exit of that kind | As `floor`, descending or rising toward −z by one storey |

Variant pieces are named `wall.2`, `wall.3` and so on. The level builder picks one by a hash of the cell's position
and the level seed, so the choice is repeatable.

`secret` doors use the `wall` piece, and `locked` doors use the `door` piece. The game decides what they do.

##### C4.7.4. The template

`templates/fp/kit` builds every listed piece from the brief's dimensions, each as a group of specs with its part named
after the piece. It draws a stone dungeon: flagstone floors, block walls with mortar slabs, a capital and base on each
post, and a wooden door with iron bands. A recipe changes the costume, not the dimensions, which come from the brief.

The sprite render of a kit draws a sample room: a 3 × 3 floor with walls, posts, a doorway with its door, and stairs.
That one picture is what the reviewer scores, so the approval covers how the pieces look together.

##### C4.7.5. Seams

Pieces placed side by side must meet without a visible line. Three rules make that true by construction, and one check
proves it.

1. **Same profile at every joining face.** A wall's end face is the same cross-section on every wall, doorway and arch:
   a rectangle `wall` thick and `height` tall, which the post covers. A floor's edge face is the same on every floor and
   stairs piece. The template builds each piece's ends from a shared `profile` function, so a recipe that changes the
   profile changes it everywhere.
2. **The cell is a whole number of voxels.** Grain noise is a hash per voxel cell (section C2). If `cell` in model units
   times `k` is a whole number, the voxel grid of every piece lines up across seams, and grain cells are the same size
   on both sides. `artgen` refuses a kit brief where it is not, and says which `k` or `cell` would work.
3. **The same texel density on every piece.** All pieces share one atlas and one `texels` setting. The atlas may halve
   the density when it overflows 2,048 texels (MESHES section 5). In a kit, that is a fail, not a silent change, so the
   recipe must lower `texels` itself.

The check, `kit-seams`: place two of each joining piece side by side (wall with wall, wall with doorway, floor with
floor, floor with stairs) in model space, and compare the two faces that meet. It fails when the outlines differ by
more than half a voxel. It flags when the colour of the texels along the seam differs in ramp step on more than 10 % of
the seam, because a bright grain row on one side of a seam reads as a line.

##### C4.7.6. Lighting

A kit must use the `pbr` look. A `baked` look bakes the direction's light into the colour, so a wall turned to face
another way would keep light from the wrong side. `artgen` refuses `look: baked` on a kit brief.

##### C4.7.7. The `.glb` and the bundle

- One root node per piece, named after the piece (`wall`, `wall.2`, `door`), with its own levels of detail as
  `<piece>_LOD<n>`, all sharing one material.
- `extras.artgen.kit`: `{ cell, height, wall, floor }` in metres, and for each piece its kind (from the fixed list),
  its variant number and its origin rule.
- `RecipeEntry.can` gains `'kit'`, and `RecipeEntry.kit` repeats the dimensions and the piece list, so the level builder
  can plan a level without generating anything.
- `artgen mesh` exports a kit as `<id>.kit.glb`.

##### C4.7.8. Kits and `artgen-mapgen`

`artgen-mapgen` dungeons are drawn on a square grid, but their rooms may be circles or polygons, and doors may stand at
any angle. A kit is placed on the grid only. So the level builder in E12 follows `floorGrid`, where a round room is
already a set of whole cells, and snaps each door to the nearest grid edge of its room. A round room built from a kit
therefore has stepped walls. This is a limit of kits in version 1, listed in section C8.3.

A dungeon's `scale.perCell` (default 5 ft) is for the printed map. A level uses the kit's `cell` in metres for one
grid cell, whatever the map's scale says.

#### C4.8. Props in 3D

`templates/fp/prop` is the 3D-mode prop template. It shows a barrel by default and documents the spec fields a prop
uses: `bone` for an articulated part, `sway` and `grain`. A chest with a lid, a lever or a cupboard is an articulated
prop with a `hinge` joint and an `open` state. Props were already possible as hand-written recipes. The template gives
sessions a correct start.

#### C4.9. Order inside A4, and accept

**Order.** A4a articulated models first, because vehicles, doors and kits all need it. Then A4d kits, because E11 and
E12 come before E14. Then A4b creatures, then vehicles, buildings and plants. Robert confirmed this order (section C8.2).

**Accept for A4.**

1. The usual guards stay green: `npm run check`, `npm test`, `check:packages`, `test:packages`, the boundary lint, the
   bench hashes and the consumer fixtures. No existing output changes. In particular, the 2D serpent sprites do not
   change (section C4.3).
2. Articulated: a bench tank (`bench/a4/tank`) exports `tank.parts.glb`. A test loads it as a glTF viewer would and
   checks that turning the turret node by 90° moves the barrel tip by the expected amount, to 1e-4 m. Every check in
   section C4.2.5 has a test, including a barrel built to cut the hull, which `parts-sweep` flags.
3. Rigged creatures: a bench wolf, bat and snake from the new templates each export a rigged `.glb` with four clips,
   pass every check, and play in the billboard-crawler example through `riggedModel`. The snake passes `clip-lengths`.
4. `part-lost` fails on a bench flyer whose wings are built too thin, and passes on the template.
5. Buildings: a bench building exports in all four stages. Its footprint in metres equals `footprint × cell` within one
   voxel. Its sockets are in the file.
6. Plants: a bench tree has `_SWAY` on every vertex, 0 at the ground and rising with height. Variants 1 to 16 of the
   tree pass the sweep.
7. Kits: a bench kit exports `crypt-kit.kit.glb` with every listed piece. `kit-seams` passes on the template and fails
   on a bench kit built with a wall profile that differs on one piece. A `baked` kit brief is refused. A brief with a
   cell that is not a whole number of voxels is refused, with a suggested value.
8. A headless Chromium test builds a 6 × 6 room from the bench kit with three.js, draws it, and compares the picture
   with a stored one. The picture has no visible seam lines.
9. `generateModel` returns each new form, its bytes match `artgen mesh` for the same request, and `requestKey` covers
   it, as in the A1 accept.
10. The new kinds, `rigged` with bodies, and the new brief blocks validate, are in `artgen schema`, and appear in
    `OPERATIONS.md`, the Python client and the asset-production skill.

### C5. A5: game data in the output

#### C5.1. The rule this section keeps

Section B7.2 says the simulation never depends on a generated asset: collider sizes, heights and
speeds come from content files. A5 adds numbers that would be useful to the simulation: a collision shape, a walk
speed, the time an attack lands. If the simulation read them from a model generated while the game loads, two machines
could disagree, and a replay could break.

So A5's numbers reach the simulation one way only:

1. `artgen export --recipes` (A2) computes them **for variant 0, in Node**, and writes them into the bundle's
   `RecipeEntry.model.game`. `artgen export --models` writes the same into `assets.ts`.
2. The engine's content build (E2) reads the bundle at build time. A content file may say `from="art"` on a component,
   and the compiler copies the value into the compiled content data.
3. The simulation reads the compiled content, as it does today. A content file can always override the value.

The same numbers are also in each generated `.glb`'s `extras.artgen.game`, for the view side to use, such as playing
footstep sounds or attaching a sword to a hand socket. The view may read them. The simulation may not.

Robert confirmed this rule on 2026-12-01 (section C8.2), because it widens what the content build reads.

#### C5.2. Variants and game data

A3 lets a game use variants 1 to N, and set `open` parameters. Game data is computed for variant 0 only, so it must
hold for every variant. A5 adds to the A3 sweep:

- For every swept variant, compute the game data and compare it with variant 0's.
- A collision shape more than 15 % off variant 0's in any dimension, or a speed or event time more than 10 % off, is a
  sweep failure, named with the variant.
- **Except** where a brief declares how the data scales with an open parameter. For example, `vary.scales: { height:
  [collision, speed] }` means that collision sizes and speeds scale in proportion to the `height` parameter. The sweep
  then compares after scaling, and the engine scales by the content's value. `height` is the only parameter that may
  scale game data in version 1.

#### C5.3. Collision shapes

`extras.artgen.game.collision` holds one shape, in metres, in glTF's frame:

```ts
type Collision =
  | { shape: 'capsule'; radius: number; height: number; centre: [number, number, number] }   // upright
  | { shape: 'box'; size: [number, number, number]; centre: [number, number, number] }
  | { shape: 'cylinder'; radius: number; height: number; centre: [number, number, number] }  // upright
  | { shape: 'hull'; points: [number, number, number][] }                                    // convex, at most 32 points
  | { shape: 'none' };
```

| Form or kind | Default shape | How it is fitted |
|---|---|---|
| Rigged biped | `capsule` | Height: the rig's height. Radius: the 80th percentile of the horizontal distance from the vertical axis through the origin, over LOD0 vertices owned by `spine`, `hip`, `neck`, `head` and leg bones, in the bind pose. Arms are left out, so a swinging arm does not widen the body |
| Rigged quadruped, large, serpent | `box` | The bind pose's bounds over LOD0 vertices, leaving out the tail |
| Rigged flyer | `capsule` | Fitted to the body and head only, at the hover height. Wings are left out |
| Articulated (vehicle) | `box` | The root part's bounds. Moving parts are left out, because a turret turns |
| Building | `box` | The footprint (`footprint × cell`) and the height |
| Static prop | `box`, `cylinder` or `hull` | Each is fitted to the LOD-lowest mesh, and the one whose volume is closest to the mesh's own volume wins, preferring `box` and then `cylinder` when they are within 10 % of the best |
| Plant | `cylinder` | The trunk only for a `tree`. `none` for `grass` |
| Kit | per piece | A box per piece, from the brief's dimensions: walls, posts, floors. A doorway is two boxes and a lintel. Doors are a box on their hinge part |

A brief may override the shape with `game.collision: capsule | box | cylinder | hull | none`. The fitted shape always
comes from the mesh as built, never from the voxel bounds, so it matches what the player sees.

#### C5.4. Speed and events per clip

Each clip in `extras.artgen.clips` gains these fields:

```ts
interface ClipGame {
  /** Locomotion clips only: the ground speed, in metres a second, at which the feet do not slide when the clip plays at 1×. */
  speed?: number;
  /** Named moments, in seconds from the clip's start. */
  events?: Record<string, number>;
}
```

**Speed.** Measured, not declared, so it is right for any recipe. Sample the clip at 64 points. For each foot (the end
of each leg's lower bone, or each serpent segment's start for a serpent), find the samples where it is within 2 % of
the height of the ground. While a foot is planted, its speed backwards relative to the body is the ground speed the
body must move at for it not to slide. The clip's `speed` is the median of those speeds over all planted samples. A
flyer has no planted feet, so its `walk` speed is a constant that `rigs.ts` gains for the flyer plan, in body lengths a
second. A clip with no planted foot movement has no `speed`.

The engine plays a walk clip at `actual speed ÷ clip speed`, so feet do not slide at any speed.

**Events.** The rig clips in `rigs.ts` are built from key tracks such as `hold([[0, 0], [0.3, -0.5], [0.55, 1], [0.85,
0.2], [1, 0]], t)`. The key where the strike peaks is the hit. A5 makes each plan's clip spec name its events next to
the keys, so the events come from the same numbers as the motion:

| Event | Clip | When |
|---|---|---|
| `hit` | `attack` | The key where the strike reaches its peak (the 0.55 key above) |
| `footL`, `footR` (biped), `foot0` to `foot3` (quadruped) | `walk` | Each moment a foot touches the ground, measured as for speed |
| `fire` | an articulated model's `attack` | The key where the barrel's recoil starts |
| `open` | an articulated `open` clip | When the hinge reaches 90 % of its travel |

A brief may add or move an event with `game.events: { attack: { hit: 0.4 } }`, as a share of the clip.

#### C5.5. Sockets

A socket is a named point that moves with a bone or a part, for a held sword, a muzzle flash, a health bar or a rider.
The 2D packs already have anchors (`head`, `hand`, `muzzle`). A5 brings them to 3D models:

- A recipe declares sockets with `scene.socket(name, { bone, at, forward })`, where `at` is a point in model units in
  the bind pose and `forward` is a direction.
- Each template declares its standard sockets: a biped's `hand` (right), `hand-l`, `head` and `back`. A quadruped's
  `head` and `back`. A vehicle's `muzzle` on each barrel, and `hatch` on the turret. A building's `entrance`, `rally`
  and `roof`.
- In the `.glb`, a socket is an empty node named `socket:<name>`, a child of its bone or part node, with a rotation
  that points its local +z along `forward`. It moves with the clip because it is in the node tree.
- `extras.artgen.game.sockets` lists each socket's name and parent.

#### C5.6. Levels of detail for every form

Rigged models have levels of detail today. A5 gives them to static meshes, articulated models and kits, with the same
rule: each level is a quarter of the previous budget and half the texel density, at most four levels, never below 60
triangles. The switch distances are the model's height times 0, 4, 12 and 30, in metres, as RIGS3D decision 8 has them.

A static `.glb` with levels has one node per level, named `<id>_LOD<n>`, under the root. One-level output stays as it
is today, so a brief that sets `lods: 1` keeps its bytes. The default for static meshes becomes 3, as for rigged
models, in the single A1–A6 release (section C6.6).

`artgen-runtime` gains `staticModel(loader, url)`, which picks the level by distance as `riggedModel` does.

#### C5.7. Where the data goes

| Place | What it holds | Who reads it |
|---|---|---|
| `.glb` `extras.artgen.game` | `collision`, `sockets` | The engine's view side, at load |
| `.glb` `extras.artgen.clips[state]` | `speed`, `events` beside `duration` and `loop` | The engine's view side, at load |
| `ModelResult.info.game` (A1) | The same, without parsing the file | The engine's worker |
| `RecipeEntry.model.game` (A2) | The same, for variant 0, plus `scales` from the brief | The engine's content build |
| `Models` in `assets.ts` (A2) | The same, for variant 0 | The engine's content build, for `bake="build"` models |

Adding `game` to the `.glb` changes its bytes. Because A1 to A6 ship as one release (section C6.6), this is part of the
one change of output, not a separate rise of `GENERATION`.

#### C5.8. Accept for A5

1. The usual guards stay green, with the bench hashes regenerated once, on purpose, for the release's change of
   output (section C6.6), and the change listed in the release notes.
2. The bench rigged hero's capsule has a radius within 10 % of a hand measurement of its torso, and its height equals
   the rig's height.
3. The hero's walk `speed`, played back in a test that moves the root at that speed, keeps each planted foot within
   2 % of the height of its first planted position. The same test at 1.3 times the speed fails it.
4. The `hit` time of the hero's `attack` equals the time of the hand's furthest forward reach, within one sample.
5. Sockets: a sword node attached to the hero's `hand` socket in three.js stays within 1 mm of the hand bone's end
   through every clip key.
6. The sweep fails a bench prop whose variants change its height by 40 % without a `scales` declaration, and passes it
   with `scales: { height: [collision] }`.
7. Each row of the collision table in section C5.3 has a test.
8. Static models, articulated models and kits export levels, and `staticModel` switches them by distance in the
   billboard-crawler example.

### C6. A6: speed

#### C6.1. Where the time goes today

From the A1–A3 test and `image_tools`' R7b note:

| Asset | Step | Time |
|---|---|---|
| Warden (rigged, 3 levels, 4 clips) in Node | Draw the bind cell's sprite (thrown away) | 0.09 s |
| | Mesh, skin and sample | 0.89 s |
| Warden in a Chromium worker | Generate | 550 ms |
| | Write `.glb` bytes (mostly PNG encoding) | 81 ms |
| | Parse with three.js on the main thread | 43 ms |
| Barrel variants in a Chromium worker | Generate | 37–62 ms each |
| Crate | Triangles used of its budget, for a box | 1,404 of 1,500 |

The meshing time breaks down further inside `buildRigged`: three levels, each with its own binary search on the grid
size, so about six to eight full contouring passes per level, and every field sample evaluates every solid.

A6's first step is to measure this properly. The later steps each name the number they must move.

#### C6.2. Step 1: a generation benchmark

`npm run bench:generate` generates a fixed set of bench assets through `generateModel` in Node, five times each, and
writes the median time of each step (`scene`, `field`, `contour`, `decimate`, `uv`, `bake`, `skin`, `clips`, `encode`)
to `docs/metrics/generate.json`. The set: the rigged hero, the warden, one prop, the tank, the tree and the kit. A
headless Chromium variant runs the same set in a worker.

The step timings come from `performance.now` marks inside the library, which A1 already allows for reporting. They are
returned in `ModelResult.ms` with the finer keys above.

#### C6.3. Step 2: fewer triangles on flat faces

Decimate after contouring, before UVs and baking.

1. **Find planar regions.** Join neighbouring triangles whose normals differ by less than 1°, which have the same part
   and the same colour solid. Only faces whose part is `flat` shaded, or whose mode is `faceted`, are joined. Smooth
   parts keep every triangle, because their normals vary.
2. **Remove vertices that only a region uses.** A vertex whose every triangle is in one region is removed, and the
   region is triangulated again by ear clipping.
3. **Remove straight boundary vertices only in pairs.** A vertex on the boundary between two regions is removed only if
   it lies on a straight line along that boundary and both regions remove it. This keeps the mesh closed, with no
   T-junctions.
4. Then lay out UVs and bake as today. Because textures are baked from the true surface, not from the mesh, the
   textures do not lose detail when triangles go.

The grid size is still chosen by the budget search before decimation. So a model looks the same as before, and has
fewer triangles. A box drops from about 1,400 triangles to 12. The mesh checks run after decimation.

A later option, not in A6, is to search the grid size on the decimated count, which would spend the saved triangles on
the curved parts.

#### C6.4. Step 3: a faster field and fewer searches

- **Solids by region.** Before sampling, bucket the solids into a coarse grid of their bounds, expanded by the largest
  gradient distance needed. A field sample evaluates only the solids in its bucket. A character with 30 parts
  evaluates about 4 per sample instead of 30.
- **Reuse samples across levels.** Level n+1 uses a grid of half level n's cells, aligned so its sample points are a
  subset of level n's. It reuses those samples and runs no search of its own. If the result is over the level's
  budget, it steps the grid down one cell at a time.
- **Start the search near the answer.** The bundle's `RecipeEntry.model` (A2) records variant 0's grid size per level.
  A request for another variant starts its binary search at that size, two steps either side, and widens only if the
  answer lies outside.
- **Skip the sprite draw.** A recipe may export `scene(ctx)`, which returns its `Scene3D` without drawing. The library
  calls it when present, and otherwise draws as today. This is the open point "the model path draws a sprite it throws
  away" from Part B. All templates gain `scene(ctx)`.

The reuse across levels changes the bytes of levels 1 and later, which is part of A6's single change of `GENERATION`.

#### C6.5. Step 4: results as arrays a worker can transfer

`.glb` bytes are a good cache format but a slow first load: the worker encodes PNGs, and the main thread parses the
file. A6 adds a second result form, used for display, while the `.glb` stays the cache format.

```ts
export interface ModelArrays {
  form: 'static' | 'rigged' | 'articulated' | 'kit';
  /** One entry per mesh node: a level of detail of the model, a part or a piece. */
  meshes: {
    node: string; parent: string | null; lod: number;
    position: Float32Array; normal: Float32Array; tangent: Float32Array; uv: Float32Array;
    joints?: Uint8Array; weights?: Float32Array; sway?: Float32Array;
    index: Uint16Array | Uint32Array;
  }[];
  nodes: { name: string; parent: string | null; translation: [number, number, number]; rotation: [number, number, number, number] }[];
  /** The three textures as raw RGBA, width × height × 4 bytes each. */
  textures: { width: number; height: number; color: Uint8Array; normal: Uint8Array; roughMetal: Uint8Array };
  clips: { name: string; duration: number; times: Float32Array; tracks: { node: string; path: 'rotation' | 'translation'; values: Float32Array }[] }[];
  info: ModelResult['info'];
}

export function generateModelArrays(recipe: LoadedRecipe, direction: Direction, request?: GenerateRequest, options?: ModelOptions): ModelArrays;
/** The same arrays from `.glb` bytes the library wrote: for a cache hit, read in the worker. */
export function glbToArrays(glb: Uint8Array): ModelArrays;
/** The `.glb` bytes for arrays: the same bytes `generateModel` returns for the same request. */
export function arraysToGlb(arrays: ModelArrays): Uint8Array;
```

- Every typed array has its own buffer, so a worker can transfer them all with no copy.
- `arraysToGlb(generateModelArrays(r))` must equal `generateModel(r).glb` byte for byte. This keeps one set of expected
  hashes.
- The library still uses no page objects. Turning RGBA bytes into a texture is the engine's job.

Section C7.4 says how the engine uses this. The main thread never parses a `.glb` again: on a miss the worker sends
arrays first and writes the `.glb` to the cache after; on a hit the worker reads the `.glb` and sends arrays.

#### C6.6. One release, one change of output

Robert decided on 2026-12-01 that A1 to A6 are built in full and then shipped as **one** artgen release, not one release
per package. This has three effects:

- **The library's first `GENERATION` already includes A5 and A6.** No game ever caches a model from an earlier
  generation, so the library ships at `GENERATION` 1 and no cache has to be emptied.
- **Command-line output changes once.** A5's game data, A5's default of three levels for static meshes, and A6's
  decimation and level reuse change the bytes that `artgen mesh` and `artgen rig` write. The bench hashes are
  regenerated once, in this release, and the release notes list the change. Robert accepted that this release breaks
  the "no existing output changes" rule that every artgen phase has kept so far (section C8.2).
- **Packages are built in order on one line of work, without tagging in between.** Each package still ends on its own
  accept list and green guards. Until A5 and A6 land, A1 to A4 keep existing output unchanged, so that every earlier
  package's accept still proves "same bytes as the command line".

The engine waits for this one release before its artgen work in E7, E12 and E14 uses generated models. Until then it
generates at build time through the command line, as the plan already allows.

#### C6.7. Targets and accept for A6

The targets are for a headless Chromium worker on the build machine, as in the A1–A3 test. They are a first guess
and the benchmark in step 1 may move them, with the reason recorded in this note.

| Asset | Today | Target |
|---|---|---|
| Warden, generate to arrays | 550 ms | 250 ms |
| Warden, main-thread work to display | 43 ms parse | 10 ms to build geometry and upload textures |
| Prop | 37–62 ms | 20 ms |
| Crate triangles | 1,404 | under 50 |
| Tank (articulated, 3 levels) | not measured | 300 ms |
| Kit (10 pieces, 3 levels) | not measured | 600 ms |

**Accept for A6.**

1. The usual guards stay green, with bench hashes regenerated once for the release's change of output.
2. `npm run bench:generate` runs in Node and in Chromium and writes `docs/metrics/generate.json`. The targets above are
   met, or this note records the measured number and why.
3. Decimation keeps every mesh check passing on every 3D bench asset, including `mesh-closed`. A test compares a
   decimated mesh's turntable with the undecimated one and finds no pixel more than one ramp step apart.
4. A model built with sample reuse across levels has every level under its budget.
5. `arraysToGlb(generateModelArrays(r))` equals `generateModel(r).glb` for every 3D bench asset, and
   `glbToArrays(glb)` gives back equal arrays.
6. A headless Chromium test builds the warden from transferred arrays with three.js, with no `GLTFLoader` call, and
   draws the same picture as from the `.glb`.

### C7. The engine side

These are the parts of the engine that A4 to A6 change. Each belongs to the phase named, and is designed in that
phase's own note. This section fixes only what the engine relies on.

#### C7.1. Articulated models (E3, E14)

- `art-model` loads an articulated `.glb` as it loads any model. The `ArtModel` view keeps each part's node.
- A new view-side component, `art-joints`, maps simulation values onto joints: `art-joints { joint "turret" from="aim.yaw"; joint "barrel" from="aim.pitch" }`. The simulation owns the aim angle, from content and rules. The view turns the node.
- A `spin` joint turns from the entity's ground speed and the joint's `radius`.
- E16's batching draws each part type with one `InstancedMesh`, using the node transforms per instance.

#### C7.2. Kits and levels from maps (E12)

- A level names a kit: `generate "dungeon" seed=42 rooms=8 kit="crypt-kit"`.
- The builder reads `RecipeEntry.kit` from the bundle for the cell size, wall height and piece list, at build time or
  at load. It places a piece per floor cell, wall edge, post, door, and stair, using the origin rules of section C4.7.3,
  and picks variant pieces by a hash of the cell and the level seed.
- Colliders come from the kit's dimensions, which are brief data, not from generated geometry. This keeps section C5.1.
- Until the kit model arrives, the pieces draw as greybox boxes of the same sizes.

#### C7.3. Game data (E2, E5, the kits)

- The content build reads `RecipeEntry.model.game` and `Models` for variant 0. A component may take its value from art:
  `character-body from="art"` or `collider from="art"`. The compiler writes the numbers into the compiled content.
- Movement plays walk clips at `speed ÷ clip speed`. Melee uses the `hit` event time for when damage applies, read from
  compiled content, not from the loaded model.
- The view side reads sockets and footstep events from the loaded model.

#### C7.4. Arrays in the worker pool (E7)

Section B7.3 changes in two places when A6 lands:

| Step | Before A6 | After A6 |
|---|---|---|
| A miss | The worker sends `.glb` bytes. The main thread parses them | The worker sends arrays, transferred. The main thread builds geometry and textures. The worker then encodes the `.glb` and writes it to the cache itself |
| A hit | The main thread parses the cached `.glb` | The worker reads the cached `.glb` with `glbToArrays` and sends arrays |

The message from a worker becomes `{ key, arrays, info, checks, ms }`, or `{ key, error }`. The cache format does not
change: it is still the `.glb` bytes, under a cache named for `GENERATION`.

#### C7.5. Accept for the engine parts

1. E14: 200 tanks from one articulated model draw with at most one draw call per part type, and each turret aims at its
   own target.
2. E12: a 20-room dungeon built from a kit shows no seam lines in a stored picture, and the scripted player crosses it.
3. E5 or the kits: a walking character whose clip plays at `speed ÷ clip speed` shows no foot sliding in a frame
   comparison at two speeds.
4. E7 with A6: no frame over 50 ms while 20 warden variants generate, and the main thread spends under 15 ms per model.

### C8. Order of work, decisions, and open points

#### C8.1. Order

A4 needs A1, because its accept runs through `generateModel`. A4 does not need A2 or A3, except that build stages and
plant variants are tested with A3's sweep when it exists. A5 needs A2, because it writes into the bundle, and A3,
because it extends the sweep. A6 needs A1 and A5. All six ship in one release (section C6.6).

```text
A1 → A2 → A3 ─┐
 └→ A4a → A4d → A4b → vehicles, buildings, plants
              └──────────────┴→ A5 → A6 → one release of A1 to A6
```

#### C8.2. Decisions made by Robert

Robert accepted the recommended option for each on 2026-12-01, and chose one release for all six packages.

| Decision | Options | Chosen | Why | Section |
|---|---|---|---|---|
| 1. Which A4 part comes first | Kits and doors first (first-person crypt), or vehicles, creatures and buildings first (strategy) | Articulated models, then kits | E11 and E12 come before E14 in the plan, so the crypt game needs kits first. Articulated models come first in both orders, because doors need them | C4.9 |
| 2. May art set simulation numbers | Yes, at build time through the content build, with content able to override. Or no: content files state every number by hand, and A5 data is for the view only | Yes, at build time | It removes hand tuning of colliders, speeds and hit times, which is the point of A5. Repeatability holds, because the numbers are fixed for variant 0 and compiled into content | C5.1 |
| 3. May one artgen release change existing output | Yes, once, in the single release of A1 to A6. Or no: every change stays behind an option, and defaults never change | Yes, once | Decimation and level reuse are worth it for every model. Keeping old output behind options doubles the tested paths forever | C6.6 |
| 4. Leaves as geometry or as cards | Solid geometry with one opaque material. Or alpha-tested leaf cards | Solid geometry | It keeps the pixel-art look, one material and instancing. Cards look softer and cost overdraw. If forests prove too slow, cards can be a later option | C4.6 |

#### C8.3. Open points

None of these blocks the work.

| Point | Where it is decided |
|---|---|
| Tank tracks do not animate, because texels in a shared atlas cannot scroll | Later: a separate small texture for track parts, if a game needs it |
| Kits are placed on the grid only, so round rooms have stepped walls | Later: curved wall pieces, if a game needs them |
| Speed for flyers is a declared constant, not measured | A5 build: measure from the wing beat, if a flyer game needs it |
| Faraway trees could be drawn as flat pictures (impostors) to save triangles | E16, if the benchmark page shows forests are slow |
| Whether a rigged model's bytes can be made identical across browsers | Still open from Part B. A6's benchmark records it again |
| How many parts an articulated model may have before instancing stops paying | E14 measures it. Version 1 assumes under 16 |

## Part D. The engine-facing contract

This part lists what the engine relies on. Parts B and C define each item. Anything here may change only as the last
column says. Anything not listed is artgen's own business.

### D1. What the engine installs and loads

| Item | Form | Used by the engine for |
|---|---|---|
| `artgen-generate-<version>.tgz` | One ES module with no imports (B4.1) | Imported inside its worker pool, never on the main thread |
| `artgen-runtime-<version>.tgz` | The existing runtime and its three.js adapter | `createPack`, `riggedModel`, and from A4 and A5 `articulatedModel` and `staticModel` |
| `public/assets/recipes/recipes.json` and `modules/` | The bundle (B5.2) | Read at build time by the content build, and at load time by the workers |
| `src/art/recipes.ts`, `src/art/assets.ts` | Generated TypeScript (B5.1, B5.3) | Typed ids, and `Models` for `bake="build"` |
| `<id>.rigged.glb`, `<id>.mesh.glb`, `<id>.parts.glb`, `<id>.kit.glb` | Build-time model files (B5.3, C4) | Loaded with three.js's `GLTFLoader` |

### D2. Interfaces that must stay stable

| Interface | Defined in | May change only |
|---|---|---|
| `generateModel`, `generateSprites`, `requestKey`, and their request and option types | B4.2 | With a major version of `artgen-generate`. Adding an optional field is not a change |
| `ModelResult`: `glb`, `rigged`, `form`, `info` (including `info.game`), `checks`, `key`, `ms` | B4.2, C4.2.6, C5.7 | As above |
| `generateModelArrays`, `glbToArrays`, `arraysToGlb`, and `ModelArrays` | C6.5 | As above |
| The key algorithm: FNV-1a 64-bit over the eight parts in order, 16 hex digits | B4.4 | Never without a rise of `GENERATION`. A stored table of keys guards it |
| `GENERATION`: rises when, and only when, the bytes for an unchanged request can change | B4.1, C6.6 | Never in meaning |
| Same key, same bytes on one JavaScript engine. `arraysToGlb(generateModelArrays(r))` equals `generateModel(r).glb` | B4.5, C6.5 | Never |
| `RecipeBundle` `format: 1` and `RecipeEntry` fields: `id`, `kind`, `brief`, `module`, `finish`, `version`, `sourceHash`, `status`, `can`, `params`, `vary`, `model` (with `game` and grid sizes), `kit` | B5.2, B6.3, C4.7.7, C5.7, C6.4 | Adding an optional field keeps `format: 1`. Removing or changing one needs `format: 2` |
| `can` values: `model`, `rigged`, `articulated`, `kit`, `sprites` | B5.2, C4.2.6, C4.7.7 | Adding a value is allowed. The engine ignores values it does not know |
| Which requests the library refuses, and the `unreviewed` switch | B6.4 | Never loosened. A new refusal needs a note in the release |
| Model frame: metres, y up, facing +z. Static and articulated: origin at the root's footprint centre on the ground. Rigged: origin at the rig's origin between the feet (a flyer's shadow). Kit pieces: the origin rules of C4.7.3 | RIGS3D decision 9, C4.2.4, C4.7.3 | Never |
| Node names: `<id>_LOD<n>` for levels, `<joint>_LOD<n>` and `<piece>_LOD<n>` for parts and pieces, joint nodes named by joint, `socket:<name>` for sockets | RIGS3D section 6, C4.2.4, C4.7.7, C5.5 | Never |
| `extras.artgen` fields: `metresPerUnit`, `rig`, `lods` (with distances), `clips` (with `duration`, `loop`, `speed`, `events`), `parts`, `kit`, `game` (`collision`, `sockets`) | RIGS3D section 6, C4.2.4, C4.7.7, C5 | Adding a field is allowed. Changing one is a rise of `GENERATION` and a note in the release |
| The `_SWAY` vertex attribute: a float from 0 to 1 | C4.6 | Never |
| State names `idle`, `walk`, `attack`, `hurt` | The plan's Decision 8 | Never |
| Event names `hit`, `footL`, `footR`, `foot0` to `foot3`, `fire`, `open` | C5.4 | Adding a name is allowed |
| Standard socket names `hand`, `hand-l`, `head`, `back`, `muzzle`, `hatch`, `entrance`, `rally`, `roof` | C5.5 | Adding a name is allowed |
| Joint kinds `fixed`, `yaw`, `pitch`, `roll`, `spin`, `hinge`, `slide`, and their default axes | C4.2.2 | Adding a kind is allowed |
| Kit piece names, and the door-kind names they share with `artgen-mapgen` | C4.7.3 | Adding a piece is allowed |
| Build-stage values `site`, `frame`, `done`, `ruin` for buildings | C4.5 | Adding a value is allowed |

### D3. How the engine will call artgen

This is fixed in the engine's design, B7 and C7. It is here so that artgen's tests can match it.

1. When a level loads, the engine collects every `bake="load"` request, and works out each key with `requestKey`
   from the bundle's data alone.
2. It looks each key up in the browser's Cache Storage, in a cache named for the bundle's `generation`.
3. A pool of module workers (one fewer than the processor's cores, from 1 to 4) handles misses and hits. Each worker
   imports `artgen-generate` and the recipe module with `import()`.
4. Before A6: a worker sends `{ key, bytes, info, checks, ms }`, and the main thread parses the `.glb`. After A6: a
   worker sends `{ key, arrays, info, checks, ms }` with every array transferred, and writes the `.glb` to the cache
   itself. On a hit it reads the `.glb` with `glbToArrays`. Either way it sends `{ key, error }` on failure.
5. Identical requests are generated once. A failed request shows a greybox shape and one console error naming the
   recipe and request, and is not retried in that session.
6. The variant number is `1 + (seed mod variants)` with `vary=#true`, else 0. `param` nodes in content become `params`
   overrides of open parameters.

### D4. What the engine promises in return

- It never compares generated bytes between machines or browsers, and a cache belongs to one browser.
- It sets `unreviewed: true` only in development builds, never in a release build.
- It uses A5's game data in the simulation only through the content build, for variant 0, scaled only as a brief's
  `vary.scales` declares. A content file can always override it.
- It reads only fields listed in D2, and ignores fields and `can` values it does not know.
- It keeps working without any package: before A1 it generates at build time through the command line, and before A4
  it draws greybox shapes and static meshes.

### D5. What the engine does not need

- The engine's data contract (its phases E1 and E2), apart from `Origin.seed`, described in S2.
- Sprite generation at load time is in the library (B4.2) but the engine's first use is models. Sprites are measured in
  A1's accept and used later.
- Anything from `artgen-mcp`, the web UI or the Python client.

## Part E. Decisions, open points and the release checklist

### E1. Decisions made by the repo owner

The A1–A3 design has none open: it was approved with the plan. For the A4–A6 design, the repo owner accepted the
recommended option for each of these four on 2026-12-01, and chose one release for all six packages.

| Decision | Options | Chosen | Why | Section |
|---|---|---|---|---|
| 1. Which A4 part comes first | Kits and doors first (first-person crypt), or vehicles, creatures and buildings first (strategy) | Articulated models, then kits | The engine's first-person game and map levels come before its strategy kit. Articulated models come first in both orders, because doors need them | C4.9 |
| 2. May art set simulation numbers | Yes, at build time through the content build, with content able to override. Or no: content files state every number by hand, and A5 data is for the view only | Yes, at build time | It removes hand tuning of colliders, speeds and hit times, which is the point of A5. Repeatability holds, because the numbers are fixed for variant 0 and compiled into content | C5.1 |
| 3. May one artgen release change existing output | Yes, once, in the single release of A1 to A6. Or no: every change stays behind an option | Yes, once | Decimation and level reuse are worth it for every model. Keeping old output behind options doubles the tested paths | C6.6 |
| 4. Leaves as geometry or as cards | Solid geometry with one opaque material. Or alpha-tested leaf cards | Solid geometry | It keeps the pixel-art look, one material and instancing. Cards can be a later option | C4.6 |

### E2. Open points

None blocks the work.

| Point | Where it is decided |
|---|---|
| Sprite generation cost at load time is unknown | A1 accept step 6 (B4.7) |
| Why a rigged model's bytes differ between Node and Chromium, and whether to make them identical | A1 accept step 5, and A6's benchmark |
| How big a sweep can be before it needs sampling | A3 build: generate all up to 256, sample above |
| Recipes are code, so a mod that ships a recipe runs code | Out of scope. Version 1 loads only the game's own bundle |
| Tank tracks do not animate | Later, if a game needs it (C8.3) |
| Kits are placed on the grid only, so round rooms have stepped walls | Later, if a game needs it (C8.3) |
| A flyer's speed is a declared constant | A5 build (C5.4) |
| Faraway trees as flat pictures | The engine's E16, if forests prove slow |
| How many parts an articulated model may have before instancing stops paying | The engine's E14 measures it. Version 1 assumes under 16 |

The A1–A3 design's open point "the model path draws a sprite it throws away" is settled by C6.4: an optional
`scene(ctx)` export on a recipe.

### E3. Release checklist

A1 to A6 ship as **one** release. Build the packages in this order, each ending on its own accept list with the
guards green, and tag only after the last one.

| Step | Package | Done when |
|---|---|---|
| 1 | A1 | B4.7 passes. `VERSION` and `GENERATION` are exported. The key table is committed |
| 2 | A2 | B5.4 passes. `artgen schema recipes` is published. The three example games export bundles |
| 3 | A3 | B6.5 passes. The library enforces B6.4 |
| 4 to 7 | A4a, A4d, A4b, then vehicles, buildings and plants | Each part's items in C4.9 pass. No existing output changes yet |
| 8 | A5 | C5.8 passes |
| 9 | A6 | C6.7 passes |
| 10 | The release | Every accept list above still passes on the final commit. The bench hashes were regenerated once, for A5 and A6. The library ships at `GENERATION` 1. `artgen-generate-<version>.tgz` and the runtime are attached. The release notes list the change to command-line model output |

After the release, tell the engine project its version. The engine pins exact versions and updates as its own small
task.
