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
- A level in `content/levels/` has `environment`, `spawn`s, `generate "terrain"|"scatter"|"dungeon"` nodes (list
  `procgenContent` in `content.config.ts` and `procgenPlugin()` in the page), anchors and `on` rules.
  `content.game.startLevel` in `content/game.kdl` picks the first one.
- Cameras are records (`third-person-camera`, `first-person-camera`, `top-down-camera`…) used with
  `engine.cameras.use(id, { target })`.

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

They do that on the listening page, which `npm run dev` serves at `/listen/`: it plays every `sound` and `tune`, compares a changed
one with the version last approved, and saves approvals and notes to `audio-approvals.json`. Commit that file, never write an
approval into it yourself, and read the notes that `npm run content:check` prints. A person with no development server can use
the published site's `listen/` once `content.config.ts` has `listen: true`: they send you lines, which
`npm run audio:review -- <file>` saves.

## Use a genre kit

The kits give a whole genre: `kit-fps` (first person: weapons, enemies, doors), `kit-tps` (third person: melee, target
lock, dodge), `kit-rts` (strategy: orders, economy, fog, an opponent), all on `kit-common` (health, damage, waves). Each
has a `sim` entry for `src/sim/` and a view entry for the page, and a content layer of defaults
(`KIT_FPS_CONTENT`, `KIT_TPS_CONTENT`, `KIT_RTS_CONTENT` from `display-engine/content/node`). Copy the set-up from the
matching example game (`crypt` or `depths`, `arena`, `skirmish`): its `content.config.ts`, the plugin list in
`src/main.ts`, and the player prefab. The kit's reference page lists every component and function.

## Art

Without art, things are greybox shapes and the player is a capsule. For art, install artgen (once, from the repo root):
`npx -y github:rstevenson1237/image_tools#artgen-dist-v0.16.0 init`, commit what it adds, and follow its own skills to
set an art direction and make assets. `npm run art:sync` then exports into `public/assets` and writes `art.gen/art.kdl`;
use a model in a prefab with `art-model "<model>"` and animate it with `animator`. Models come from recipes, so nothing
binary is committed without a way to make it again.

## artgen's sound skill

artgen's tools (0.16.0 and later) bring a `sound-and-music` skill for their `soundgen` library,
which the engine plays from KDL as above. Use that skill to design sounds and to make WAV files to listen to. Then write its
JSON as KDL: each block is a child node named by its `kind`, and every other field keeps its name. A block's details depend on
its place among the blocks, and the engine puts them in the order `strike`, `scatter`, `scrape`, `flow`, `tone`: keep that
order in the JSON too, and the ids and style the same, so the game plays what the person heard. Skip the skill's "In the game"
section: the engine does all of it, and code that calls `soundgen` itself would miss the volume settings and captions.

## Update artgen

artgen comes in two parts, and neither updates by itself. Its libraries (`artgen-runtime`, `artgen-mapgen`,
`artgen-generate`) are dependencies of display-engine, pinned to an artgen release; its tools (`tools/artgen/`, `art/`,
its skills) are the committed install, if the game has one. Move both together, to the artgen version the engine's
CHANGELOG names, or the tools may write an export the libraries can't read:

1. Change the display-engine release URL in `package.json` and run `npx npm@11 install` (the new libraries come with it).
2. With artgen's tools installed: `npx -y github:rstevenson1237/image_tools#artgen-dist-v<new> update` (it keeps files
   the game edited; `--dry-run` shows the plan).
3. `npm run art:sync`, then the checks. Commit the lockfile, `tools/artgen/` and `art.gen/` together.

Details: `node_modules/display-engine/docs/artgen-updates.md`.

## Browser checks

`src/main.ts` sets `globalThis.__engineTest = { ready, error, info, step }`. Open the page with `?loop=manual` to stop
the clock, wait for `ready`, then call `step(ticks)` and read `info` (level, tick, ui state, player). Add `&menus=1` to
start from the main menu, which every game should be played from at least once. In manual mode, step a tick between
key presses or the second press is lost. To add Playwright: `npx npm@11 install -D @playwright/test`, serve with
`npm run dev`, and launch Chromium with `--use-angle=swiftshader --enable-unsafe-swiftshader` where there is no GPU.

## Saves and replays

`?debug=1` shows the replay panel, which downloads a bundle (seed, content hash, commands). The engine repo replays one
with `npm run session -- replay <file>`. For save slots, see `display-engine/save` (`saveSlots`) and the example games.

## Report engine problems

When the cause is in the engine, not the game: `npm run feedback -- "<short title>"`, fill in the file it writes under
`feedback/` (what happened, what was expected, how to see it, where the cause is, the work-around), and give the person
the printed link. Never edit `node_modules/display-engine`.
