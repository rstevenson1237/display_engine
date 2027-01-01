---
name: engine-development
description: How to build a phase of display-engine, add a module, example game or browser check, and keep the checks green. Use for any code change in this repo.
---

# Building display-engine

## Run a phase (PLAN.md 11.1)

Phases E0 to E20 and E23 to E33 are built. A fix or a small change needs no phase. A new feature does: give it the next number in PLAN.md section 10
and a design note first.

1. Read the phase in docs/PLAN.md section 10 and its design note in docs/design/, if any. Phases marked as designed
   start at the build step. Phases with an Opus design step get `docs/design/E<n>-<name>.md` first.
2. Build one sub-step at a time. Commit each time the checks pass.
3. Finish by adding three parts to the design note: what was built, where it differs from the design, what was not done.

## The checks (PLAN.md 11.2)

| Check | Command |
|---|---|
| Types | `npm run check` |
| Unit and simulation tests | `npm test` |
| Content | `npm run content:check` |
| Boundaries | `npm run lint:boundaries` |
| Browser acceptance | `npm run accept:<name>`, or `npm run accept` for all |
| Repeatability | part of `npm test`: same seed and commands give the same state hash |

`npm run session -- checks` runs them all and prints one line each.

## Add an engine module

1. Make `packages/engine/src/<module>/index.ts`.
2. Add the module to `ENGINE_AREAS` in `tools/boundaries/config.ts` with its layer from PLAN.md 5.1, and `sim: true`
   if simulation rules apply. Until you do, the lint fails with `unknown-module`.
3. Add an entry point to `exports` in `packages/engine/package.json`: `"./<module>": "./src/<module>/index.ts"`.
4. Put tests beside the code as `<file>.test.ts`. Test files may time themselves; the clock ban skips them.

Kits (`kit-common`, `kit-fps-player`, `kit-fps-enemy`, `kit-tps`, `kit-rts`) are already known to the lint: put the simulation half in
`<kit>/sim/` and the view half anywhere else in the kit.

## Add an example game

1. Make `examples/<name>/` with `package.json` (name `example-<name>`, private, exact versions), `index.html`,
   `vite.config.ts`, `tsconfig.json`, `content.config.ts` and `src/main.ts`. Copy `examples/sandbox` as a start.
2. Append `&& tsc -p examples/<name>` to the `check` script in the root `package.json`.
3. Import the engine by package name (`display-engine/core`), never by relative path. Put simulation code in
   `src/sim/`, where the simulation rules apply.
4. Set the test hook: `globalThis.__engineTest = { ready, error?, info }` (`tools/harness/hook.ts`). Set `ready`
   once the first frame is drawn, `error` if start-up fails, and put whatever checks need in `info`.
5. To draw, start the page with `createEngine` (`display-engine/render`) and the plugins `scenePlugin` and
   `artgenPlugin()`. In `content.config.ts`, list `ENGINE_CONTENT` as the first layer and `art.gen` as the last, and
   set `art.exportDir`. Put artgen's export (or fixture art with a README naming its source) in `public/assets`, then
   run `npm run art:sync`. For checks, run the page with `?loop=manual` and step it from the hook, as the sandbox does.
   See docs/design/E3-render-and-art.md.

## Read input and move cameras

From E4 (docs/design/E4-input-and-cameras.md). Write actions and axes in the game's `input.kdl` and list
`inputContent` (`display-engine/input`) in `content.config.ts`. In the page, list `inputPlugin()` before any plugin that
reads it. Game code turns input into commands in a client plugin's `client(engine).frameStart`, before the frame's
ticks; it never changes the world itself. Camera rigs are KDL records (`third-person-camera "follow" look="look"`) that
`engine.cameras.use(id, { target })` makes active; until then the game places `engine.camera` itself. Send
`engine.cameras.yaw` in commands for camera-relative movement. The sandbox's `cameras` level shows all of it.

## Physics and characters

From E5 (docs/design/E5-physics-and-character.md). Content configs list `physicsContent` (`display-engine/physics`);
the sim and the page take `await physicsPlugin()`, which loads Rapier first. A `collider` with no shape takes the
entity's `shape`; without a `rigid-body` it is fixed. Game systems move a `character-body` by setting its `move` and
`jump` in the `step` stage, never its `Transform`. Casts go through `physicsOf(world)` (`ray`, `sphereCast`,
`overlapSphere`). The physics plugin sets `engine.cameras.probe` itself. Leak checks read `physicsOf(world).bodies`.
The sandbox's `room` level shows all of it.

## The greybox slices

From E6 (docs/design/E6-greybox-slices.md, findings in docs/findings/E6.md). `examples/fps-slice`, `tps-slice` and
`rts-slice` are the smallest whole games: copy one to start a game of that genre. Each has `src/play.test.ts`, which
plays it in Node with the commands the page sends and checks the state hash repeats. Player intent that the rig owns
(aim) travels in the command. Goals are events from systems; what follows is an `on` rule in the level. A spawn with
`count`, `columns` and `spacing` lays out a grid. Under the pointer: `input.pointer`, then `engine.pointerRay(x, y)`;
the other way, `engine.screenPoint(p)`. `engine.loadLevel()` with no id loads the start level. Name content ids in
code through the lists in `content.gen.ts` (`ThirdPersonCameras.orbit`), so a wrong id fails `npm run check`.

## Generate worlds at load time

From E7 (docs/design/E7-generation.md). A level's `generate "terrain"`, `"scatter"` or `"dungeon"` node is run when
the level loads: content configs and Node tests list `procgenContent` (`display-engine/procgen/gen`), the page lists
`procgenPlugin()` (`display-engine/procgen`), which makes results in workers and caches them before the sim loads the
level. Write `seed=` to fix a world; leave it out to take it from the game seed. A new generator is
`defineGenerator(name, schema, { version, generate, place, publish })` in a `sim/` folder: `generate` is pure and
returns plain data and typed arrays; `place` makes entities; `publish` fills unsaved things such as `LevelAnchors`.
Bump `version` when its output changes. A game with its own generators gives `procgenPlugin({ worker })` an entry
that calls `serveGenerators` from `display-engine/procgen/serve`. `heightAt(world, x, z)` reads generated terrain.

Models from artgen recipes (E7 design note 9): write `art-model "<recipe>" bake="load"` (add `vary=#true` to pick a
variant from the entity's seed, `param "<name>" <value>` for an `open` parameter). The recipe bundle goes in the
export folder's `recipes/`; `npm run art:sync` writes the `model` record with its approved `variants`. The page passes
`artgenPlugin({ procgen })` to share the workers. Checks read `art.last.stats()` and `art.last.results()`; the sandbox's
`urns` level shows it.

## Menus, HUD, settings and the flow

From E8 (docs/design/E8-ui-and-flow.md). Content configs list `uiContent` (`display-engine/ui`); the page lists
`uiPlugin({ input })` after `inputPlugin()` and calls `await ui.boot()` instead of `engine.loadLevel()`. Screens, the
HUD, settings, the theme and the `flow` record are KDL in `content/ui/`; every string is a text id in `content/text/`.
Menus move with the actions the flow names (in a context that blocks play), never with key listeners of their own.
`engine.paused` stops ticks. Client code fills HUD values with `ui.values.set(name, value)` in `frameEnd`, listed before
the ui plugin, and reads settings with `ui.settings.get(id)`. A theme must pass `themeProblems`. The sandbox shows the
flow with `?ui=1` (on by default outside manual mode); `tests/accept/ui.spec.ts` drives it with the keyboard.

## The theme, and assets drawn from it

From E25 (docs/design/E25-theme-record.md). A game's one `theme` record holds the menu colours, named `color`s, `shade`, `line`, `light` and
`sound`; `game theme=` picks it, else `default`. An asset's record names colours with `themeColor()` fields, never values, and
`content:check` finds a name that any theme lacks. Give such a field a menu colour as its default, because defaults are not checked.
Draw an asset with a plain function of its record and `lookFor(kind.schema, record, themeOf(content))`, take its shades from
`shades(look, name)`, and put `assetKey(kind, record, look, version)` in its asset key and its approval. Never pass a maker the theme itself:
its key would miss what it used. A level's `environment` wins over the theme's `light` part by part (`theme=#false` takes none), and
`sound-style "default"` wins over its `sound`. The arena shows all of it: `content/theme.kdl`, `src/sim/banner.ts`, `src/banner-view.ts`.

## Sound and captions

From E9 (docs/design/E9-audio.md). Content configs list `audioContent` (`display-engine/audio`) and, for the starter
sounds, the `AUDIO_CONTENT` layer after `ENGINE_CONTENT`; sim tests list `audioContent` in `createSim`'s plugins. The
page lists `audioPlugin({ ui })` after the ui plugin. Cues are `cue` records of `synth` layers in `audio.kdl`; a game
replaces a starter cue by id, which is how it adds a `caption` text. The sim asks for sound only through events: a
`sound-on "<event>" cue=` component, or the `play-sound`, `play-music` and `stop-music` rule actions. Volume settings
are `effect="volume" bus=` (master, music, effects, interface); captions follow `effect="captions"`. Checks read
`audio.level(bus)` (a meter) and `audio.stats()`; `tests/accept/audio.spec.ts` shows both, and how to remove
`AudioContext` to check a page with no device. A silent source plays into every bus all the time, because a browser stops working
on a bus that nothing plays into, and a volume change made then was lost: a new bus needs it too.

From E18 (docs/design/E18-sound-playback.md). `engine.loadLevel` waits while workers render every cue and echo the level's
content names; the walk in `audio/names.ts` follows `t.ref` fields, so give a new field that holds a cue
`t.ref('cue')`, never `t.str()`. Pass `procgen` to `audioPlugin` to share its workers. A cue played before it was
rendered still plays, and is listed in `audio.stats().late`: a game's play-through check expects that list empty. An
entity's `sounds { on "<event>" "<cue>" field= at=; loop "<cue>" }` holds any number of event sounds and looping sources
(silent while paused, nearest first within the cue's `voices` and the settings' `loops`). `audio.play(cue, { entity })`
follows the entity. `echo-zone "<echo>" { size … }` on an entity makes a place echo (no size: the whole level); the
starter layer has the echoes `room`, `hall` and `cave`. `audio.sides(bus)` reads left and right. The sandbox's `sounds`
level shows all of it.

From E19 (docs/design/E19-generated-sound.md). `sound`, `tune` and `sound-style` records are made by the `soundgen` library,
and their fields are built from its `FIELDS`. A cue plays one with `sound="<id>"` in place of `synth` layers; music plays one
with `tune="<id>"`. `variants=6` on a `sound` makes six versions, and no version plays twice running. The library checks
each record in `content:check` (`E-VALUE`). A tune's layer with `from="<intensity>"` plays while the current intensity is
at or above that one's `level`; the `music-intensity "<id>"` rule action or `audio.intensity(id)` changes it, and it holds
across levels, so set it where a level starts its music. The starter layer has `calm`, `explore` and `fight`. Checks read
`audio.stats().tune` and `.intensity`. A kind may have a `check` of its own: the third argument of `defineKind`. The arena
shows all of it. You cannot hear: check with `checkSound` and `checkTune`, never say that a sound is good, and leave that to
Robert.

## Review of assets

From E26 (docs/design/E26-review-page.md; E20 for sound). Robert sees and hears every model, sprite, painted picture, sound and tune on the review page:
`/review/` under `npx vite` in any example, and `arena/review/` and `sandbox/review/` on the published site (`review: true` in a game's
`content.config.ts` builds it). Approvals and notes are in the game's `art-approvals.json` and `audio-approvals.json`, beside `content.config.ts`,
and the approved versions of art in `approved-art/`: never write an approval yourself, and never edit those files. When Robert sends lines that
start with `asset review:`, save them to a file unchanged and run `npm run review -- <file>`. `content:check` warns about assets that are not approved,
have changed or have a note; that is not a failure. A new example with assets of its own sets `review: true`.

Say what an asset must do in a `brief "<id>" of="<type>"` record: `reads=` (what must be clear at a glance), `height=`, `pixels=` (how tall it is
on a screen 1,080 pixels high), `states` and `level=`. The page shows the asset against it. Pictures that a game paints in code come from the module that `pictures`
names in `content.config.ts`, made with `definePictures` (`display-engine/content/node`); it runs in Node, and the sandbox has an example. A new type of asset
needs a key that changes with what a player gets, what an approval keeps to show it again, and a part of the page: see `review/art.ts` and `review/part.ts`.

## Navigation and AI

From E10 (docs/design/E10-navigation-and-ai.md). Content configs list `navContent` (`display-engine/nav`) and
`aiContent` (`display-engine/ai`); sims and pages take `await navPlugin()` (loads Recast) and `aiPlugin()`. A
`nav-grid` or `nav-mesh` component on an entity bakes its area from the level's fixed colliders and terrain on the next
tick; nothing baked is saved. Agents are `nav-agent "path"|"flow"|"mesh"`; send one with `setGoal(world, e, point)` or the
`nav-goal` rule action (`prefab=` orders a whole crowd); add `steering` for separation and crowd arrival. A
`nav-obstacle` blocks grid cells while it stands. State machines and behaviour trees are code: `defineMachine` and
`defineBehaviour` return systems for the game's plugin; `brain` and `behaviour` components pick them. `sight`,
`hearing` and `noticeable` raise `spotted`, `lost` and `heard`. Game code that keeps its
own grid imports `NavGrid` and `FlowField` from `display-engine/nav/grid`, which must import nothing else (a test checks).
Debug lines: `navOf(world).debug`, `aiOf(world).debug`.
The sandbox's `crowd` and `patrol` levels show all of it; `tests/accept/nav.spec.ts` checks them.

## First-person games and the kits

Since E31 (docs/design/E31-kits-as-examples.md) games get `kit-fps-player`, `kit-fps-enemy`, `kit-rts` and `kit-rts-opponent` only as copies, with `contract add --example`. The
example games here still import them by name, but `tools/release/exports.ts` keeps them out of the release. A new example module goes in
its list. `kit-tps` has no entry point at all: it is a second module that the third-person checks and their broken copies run on.

From E11 (docs/design/E11-first-person-kit.md). Kits have two entry points: game `sim/` code imports
`display-engine/kit-common/sim` and `display-engine/kit-fps-player/sim`; pages import `display-engine/kit-common` and
`display-engine/kit-fps-player`, which add the view half. Content configs list `kitCommonContent` and `...firstPerson.content`; sims
and pages list `kitCommon` then `...firstPerson.plugins` (after physics, nav and ai). Weapons are `weapon` records; anything fires with
`fireWeapon(world, shooter, from, dir)` and hurts with `damage(world, target, amount, source)`. `fps-player
camera="eyes"` takes its eye height from that rig. Enemies are `brain "fps-enemy"` plus `fps-enemy`, `sight`, `hearing`
and a nav agent. The page lists `fpsControls(input)`, `fpsHud(ui)` before the ui, `worldLabels({ ui })` after it,
`weaponSounds(audio)` and `weaponView()` (in the examples these come from the module, as `fpsPlayerView.controls(input)` and so on); something must call `controls.start()` once the level has its player.
`examples/crypt` is the whole game; its scripted player (`src/bot.ts`) and `headless.ts` show how a check plays and
replays a game. A player with `arsenal` carries more weapons (`switchWeapon`, `giveWeapon`; keys `weapon-1`.., `weapon-next`).

Each kit has a content layer of defaults: `KIT_FPS_CONTENT`, `KIT_TPS_CONTENT`, `KIT_RTS_CONTENT` (from
`display-engine/content/node`) hold the input contexts, the actions the kit's controls read, the menu actions and the
kit's rig, and English names for its actions (`action-<name>`). List it after `ENGINE_CONTENT` (and
`KIT_COMMON_CONTENT`) and replace records by id. A `language` is the one record that merges across layers: the game's
`language "en"` adds texts and rewords only the ids it names. Waves are kit-common: `wave` records (with `set`), `wave-gate` entities and a `waves` entity.

## Levels from maps and scenes

From E12 (docs/design/E12-levels-from-maps.md). `generate "dungeon" map="maps/x.dungeon.json" kit="<kit>"` builds a
first-person level from an artgen dungeon file (leave out `map` and give `seed`/`rooms` for one from a seed); the `kit`
record comes from `npm run art:sync` for a recipe that `can` `kit`, and walls, colliders, doors (`door-N`) and a nav
grid follow. `generate "terrain-map" map=… { tile "<class>" sprite=… }` builds terrain whose ground is drawn from the
map's tile grid. A `t.file()` path is read at build time from the content layers, then `public/assets`; a `scene
"<model>"` reads `models/<file>` and spawns each node that names a prefab (`@<prefab>` or `extras.prefab`). Builders
publish anchors (`entrance`, `far`, `room-N`, `door-N`); hand ones are `anchor "<name>" { at … }`. Move between levels
with the rule action `load-level "<id>" at="<anchor>"`; entities with `persist` go along. Content configs list
`KIT_COMMON_CONTENT` for the prefab library (`solid`, `trigger`, `exit`, `kit-door`…; a `door` with `swing=` turns on
its `hinge` away from its opener, and kit doors do; `double` map doors use the kit's double pieces). `FirstPersonBot` (`contracts/fps-player/sim`) walks a
level to an anchor for checks. `examples/depths` shows all of it. From artgen 0.16.0 a dungeon file may also hold open-air
rooms (`fill: "open"`: plain floor here, and `ceiling=#true` roofs them), `flooded` rooms and ship `hulls` (both ignored),
and `shaft-up`/`shaft-down` exits (anchors and `symbol` prefabs, as stairs are). No test covers these.

## Contracts

From E23 (docs/design/E23-contract-trial.md). A contract says what a module must do, so that a session can write it afresh: rules in
`packages/engine/contracts/<name>/SKILL.md`, shared names in `src/contracts/<name>/`, and one check for each numbered rule in its `checks/`. To change
a rule, change the text, its check and the broken copy in `teeth.test.ts` together, and raise the version if a module that passed may now
fail. State what, never how. `third-person` is the first; the arena plugs in a module of its own,
written from the contract, through `src/third-person.ts`.

From E28 and E33 (docs/design/E33-first-person-modules.md). `first-person` is a package: `modules` in its `contract.json` lists `fps-player` and `fps-enemy`, and
`join` names the function that makes its module from theirs. The crypt and the depths play on `kit-fps-player` and `kit-fps-enemy` through their
`src/first-person.ts`, which is the file that `contract add` writes. A module never names its neighbour, and its checks use a stand-in for it
(`fps-enemy/checks/stand-in.ts`); only the package's checks see both. The checks of all contracts share `src/contracts/checking.ts`, and their `teeth.test.ts` files
share `brokenKit` in `broken.testkit.ts`. When a broken copy no longer finds its text, the kit's line changed: update the copy, and see that it still
fails in the check's own words.

From E29 (docs/design/E29-strategy-contract.md): `strategy` and `strategy-opponent` (a computer player for any strategy module). The skirmish names
its modules in `src/strategy.ts` and runs both sets of checks in `src/contract.test.ts`. When a kit takes its names from a contract, first compare the game's state hash before and after.

From E30 (docs/design/E30-contracts-in-games.md). A game takes a contract with `display-engine contract add <name>` (`content/dev/contracts.ts`).
The command reads the front matter, the version line and the `- **S2**` rules of `SKILL.md`, so keep their form. `contract.json` beside it names
the exports and the example module. `example.source` is any module in this repo that passes the checks: packing copies it to
`contracts/<name>/example/` without its tests, and rewrites imports that leave its folder. `accept:scaffold` adds every contract's example to a new
game and runs its checks there, so a new contract is covered without a check of its own.

From E27 (docs/design/E27-asset-contracts.md). `model`, `sprite`, `portrait` and `icon` are contracts for makers: `defineModelMaker` and the others in
`display-engine/makers`, plain functions from a record and its look to plain data, listed as `makers` in `content.config.ts`. `npm run art:sync` writes
their models, packs and `art.gen/made.kdl`; never edit those. The shared rules (N, R, C) are checked in `src/contracts/assets.ts`, the rest in each
contract's `checks/`, and the broken assets are in the sandbox's `teeth.test.ts`. The checks run on a game's own records, so a new record is
checked with no new test. The sandbox's `src/makers/` holds the examples that games copy, and its `made` level draws them. A maker's `version` rises when
the same record gives another asset; a change to the file writer (`makers/glb.ts`, `makers/pack.ts`) needs `art:sync` in every game with makers, so say so in the changelog.

## Third-person games

From E13 (docs/design/E13-third-person-kit.md). Content configs list `kitCommonContent` and `kitTpsContent`; sims and
pages list `kitCommon` then `kitTps` (after physics, nav and ai). Fighters carry `melee attack="<melee-attack>"`; a
swing lasts the entity's model `attack` clip (divided by `animator rate`), or the record's `duration` without one, and
hits inside `hit-from`..`hit-to`. Start one with `meleeAttack(world, e, heading)`. The player is `tps-player
camera="<third-person-camera>"`; enemies are `brain "tps-enemy"` plus `tps-enemy` and a nav agent. The page lists
`tpsControls(input)` (moves, `attack`, `lock`, and the camera lock through `engine.cameras.lockOn`), `tpsHud(ui)`
before the ui and `worldLabels({ ui })` after it; call `controls.start()` once the level has its player. `TpsBot`
(`kit-tps/sim`) plays a fight for checks. `examples/arena` is the whole game; its page shows how to check the camera's
clearance every frame. `tps-dodge` gives a short guard (kit-common `health guard`); `tps-lock step=±1` moves a lock.

## Strategy games

From E14 (docs/design/E14-strategy-kit.md). Content configs list `kitCommonContent`, then the `content` of
the strategy module and of the opponent; sims and pages list `kitCommon`, then the `plugin` of each (after nav and ai; physics because kit-common
needs it). The kit's are `kitRtsModule` (`kit-rts/sim`) and `rtsOpponent(kitRtsModule)` (`kit-rts-opponent/sim`). A level holds an entity with
`rts-map` (and a `nav-grid` over it), one `rts-side "<team>" player=` per side (`ai="<rts-ai>"` for a computer side),
and units and buildings whose `team` names their side. Costs, times and hotkeys are `rts-type` records; producers list
`trains`, builders `builds`. Players send `rts-order`, `rts-build`, `rts-train`, `rts-cancel`; the opponent calls
the module's `order`, `place` and `train`, and code that asks about a match uses its `unit`, `building`, `stock` and `match`. Selection and control groups live in the page's `rtsControls`,
not the sim. The page lists `rtsControls(input)`, `rtsHud(ui, controls)` before the ui, then `rtsOverlay(controls)`,
`fogView(controls)` and `rtsMinimap(ui, controls)`; call `controls.start()` once the level has its sides. Fog is saved
sim state; only the view reads it. `examples/skirmish` is the whole game; its `battle` level is the fifty-a-side
performance scene.

## Saves and replays

From E15 (docs/design/E15-save-load-replay.md). A game example's `src/headless.ts` exports `HEADLESS` (`id`, `seed`,
`create()`: the page's sim plugins, no level). The page makes `saveSlots({ game: HEADLESS.id })` and
`replayPanel({ game: HEADLESS.id })`, lists both in `plugins`, passes `saves` to `uiPlugin`, and adds
`saveCheckHooks(engine, saves, panel)` to its test hook. Menu buttons `do="save"`/`do="load" target="<slot>"` need the
text ids `save-done`, `save-failed`, `load-failed`. `engine.recorder` restarts at every `engine.loadLevel` and
`engine.restore`; `?debug=1` shows the panel, which downloads a bundle; `npm run session -- replay <file>` plays it in
Node. A client part that holds entity ids clears them in `restored()`. When a component's saved shape changes, give it
`version` and a `migrate` step instead of breaking old saves. `tools/session/replay.test.ts` lists every game: add new
ones there.

## Effects, batches, palettes and budgets

From E16 (docs/design/E16-effects-and-performance.md). `shape … batch=#true` and `art-model … batch=#true` (static
models) draw every such entity in one `InstancedMesh` per geometry and material (`engine.batches`); hiding the
entity's root or its view object still hides it. A `palette` record lists key colours and rows; `recolor "<palette>"
row=` draws an entity's keys in that row (an empty row takes its kit-common `team`), sharing textures. `art-model
stand-in=<m>` draws the model as a baked billboard past that distance. Effects: content configs and sims list
`effectsContent` (`display-engine/effects/sim`), pages list `effectsPlugin()` (`display-engine/effects`, pass `sees`
for fog). `particles` and `effect` records; an entity's `effects { on "<event>" "<effect>" field= at=; always … }`
plays them; the `spawn-effect` action asks for one. Every game has a `budget` record (`content/budget.kdl`); pages list
`budgetOverlay()` (`display-engine/debug`, shown with `?debug=1`) and report `budget: budgets.state` in the hook;
`tests/accept/budgets.spec.ts` and `tools/session/budgets.test.ts` hold every game to it: add new games to both.
`engine.stats()` counts every pass of a frame (shadows and overlays too). Real speed: `examples/bench`, results in
`docs/metrics/`.

**Angles in simulation code:** `Math.sin`, `cos`, `atan2`, `exp`, `hypot` and the other inexact functions round
differently in Node and Chromium, so a browser recording can replay to another hash in Node. The boundary lint
(`sim-maths`) rejects them, `**`, and three.js methods that use them (`setFromAxisAngle`, `applyAxisAngle`,
`setFromEuler`, `slerp`, `angleTo`...). Use `sameSin`, `sameCos`, `sameTan`, `sameAtan2`, `sameHypot`, `wrapAngle`,
`setYaw`, `setAxisAngle`, `rotateAxisAngle` and `setEulerYXZ` from `display-engine/core`.

**Low-poly shapes and forms** (E32, docs/design/E32-low-poly-shapes.md): `shape` takes `detail`, `shading` and the kind `icosahedron`. A
`shape-form` record merges `part`s into one geometry with a colour per vertex, and `shape "<kind>" form="<id>"` draws it stretched to
`size`; `kind` is then only what colliders go by. Use a form, not child entities, for anything made of several shapes that do not move
apart. A palette reads a form's vertex colours because its material is marked `VERTEX_KEYS`. The sandbox's `forms` level shows all of it.

## Packaging and game repos

From E17 (docs/design/E17-packaging.md). `npm run release:pack` writes `.release/display-engine-<v>.tgz` (compiled
with `packages/engine/tsconfig.build.json`) and `create-display-game-<v>.tgz`; a `v<version>` tag runs
`.github/workflows/release.yml`, which needs a `## <version>` section in CHANGELOG.md. The engine version lives in
`packages/engine/package.json`, `packages/create-game/package.json` and `core/version.ts` (a test keeps them equal).
Content and art commands are `contentCommand`/`artCommand` in `content/dev/commands.ts`, shared by the repo scripts and
the `display-engine` bin. To publish: with the version raised and its CHANGELOG section merged, and Robert's yes, run `release.yml` on
`main` with `publish` on. The starter game is `packages/create-game/template/` (top-level `_x` becomes `.x`;
placeholders `{{name}}`, `{{title}}`, `{{engine}}`, `{{version}}`); `npm run accept:scaffold` packs, scaffolds from npm
and plays it. A new or changed doc comment on an export changes `docs/reference/`: run `npm run reference:build`.
Packing fails if npm leaves out a staged file or a shipped document links to a path that does not exist, and turns paths to
files that are not shipped (`docs/design/…`) into GitHub addresses at the release's tag.

artgen updates (docs/artgen-updates.md): nothing picks up a new artgen release. `artgen-generate`, the one artgen library left, is
pinned by URL in `packages/engine/package.json`; the scaffold's `--artgen` install is pinned by `ARTGEN_DIST` (create-game `cli.ts`) and
the starter skill. Move all of them, NOTICES.md and the artgen findings together, then release a new engine version
whose CHANGELOG names the artgen version, so games can move their tools and the engine in one step. When artgen's `GENERATION` changes, every committed recipe bundle needs a new export: the
sandbox's, the depths' and the test fixtures' (each folder's README says how). The engine is on artgen 0.17.0;
docs/findings/artgen-v0.17.0.md says what that release holds. Its generated maps are the same in every browser, and its kit
pieces fill their cell exactly, so the kit view draws them unscaled.

## Maps, the sound generator and the sprite player

From E24 (docs/design/E24-maps-and-sound.md). `maps` (terrain, dungeon, tiles), `soundgen` and `sprites` were artgen's libraries and are
now engine code; change them here. The same seed or record must give the same result to the bit: `maps/digests.json`, `soundgen/keys.json`
and `soundgen/bench/hashes.json` hold them to it in Node, and `npm run accept:maps` in Chromium. Never write those files again to make a
test pass. A change meant to alter maps raises `MAPGEN_VERSION`; one meant to alter samples raises `GENERATION`; section 5 has the
steps. `maps` keeps its own random numbers and exact maths in `primitives`: do not swap in `core`'s. A file there that needs a banned name is
listed in `SIM_EXCEPTIONS` (`tools/boundaries/config.ts`) with its reason. Settlement maps are made in image_tools; `settlementTiles`
must not be called in simulation code.

## Add a browser check

1. Write `tests/accept/<name>.spec.ts`. Import `test`, `expect` and `waitForHook` from `./fixtures.ts` and pick the
   example with `test.use({ exampleName: '<example>' })`. The fixture builds the example, serves it and closes it.
2. Add `"accept:<name>": "playwright test --trace off tests/accept/<name>.spec.ts"` to the root `package.json`.
3. Step the page with `stepHook(page, ticks)` and turn a camera with `mouseLook(page, dx, dy)`, both from
   `./fixtures.ts`. Playwright's own mouse is for clicks and pointer positions: its first move on a page jumps from
   the corner, and it cannot turn past the window's edge.
4. For a stored picture, use `toHaveScreenshot('<picture>.png')` on the canvas. Draw a fixed frame: no clock, no
   animation loop, fixed animation steps. Create or update the picture with
   `npx playwright test --trace off --update-snapshots=all tests/accept/<name>.spec.ts`, then look at it before committing.
   Pictures live in `tests/accept/__screenshots__/`.
5. Run it in one process with the specs before it in the alphabet, as CI does, before trusting a pass. Three faults only showed there:
   - Vite's `build()` sets `NODE_ENV=production` for the whole process, and a later `npm install` then leaves out development packages.
     Put the old value back.
   - Close a Vite server with its own `close()`. `httpServer.close()` waits for every connection a browser keeps open.
   - Sound runs on the audio clock, not on real time. Wait with `audioTime` in `audio.spec.ts`, not `waitForTimeout`.
6. A check that fails now and then has a cause. Find it before running it again: the volume check's was a bug in the engine.

Drawing in this environment and in CI is WebGL 2 in software (SwiftShader). The launch flags are in
`tools/harness/browser.ts`. Real graphics speed is measured only by the benchmark page (`examples/bench`, `npm run session -- bench`) on real
hardware; results go in `docs/metrics/`.

## The session tool

`npm run session -- help`. Its commands are `examples`, `screenshot <example>` (saves `.session/<example>.png` and prints the hook's
`info` as JSON), `content`, `replay <bundle.json>`, `bench` and `checks`. Add a command in `tools/session/args.ts` and `cli.ts`.

## Mistakes to avoid

- Changing game state outside a fixed tick, or from a drawing, sound or 2D-layer callback.
- Putting a number, asset name or player-facing string in TypeScript when it belongs in KDL.
- Silencing the boundary lint by moving code into a lower layer. Move the shared part up instead.
- Adding a binary asset with no recipe (`approved-art/`, which the review page writes, is no such asset). Fixture art copied from image_tools names its source in a README beside it.
