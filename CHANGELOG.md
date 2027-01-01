# Changelog

One section per release, newest first. The release workflow publishes the section for the tagged version as the
release notes, so write it for someone updating a game: what is new, what changed, and what a game must do.

## Unreleased

### What is new

- **The first-person contract comes in modules** ([#85](https://github.com/rstevenson1237/display_engine/issues/85)). `contract add first-person` takes the whole
  package, as before. `contract add fps-player` or `contract add fps-enemy` takes one half. Neither needs the other, so a third-person game can have `fps-enemy`'s archers.
- **Both halves were built from their text alone,** by sessions that had not seen the kit, and passed every check. Their questions are answered in the texts
  ([#73](https://github.com/rstevenson1237/display_engine/issues/73), which stays open for the strategy contracts).
- **`contract add` takes what a contract builds on** with it. It used to refuse and ask for that first. `contract list` says what a package holds.

### When you update a game

- **`first-person` is now version 2, a package of `fps-player` 1 and `fps-enemy` 1.** We know of no game that follows version 1. One that does splits its module in two:
  the player's plugin is named `fps-player` and the enemies' `fps-enemy`, not `kit-fps`. Each makes the noise of its own shots only (A3, and E10, which is new), and
  the HUD's `enemies` counts the living that have a `brain` and are hostile to the player (V6). Then run `contract add` for both modules, and join them with `firstPersonOf`.
  The player's rules keep their numbers, and so do the enemies'.
- **An enemy must go on when its target is removed from the world,** not only when it dies (E8 in `fps-enemy`). The checks missed a module that stopped the game there
  ([#70](https://github.com/rstevenson1237/display_engine/issues/70), which stays open for third-person play).
- **`FirstPersonBot` takes the player's module,** not the whole, and shoots at any living hostile with `health` that it sees.

### What is fixed

- A page no longer logs "The AudioContext was not allowed to start" when it opens. The warning did no harm, and came with 0.3.0. A game whose browser
  check ignores that line can stop doing so.

## 0.4.0

One engine, with contracts for the rest. The maps, the sound generator and the sprite player are now part of the engine, and make exactly what they made
before. One `theme` record can hold a game's colours, light, menus and sound, and one page reviews all of its art and sound. The genre kits become contracts:
the engine says what such a module must do and checks it, and each game has its own.

### Install

A new game: `npx --package https://github.com/rstevenson1237/display_engine/releases/download/v0.4.0/create-display-game-0.4.0.tgz create-display-game my-game`.
A game on 0.3.0: `npx npm@11 install https://github.com/rstevenson1237/display_engine/releases/download/v0.4.0/display-engine-0.4.0.tgz`,
then follow the list below and run `npm run check`. A game on 0.2.0 follows the list under 0.3.0 first.

### When you update a game

- A game that installs `artgen-mapgen`, `artgen-runtime` or `soundgen` itself can remove it and import from the engine:
  `artgen-mapgen/map/index.js` becomes `display-engine/maps/terrain`, `artgen-mapgen/dungeon/index.js` becomes
  `display-engine/maps/dungeon`, `artgen-mapgen/tilemap/index.js` becomes `display-engine/maps/tiles`, `artgen-runtime` becomes
  `display-engine/sprites`, `artgen-runtime/three` becomes `display-engine/sprites/three`, and `soundgen` becomes
  `display-engine/soundgen`. The engine no longer brings the old packages with it, so an import of one that the game's own
  `package.json` does not list stops working.
- Seeds, cached levels and sound approvals stay valid.
- **Run `npm run content:build` and commit the result.** `theme` and `game` records have new fields, so the content hash changes. Saves load as they
  do after any content change. A replay recorded before the update does not match the new content.
- `theme` is now a kind that every game has. A game that defines a kind of its own with that name must rename it.
- `content:check` now warns about menu colours with too little contrast, in every theme. It does not fail for them.
- **The genre kits are no longer imports.** `display-engine/kit-fps`, `kit-tps`, `kit-rts` and their `/sim` halves are gone. A game that used one takes
  a copy of its own: `npx display-engine contract add first-person --example` (or `third-person`, or `strategy` and then `strategy-opponent`). That writes the
  module to `src/<name>/`, with `src/<name>.ts` and `src/<name>-view.ts` naming its two halves, and its checks run in `npm test`. Then
  import the module from those files, and the names it shares (`FpsPlayer`, `TpsMove`, `RtsOrder`…) from `display-engine/contracts/<name>/sim`. The first-person and strategy copies are
  the kits' own code. The third-person one is a new module that passes the same checks and plays a little differently. `kit-common` and the `KIT_*_CONTENT` layers stay.
- A strategy game with a computer side must now list the opponent itself: the `plugin` of the module in `src/strategy-opponent.ts` after the strategy
  module's, and in `content.config.ts` its `.content` in the same place. Without it, a side with `ai` does nothing. An old save of such a match still loads, but an
  attack under way starts afresh, and an old replay no longer ends the same.
- **To use contracts in a game made before this release,** add `"contract": "display-engine contract"` to its scripts and
  `&& display-engine contract check` to `content:check`. `npm run contract -- list` then shows what there is. `tsconfig.json` needs
  `resolveJsonModule`, which the starter has always set.
- Copy the new `NOTICES.md`: it adds fflate and drops the three packages.
- The listening page is now the review page, at `/review/`. Rename the script `"audio:review": "display-engine audio review"` to
  `"review": "display-engine review"`, and `listen: true` in `content.config.ts` to `review: true`. The old names and links still work, and sound approvals still hold.
- `content check` now warns about models and sprites that nobody approved. It still passes.
- `display-engine/listen` is now `display-engine/review`. The functions about approvals moved there from `display-engine/audio`.
- `content.gen.json` changes for a game with `brief` records, which have three new fields. `npm run content:build` writes it.
- Commit `art-approvals.json` and `approved-art/` once somebody approves art, and copy the new line about them into the game's `CLAUDE.md`.

### What is new and changed

- **Review page** (E26, the first half of issue 44): one page to compare and approve models, sprites, sounds, tunes, and pictures that a game paints in code. Art is
  shown at the size the game draws it, as a silhouette, in a level's light, and beside the version last approved. `pictures` in
  `content.config.ts` names the module that paints, made with `definePictures`. `display-engine review <file>` saves answers from a published page.
- **`brief` records** say what an asset must do: what must read at a glance, its height, its size on the screen and its states.
- **Contracts in games.** A contract says what a large part of a game must do, and has checks for it. `display-engine contract add
  third-person` copies the text to `.claude/skills/` and runs the checks in the game's `npm test`. `--example` also copies a module to start
  from. `contract sync` follows an engine update, and `contract check` reports a copy that was edited by hand.
- **`display-engine feedback "<title>" --contract <name> --rule <rule>`** writes a report on a contract and opens an issue form of its own.
- **`create-display-game`** takes `--contract <name>`, more than once if needed, and `--example`.
- **`display-engine/maps`**: terrain, dungeon and tile maps from a seed or a map file, with their symbols, drawing to SVG, and Tiled and
  LDtk files. Settlement maps stay in image_tools, but an existing one can be turned into tiles.
- **Low-poly greybox shapes** (issue 52). A `shape` takes `detail=` (how many sides a round kind has), `shading="flat"|"smooth"`, and the
  new kind `icosahedron`. Shapes that use none of them look as they did.
- **`shape-form` records** merge several shapes, each in its own colour, into one. A `shape` draws one with `form="<id>"`: a whole tree or
  figure is then one entity, batched with `batch=#true` and recoloured by a palette like any shape. A game with a loader of its own for this can
  drop it.
- **`display-engine/soundgen`** and **`display-engine/sprites`**, with adapters for three.js and Canvas 2D.
- **One theme record** (`display-engine/theme`): a `theme` gains named `color`s, `shade`, `line`, `light` and `sound`, all optional.
  `game theme="<id>"` picks one of several. A level's `environment` and a `sound-style` still win over it. Code that draws an asset gets
  the colours its record names, their shades and a key that changes only when something it uses does. Saving the theme in development
  changes the open menus at once.
- **Two contracts for strategy games**, version 1: `contracts/strategy` (sides, orders, fighting, gathering, building, training, sight and
  winning) and `contracts/strategy-opponent` (a computer player for any module that follows the first). Their names, scripted player and checks are in
  `display-engine/contracts/strategy` and `display-engine/contracts/strategy-opponent`.
- The strategy kit's computer opponent now defends its buildings. Before, it did so only once the enemy had no buildings left.
- **The first-person contract**, version 1, in `contracts/first-person/SKILL.md`: what a first-person module must do, for a game that writes its
  own. Its names are in `display-engine/contracts/first-person` and its checks in `display-engine/contracts/first-person/checks`.
- **Contracts for making assets:** `model`, `sprite`, `portrait` and `icon`, all version 1. Each says what the code that makes such an asset must do,
  and its checks hold every asset of the game to it: the same record gives the same asset, its colours come from the theme, and it has the size,
  triangles, states and sockets that its brief asks for. `contract add icon --example` takes one with something to start from.
- **`makers` in `content.config.ts`** (`display-engine/makers`): functions that make a model, a sprite or a picture from a KDL record. `art:sync` and the
  development server write the models and sprites as files with their records, `art check` finds files that are out of date, and the review page shows all of them.
- **The review page** shows a sprite at the height that its brief gives, where it used the whole frame, and leaves room for a model's widest swing.
- A `brief` gains `triangles`, `sockets` and `facings`. Its `states` now count for a painted picture too, as the names of its views.
- A first-person enemy with a long-range weapon no longer stops behind a wall near its target. It comes until it sees it.
- A first-person game saved while walking and loaded with no key held no longer walks on by itself.
- `artgen-generate` is the only artgen package the engine still installs.

## 0.3.0

artgen 0.17.0, levels that generate the same in every browser, merges without conflicts in generated content, and the content folders
that 0.2.0 left out. It includes everything prepared as 0.2.1, which was not published.

### Install

A new game: `npx --package https://github.com/rstevenson1237/display_engine/releases/download/v0.3.0/create-display-game-0.3.0.tgz create-display-game my-game`.
A game on 0.2.0: `npx npm@11 install https://github.com/rstevenson1237/display_engine/releases/download/v0.3.0/display-engine-0.3.0.tgz`,
then follow the list below and run `npm run check`.

### When you update a game

- If the game has artgen's tools, move them too: `npx -y github:rstevenson1237/image_tools#artgen-dist-v0.17.0 update`.
- **If the game has recipes that load in the page (`bake="load"`), run `artgen export --recipes`, then `npm run art:sync`.** artgen's
  generation is now 2, and the page warns about an older bundle. Cached models and levels are made again once.
- **A kit made with an older artgen needs that new export.** The engine no longer stretches kit pieces to hide hairline gaps, because
  artgen now makes them fit. If posts flicker against walls, make the edit to the kit's `post` that artgen's 0.17.0 notes describe.
- **Run `npm run content:build` and commit the result.** `content.gen.json` loses its `hash` line. The way the hash is worked out does
  not change, so saves and replays of unchanged content still match. Branches made before the update conflict on that line once more:
  take either side and build again.
- If the game lists `AUDIO_CONTENT` or a `KIT_*_CONTENT` layer, its records arrive now: 0.2.0 read those layers as empty. Records the game
  wrote itself still win. Delete the ones that only stood in for the missing layers.
- `CompiledContent.hash` may now be absent. Code that read it from the file reads `content.hash` instead, on the loaded content.
- `NavGrid.cost` is a `Float32Array`, not a `Uint8Array`. Only code that names the array's type needs a change. Values are no
  longer rounded down or cut off at 255.

### What is new and changed

- **artgen 0.17.0** (from 0.16.0): `artgen-generate` 0.17.0, `artgen-mapgen` 0.16.0, `artgen-runtime` 1.6.0 and `soundgen` 0.1.0 as before.
- **Generated dungeons and terrain maps are the same in every browser** (#42), so replays and shared seeds cover them. A check compares
  20 of each in Node and Chromium.
- **Kit pieces meet exactly**, and posts no longer flicker against the walls beside them.
- **Branches that change unrelated content merge cleanly** (#43): the content hash, which every change rewrote, is worked out when
  the game loads instead of being kept in the committed file.
- **`display-engine/nav/grid`** (#41): `NavGrid`, `FlowField` and `FlowCache` with no other imports, for a game that keeps its own grid.
  `display-engine/nav` exports them as before.
- **Fractional path costs** (#41): a cell may cost 2.2. An open cell must cost at least 1.
- **The starter skill covers pixel-art games** (#46): sprites, whole pixels, and what covers what. A game already made can copy
  the section from the new starter's `SKILL.md`.

### What is fixed

- **Muting always takes effect**: a volume changed just as the last sound on its bus ended was lost, so the next sound played at the
  old volume.
- **`NOTICES.md` names Rapier**, with its Apache licence. Games with physics ship it, so copy the new file into yours.
- **The package holds the starter sounds and the kits' content** (#40): `content-audio`, `content-kit-common`, `content-kit-fps`,
  `content-kit-tps` and `content-kit-rts`. `content check` now warns when a listed layer's folder does not exist, and
  packing fails if a file is left out.
- **Links in the packaged documents open** (#45): those to design notes and findings go to GitHub, at this release's tag.
- **Sprites seen by a camera with no perspective face the right way**: an `art-sprite`'s facing no longer changes with where it
  stands on the screen under a `top-down-camera`, an `isometric-camera` or any rig with a `view-height`.

## 0.2.0

Generated sound and music, a page to listen to them, and artgen 0.16.0.

### Install

A new game: `npx --package https://github.com/rstevenson1237/display_engine/releases/download/v0.2.0/create-display-game-0.2.0.tgz create-display-game my-game`.
A game on 0.1.0: `npx npm@11 install https://github.com/rstevenson1237/display_engine/releases/download/v0.2.0/display-engine-0.2.0.tgz`,
then `npm run content:build` and `npm run check`.

### When you update a game

- Rename any kind, event or action of your own that is named `sound`, `sound-style`, `tune`, `intensity`,
  `intensity-requested` or `music-intensity`: the engine now uses these names.
- If the game has artgen's tools, move them too: `npx -y github:rstevenson1237/image_tools#artgen-dist-v0.16.0 update`.
- Remove any cast of your own worker to `WorkerLike` (#31). It is no longer needed.
- To use the listening page on a published site, add `"audio:review": "display-engine audio review"` to the game's scripts.

### What is new and changed

- **Sound playback** (E18): a level's sounds are rendered in a worker and cached before it starts; sounds follow their
  entity; an entity's `sounds` holds any number of event sounds and looping sources; `echo-zone` gives a place an `echo`.
  A game changes nothing to get the first two. A game with procgen may pass it, `audioPlugin({ ui, procgen })`, to share
  its workers. `weaponSounds` now follows the shooter.
- **Generated sound and music** (E19): `sound`, `sound-style` and `tune` records, made by the new `soundgen` 0.1.0 dependency
  while a level loads. A cue plays a sound with `sound=`, with variants that never repeat twice running; music plays a tune
  with `tune=`. The `music-intensity` rule action, or `audio.intensity(id)`, fades a tune's layers in and out without
  restarting it. `synth` cues and music files work as before. `defineKind` takes an optional `check`.
- **Listening page** (E20): `npm run dev` serves `/listen/`, where a person plays each `sound` and `tune`, compares it with the version
  last approved, and approves it or leaves a note. Answers are kept in `audio-approvals.json`, and `content check` warns about
  sounds nobody approved. `listen: true` in `content.config.ts` puts the page in the built site too; answers given there come
  as lines for `display-engine audio review <file>`. `contentPlugin` now returns a list of Vite plugins, which `plugins: [contentPlugin(config)]` takes as before.
- **artgen 0.16.0** (from 0.15.0): `artgen-generate` 0.16.0, `artgen-mapgen` 0.15.0, `artgen-runtime` 1.6.0 as before.
  Generated dungeons and models are the same; cached dungeons and terrain maps are made again once.
- **Fixed: a game's own worker compiles** (#31): the `worker` option of `procgenPlugin`, `audioPlugin` and
  `artgenPlugin` accepts `() => new Worker(...)` under strict TypeScript.

## 0.1.0

The first release: every phase of docs/PLAN.md, E0 to E17.

### Install

A new game: `npx --package https://github.com/rstevenson1237/display_engine/releases/download/v0.1.0/create-display-game-0.1.0.tgz create-display-game my-game`.
An existing repo: `npx npm@11 install https://github.com/rstevenson1237/display_engine/releases/download/v0.1.0/display-engine-0.1.0.tgz three@0.187.0`.

### What is in it

- **Core** (E1, E2): entities, components, systems, fixed ticks, commands, events, seeded random numbers, snapshots;
  content in KDL with schemas, layers, typed ids and content reload.
- **Drawing and art** (E3, E16): the three.js renderer, assets with placeholders, artgen packs and models, models
  generated from artgen recipes at load time, batches, palettes, particles and effects, stand-ins, shadow fitting,
  frame budgets.
- **Input and cameras** (E4): actions and axes in KDL, rebinding, first-person, third-person, top-down, isometric,
  strategy and free rigs.
- **Physics** (E5): Rapier (deterministic build), the engine's own character mover, camera collision.
- **Generation** (E7, E12): terrain, scatter and dungeons at load time in workers, with a cache; levels from artgen
  dungeon and terrain maps, glTF scenes and hand anchors; level rules.
- **Menus and flow** (E8), **sound** (E9), **navigation and AI** (E10).
- **Kits** (E11, E13, E14): first person (`kit-fps`), third person (`kit-tps`), strategy (`kit-rts`), on `kit-common`.
- **Saves and replays** (E15): save slots, migrations, replay bundles, the debug panel.
- **Packaging** (E17): compiled package with type declarations, the `display-engine` command (content, art,
  feedback), the `create-display-game` scaffold, reference pages, the feedback route.

### Known limits

- npm 10 (Node 22's) cannot install the dependency tree: add packages with `npx npm@11 install`. `npm ci` works.
- Hinged doors, stairs and tile variants from artgen kits are not built yet (docs/findings/artgen-upstream.md).
