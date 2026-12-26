# {{title}}

A browser game on [display-engine](https://github.com/rstevenson1237/display_engine) {{version}}: three.js drawing,
a fixed-tick simulation that runs the same in Node, and content in KDL. For how to add anything (a system, a prefab, a
level, a menu, a kit, art), load the `game-development` skill.

## Checks

Every change ends with all of these green, locally and in CI:

```bash
npm run check           # strict TypeScript
npm test                # the game played in Node, and its state hash repeats
npm run content:check   # every KDL file, the generated files, and the copies of the engine's contracts are current
```

`npm run dev` serves the game with content reload: save a `.kdl` file and the running game takes it. Let the checks
find mistakes instead of re-reading files. After a failure, re-run only what failed.

## Rules for game code

- Game state changes only inside fixed ticks, and only from commands, other state and the seeded random numbers
  (`world.random()`). Code in `src/sim/` uses no `Math.random`, `Date`, `performance`, timers or browser objects.
- Game logic is written as systems (`defineSystem`). There is no second way.
- Tuning numbers, asset names and player-facing text live in KDL under `content/`, never in TypeScript.
- Angles in `src/sim/`: use `sameSin`, `sameCos`, `sameAtan2`, `sameHypot`, `setYaw` and the other `same*` helpers from
  `display-engine/core`, never `Math.sin`, `Math.atan2`, `**` or three.js angle methods. They round differently in Node
  and the browser, and replays would differ.
- The page (`src/main.ts`, `src/controls.ts`) turns input into commands; it never changes the world itself.
- No binary asset is committed without a recipe that regenerates it. The exceptions are music files, and the approved copies in
  `approved-art/`, which the review page writes and the game never loads.
- A missing asset shows a placeholder and a warning. It never stops the game.

## Where things are

| Path | What it is |
|---|---|
| `content/` | Levels, prefabs, input, cameras, menus, text and the frame budget, in KDL |
| `src/sim/` | The game's components, commands and systems |
| `src/main.ts` | The page: engine set-up, menus, the test hook |
| `src/content.gen.*`, `content-reference.md`, `art.gen/` | Generated. Rebuild with `npm run content:build` or `npm run art:sync` |
| `node_modules/display-engine/docs/reference/` | Every engine entry point: what it exports, with signatures and doc comments |
| `node_modules/display-engine/docs/content-reference.md` | Every engine KDL record and component; this game's own are in `content-reference.md` |
| `contracts.json`, `.claude/skills/*-contract/` | The engine's contracts that this game follows (below), once it takes one |
| `feedback/` | Reports for the engine (below) |

## Contracts

For a large part such as third-person fighting, the engine has a contract: what the part must do, the names it shares with the rest,
and checks. The game writes the part itself. Before building such a part, run `npm run contract -- list`.

- Never edit a contract's text or its checks. `npm run content:check` reports an edited copy.
- When a rule is wrong for this game, put it under `exceptions` in `contracts.json` with the reason.
- **Send what you learn to the engine:** a fault that the checks missed, a rule that is unclear or wrong, or something good that other games
  may want. `npm run feedback -- "<short title>" --contract <name> --rule <rule>`.

## Engine problems

The engine is a dependency: never edit it under `node_modules`. When the cause of a problem is in the engine (a bug, a
missing feature you had to work round, a document that was wrong), run `npm run feedback -- "<short title>"`, fill in
the report it writes under `feedback/`, and give the person the issue link it prints. Work round it in the game in the
meantime and say so in the report. If the cause is in artgen's art or maps, say so in "Where the cause is".

## Conventions

- Exact dependency versions (`.npmrc` has `save-exact`). Updating the engine: change the release URL's version in
  `package.json`, install, and read the engine's `CHANGELOG.md`. A new engine release can bring a new artgen: move the
  game's artgen tools to the same version in the same change (the skill's "Update artgen" section).
- npm 10 (Node 22's) fails on this tree with "Cannot read properties of null (reading 'edgesOut')". Add or update
  packages with `npx npm@11 install`. `npm ci` with npm 10 works on the lockfile it writes.
- TypeScript imports name the file with its `.ts` extension.
- artgen's conventions: metres, y up, models face +z, animation states `idle`, `walk`, `attack`, `hurt`.
