---
name: game-development
description: How to build this display-engine game - add a system, prefab, level, menu, kit or art, keep the checks green, and report engine problems. Use for any change to the game.
---

# Building the game

The engine's reference is in `node_modules/display-engine/docs/`: `reference/<entry>.md` for each import path (what
it exports, with signatures) and `content-reference.md` for every KDL record and component. This game's own records
are in `content-reference.md` at the repo root. The engine repo's example games show each genre whole:
<https://github.com/rstevenson1237/display_engine/tree/v{{version}}/examples>.

## The loop

1. Change KDL under `content/` or code under `src/`.
2. `npm run content:build` after changing content or a component's fields, so `src/content.gen.ts` follows.
3. `npm run check`, `npm test`, `npm run content:check`. Re-run only what failed.
4. Look at it: `npm run dev`, or a browser check (below).

## Add game logic

Components, commands and events are defined with `defineComponent`, `defineCommand` and `defineEvent` from
`display-engine/core`, and listed in the game's plugin (`src/sim/game.ts`) with the systems that use them. A system
reads commands with `world.commands(Type)`, queries entities with `world.query(A, B)`, and raises events with
`world.emit`. Fields marked `.state()` are saved game state; the rest are set from KDL. A component `Walker` is
`walker` in KDL, and its field `jumpSpeed` is `jump-speed`.

- Systems run in stages: `before`, `step` (movement: set a `character-body`'s `move` and `jump`, never its
  `Transform`), `after` (react to what moved, read `Trigger` events from sensors).
- Random numbers come from `world.random()` and `world.stream(name)` only.
- What follows an event in a level is usually a rule in the level's KDL (`on "<event>" { spawn …; set …; load-level … }`),
  not code.
- The page sends commands from a client plugin's `frameStart` (see `src/controls.ts`); it never changes the world.
- After a change to rules, extend `src/play.test.ts`: play the change with commands in Node and keep the repeat test.

## Add things to the world

- A prefab in `content/prefabs/` is a list of components: `shape` (greybox), `art-model` (artgen model),
  `collider`, `rigid-body`, `character-body`, `light`, your own. Spawn it in a level with `spawn "<prefab>" { at x y z }`.
- For a low-poly look, `shape` takes `detail=` (sides), `shading=` and the kind `icosahedron`. Build a tree or a figure of several shapes as a
  `shape-form` record with `part`s, drawn by `shape "<kind>" form="<id>" batch=#true`, not as child entities: it is one drawing.
- A level in `content/levels/` has `environment`, `spawn`s, `generate "terrain"|"scatter"|"dungeon"` nodes (list
  `procgenContent` in `content.config.ts` and `procgenPlugin()` in the page), anchors and `on` rules.
  `content.game.startLevel` in `content/game.kdl` picks the first one.
- Cameras are records (`third-person-camera`, `first-person-camera`, `top-down-camera`…) used with
  `engine.cameras.use(id, { target })`.

## One theme for look and sound

The `theme` record in `content/ui/theme.kdl` colours the menus. It can also hold the rest of the game's look and sound:

```kdl
theme "default" background="#101418" accent="#7cc4a0" line="#14100e" {
    color "cloth" "#8c2f28"
    shade shadow="#1c1430" highlight="#ffe8b8"
    light background="#0c0a0e" {
        ambient "#8a8098" intensity=1.1
    }
    sound key="D" scale="minor"
}
```

Levels take from `light` what their `environment` leaves out. Sounds and tunes take `sound` when the game has no `sound-style "default"`. For an
asset that code draws, give its record `themeColor()` fields and draw it from `lookFor(…)` and `shades(…)` in `display-engine/theme`.
`game theme="<id>"` picks another theme. `npm run content:check` warns about menu colours with too little contrast.

## Menus, HUD and text

Screens, the HUD, settings, the theme and the flow are in `content/ui/`; every string is a text id in
`content/text/en.kdl`. Menus move with input actions in the `menu` context that the `flow` record names. The page fills
HUD values with `ui.values.set(name, value)` in a client plugin's `frameEnd`, listed before the ui plugin. Sound: list
`audioContent` and `AUDIO_CONTENT` in `content.config.ts` and `audioPlugin({ ui })` in the page. An entity's
`sounds { on "<event>" "<cue>"; loop "<cue>" }` plays cues on its events and loops others where it stands; an entity with
`echo-zone "cave" { size x y z }` makes that box echo. Cues that content names are rendered before the level starts.

Sounds and music can be generated, with no audio files. A `sound` record is made of blocks (`strike`, `scatter`, `scrape`,
`flow`, `tone`), and a cue plays it. A `tune` record has layers, and a `music` record plays it:

```kdl
sound-style "default" key="D" scale="minor"
sound "sword-hit" variants=6 {
    strike "metal" pitch=620 damp=0.75
}
cue "clash" bus="effects" volume=0.6 spatial=#true sound="sword-hit"
tune "battle" tempo=120 chords="i VI iv v" {
    layer "pad" instrument="pad" octave=3
    layer "drums" from="fight" instrument="drum" pattern="x..xx..x"
}
music "battle" tune="battle" fade=2
```

In a level's rules, `play-music "battle"` starts it, and `music-intensity "fight"` brings in the layers that join at `fight`
(`calm`, `explore` and `fight` come with `AUDIO_CONTENT`). `npm run content:check` finds mistakes. You cannot hear: ask the
person to listen.

They do that on the review page (below).

## Let a person review the assets

Whether an asset is good is the person's to say. `npm run dev` serves the review page at `/review/`. It shows every `model`, `sprite`, `sound` and `tune`
record and every picture the game paints in code, compares a changed one with the version last approved, and saves approvals and notes to
`art-approvals.json`, `audio-approvals.json` and `approved-art/`. Commit all three, never write an approval yourself, and read the notes that
`npm run content:check` prints. A person with no development server can use the published site's `review/` once `content.config.ts` has
`review: true`: they send you lines, which `npm run review -- <file>` saves.

Say what an asset must do before it is made:

```kdl
brief "guard" of="model" height=1.8 pixels=200 reads="A heavy guard: which way it faces is clear at once" {
    states "idle" "walk" "attack" "hurt"
}
```

`pixels` is how tall it usually is on a screen 1,080 pixels high. The page and `content:check` say what the asset lacks.

To show pictures that the game paints in code, name a module with `pictures: './src/pictures.ts'` in `content.config.ts`. It runs in Node, so it uses no
canvas:

```ts
import { definePictures } from 'display-engine/content/node';

export default definePictures((content) => [{ id: 'items/key', views: { default: { width, height, data } } }]);
```

`data` holds red, green, blue and alpha for each pixel. A picture in several styles has one view for each, under one approval.

## Make models, sprites, portraits and icons in code

Take the contract for what you need: `npm run contract -- add model --example` (or `sprite`, `portrait`, `icon`). Load the skill that it brings. You write a
maker, which is a function from a KDL record and the theme's colours to plain data, and list it in `content.config.ts`:

```ts
import { makers } from './src/makers.ts'; // every maker of the game, in one list
export default defineContentConfig({ /* … */ makers });
```

Then each asset is a record, with a `brief` that says what it must do. `npm run art:sync` writes models and sprites as files, which
`art-model` and `art-sprite` draw like any others, and `npm run dev` does it while you edit. Commit the files; never edit them. `npm test` holds every
asset to the contract, and the person judges how it looks on the review page.

## Build a part from a contract

`npm run contract -- list` shows the engine's contracts and what this game follows. To take one:

1. `npm run contract -- add third-person`. It writes the contract's text as a skill, a test that runs its checks, and an entry in
   `contracts.json`. Add `--example` to start from the engine's example module, or `--module <file>` to put the module elsewhere.
2. Load the new skill and write the module it describes. `npm test` fails until the module passes every check. How it works
   inside is yours to choose, and it may do more than the contract asks.
3. Plug it in (a maker of assets goes in `makers`, as above): its `content` in `content.config.ts`, its `plugin` in the page and in `src/headless.ts`, and its page half in
   `src/main.ts`. The rest of the game imports only `display-engine/contracts/<name>` and the module's one file, so that another
   module can take its place. The engine repo's `examples/arena` shows this for `third-person`.
4. Ask the person to play it. Passing the checks does not make it feel good.

**A rule that is wrong for this game:** put it in `contracts.json` with the reason, as in `"exceptions": { "E3": "Bosses fight as a pack" }`.
The test then expects that check to fail, and tells you when it no longer does. Report it too.

**After an engine update:** `npm run contract -- sync` copies the new texts and says which versions rose. `npm test` shows the rules that the
module no longer meets.

**Report what you learn,** with `npm run feedback -- "<short title>" --contract <name> --rule <rule>`. What is worth a report is in
`node_modules/display-engine/docs/contracts.md` section 3.

## First-person, third-person and strategy games

First-person, third-person and strategy play each have a contract, with an example module that the game copies and then owns. `first-person` is a
package of two, `fps-player` and `fps-enemy`, and a game may take either alone.
`npm run contract -- add first-person --example` (or `third-person`, or `strategy-opponent`, which takes `strategy` too, for a computer side). All of them
stand on `display-engine/kit-common`, which stays in the engine (health, damage, teams, weapons, doors, waves). Each has a content layer of
default keys, camera and names (`KIT_FPS_CONTENT`, `KIT_TPS_CONTENT`, `KIT_RTS_CONTENT` from `display-engine/content/node`). Copy the set-up from the
matching example game (`crypt` or `depths`, `arena`, `skirmish`): its `content.config.ts`, the plugin list in `src/main.ts`, and the player
prefab. The reference page of `contracts/<name>/sim` lists every component and command.

## Paths on your own grid

A level's agents find their way with `nav-grid` or `nav-mesh` (the `nav` reference page). A game that keeps its own grid, such as a
tile or hex game, can import `NavGrid`, `FlowField` and `FlowCache` alone from `display-engine/nav/grid`. A cell's cost may be a
fraction, and an open cell costs at least 1.

## Art

Without art, things are greybox shapes and the player is a capsule. For art, install artgen (once, from the repo root):
`npx -y github:rstevenson1237/image_tools#artgen-dist-v0.17.0 init`, commit what it adds, and follow its own skills to
set an art direction and make assets. `npm run art:sync` then exports into `public/assets` and writes `art.gen/art.kdl`;
use a model in a prefab with `art-model "<model>"` and animate it with `animator`. Models come from recipes, so nothing
binary is committed without a way to make it again.

## Pixel-art games

The engine draws artgen's sprites as well as its models, so a 2D game needs no painting code of its own. Make sprites with
artgen as above, and put one on an entity with `art-sprite "<sprite>"` in place of `art-model`; `animator` plays its states,
and a tile sprite covers a floor with `art-surface "<tile>" tile-size=<metres>`. `palette` records with `recolor` draw one
sprite in several colours.

**Whole, even pixels.** Set `profile="pixel"` in `content/game.kdl`. It draws 200 pixels high, enlarged with hard edges; for
another height, replace its record: `display "pixel" internal-height=240 max-pixel-ratio=1 antialias=#false`. Look
straight down with a rig that has no perspective, and give it a `view-height` of internal height / the pack's
`pixels-per-metre`, so that one texel is one pixel. At 200 high and 24 pixels a metre:

```kdl
top-down-camera "map" height=9 view-height=8.3333
```

A floor tile's `tile-size` is its width in pixels / `pixels-per-metre`. Half that `view-height` makes each texel two pixels. Values between give uneven pixels, and so does showing the canvas at
a size that is not a whole multiple of the internal height.

**What covers what.** From straight above, the higher entity covers the lower. Stand sprites above the floor (y 0.1), and
have a system raise each one a little by its row, `y = 0.1 + z * 0.01`, so that a character lower on the screen covers
the one behind. Two sprites at one height are drawn in the order they were made.

**Leave out `lit=#true` in this view.** A lit sprite takes the scene's lights, but it stands upright and turns to the camera:
from straight above it is edge-on and cannot be seen. In views from the side, lit sprites that overlap in one row cut
through each other: stand one a little nearer the camera. Plain sprites do not have this problem.

**When to paint your own.** Use artgen when the art is a set of sprites and tiles with fixed states. Paint in the game when
the pictures are made from the game's state (a character built from its equipment, say), and expect to write the drawing,
its tests and its release of textures yourself. The engine repo's sandbox example has a `pixels` level that shows this set-up.

## artgen's sound skill

artgen's tools (0.16.0 and later) bring a `sound-and-music` skill for their sound generator,
of which the engine has the same (`display-engine/soundgen`) and plays it from KDL as above. Use that skill to design sounds and to make WAV files to listen to. Then write its
JSON as KDL: each block is a child node named by its `kind`, and every other field keeps its name. A block's details depend on
its place among the blocks, and the engine puts them in the order `strike`, `scatter`, `scrape`, `flow`, `tone`: keep that
order in the JSON too, and the ids and style the same, so the game plays what the person heard. Skip the skill's "In the game"
section: the engine does all of it, and code that calls `soundgen` itself would miss the volume settings and captions.

## Update artgen

artgen comes in two parts, and neither updates by itself. The library that makes its 3D models (`artgen-generate`) is a
dependency of display-engine, pinned to an artgen release; its tools (`tools/artgen/`, `art/`,
its skills) are the committed install, if the game has one. Move both together, to the artgen version the engine's
CHANGELOG names, or the tools may write an export the engine can't read:

1. Change the display-engine release URL in `package.json` and run `npx npm@11 install` (the new library comes with it).
2. With artgen's tools installed: `npx -y github:rstevenson1237/image_tools#artgen-dist-v<new> update` (it keeps files
   the game edited; `--dry-run` shows the plan).
3. If the game has recipes that load in the page (`bake="load"`), run `artgen export --recipes`: a new artgen generation needs its
   own export, and the page warns when it has an old one.
4. `npm run art:sync`, then the checks. Commit the lockfile, `tools/artgen/` and `art.gen/` together.

Details: `node_modules/display-engine/docs/artgen-updates.md`.

## Browser checks

`src/main.ts` sets `globalThis.__engineTest = { ready, error, info, step }`. Open the page with `?loop=manual` to stop
the clock, wait for `ready`, then call `step(ticks)` and read `info` (level, tick, ui state, player). Add `&menus=1` to
start from the main menu, which every game should be played from at least once. In manual mode, step a tick between
key presses or the second press is lost. To add Playwright: `npx npm@11 install -D @playwright/test`, serve with
`npm run dev`, and launch Chromium with `--use-angle=swiftshader --enable-unsafe-swiftshader` where there is no GPU.

## Saves and replays

`?debug=1` shows the replay panel, which downloads a bundle (seed, content hash, commands). The engine repo replays one
with `npm run session -- replay <file>`. Generated levels are part of the promise: `dungeon` and `terrain-map` give the same level in
every browser and in Node. For save slots, see `display-engine/save` (`saveSlots`) and the example games.

## Report engine problems

When the cause is in the engine, not the game: `npm run feedback -- "<short title>"`, fill in the file it writes under
`feedback/` (what happened, what was expected, how to see it, where the cause is, the work-around), and give the person
the printed link. For a contract, add `--contract <name>`. Never edit `node_modules/display-engine`.
