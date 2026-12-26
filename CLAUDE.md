# display-engine

A three.js game engine, built phase by phase from [docs/PLAN.md](docs/PLAN.md). Phases E0 to E20, E23 to E26, E28 to E30 and E32 are built. Before
changing a module, read its design note in docs/design/. New features get a phase of their own: add it to the plan, with a design
note, before writing code. For how to run a phase, add a module, add an example or add a browser check, load the
`engine-development` skill.

## Checks

Every change ends with all of these green, locally and in CI:

```bash
npm run check             # strict TypeScript, every package
npm test                  # unit and simulation tests in Node
npm run content:check     # every game's KDL content, and the generated files are current
npm run lint:boundaries   # layers and simulation-code rules
npm run accept            # browser checks in headless Chromium
npm run session -- checks # all of the above, one line each
```

Let the checks find mistakes instead of re-reading files. After a failure, re-run only what failed.

## Rules for all engine and game code (PLAN.md 11.3)

- Game state changes only inside fixed ticks, and only from commands, other state and the seeded random numbers.
- Game logic is written as systems. There is no second way.
- Tuning numbers, asset names and player-facing text live in KDL, never in TypeScript.
- No binary asset is committed without a recipe that regenerates it. The exceptions are music files, and the approved copies in
  `approved-art/`, which the review page writes and the game never loads.
- A feature moves from a kit into a shared module only when a second kit needs it.
- Every drawable and every loaded asset is released when its entity or level goes. Tests check for leaks.
- A missing asset shows a placeholder and a warning. It never stops the game.

## Contracts

A contract says what a module must do, and a game writes the module. [docs/contracts.md](docs/contracts.md) says what belongs in engine code, in a
contract or in a game, and how a game's report changes a contract.

## Layers (PLAN.md 5.1)

core → simulation → client → kits → games. A file imports only from its own layer or the ones before it.
Simulation code (`core`, `content`, `theme`, `scene`, `physics`, `nav`, `ai`, `procgen/gen`, `maps`, `soundgen`, `primitives`, and every `sim/` folder in a module, kit or
game) uses no `Math.random`, no inexact maths such as `Math.sin` or `**` (use `sameSin` and the others in `core`), `Date`, `performance`, timers or browser objects, takes only maths classes from three.js, and
keeps no module-level `let` or `var`. `npm run lint:boundaries` enforces both; its table is
`tools/boundaries/config.ts`.

## Conventions

- artgen's: metres, y up, models face +z, animation states `idle`, `walk`, `attack`, `hurt`.
- TypeScript imports name the file with its `.ts` extension. Tools under `tools/` run directly in Node 22.18+, which
  strips types, so they use only erasable TypeScript: no enums, namespaces or parameter properties.
- Dependency versions are exact (`.npmrc` has `save-exact`). Updating one is its own small task.
- Adding a dependency: npm 10 (Node 22's) fails on this workspace with "Cannot read properties of null (reading
  'edgesOut')". Use `npx npm@11 install <pkg>`. `npm ci` with npm 10 works on the lockfile it writes.
- One phase per session. No subagents or parallel runs.
- When a phase is done, its design note gains three closing parts: what was built, where it differs from the design,
  and what was not done.
