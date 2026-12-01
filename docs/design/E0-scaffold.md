# E0: the repo scaffold and its guard rails

- **Purpose:** Record what phase E0 built. E0 is a small phase, so it had no design step (PLAN.md 11.1). This note
  holds only the three closing parts.
- **Version:** 1, 2026-12-01. Status: built.

## What was built

| Part | Where |
|---|---|
| npm workspace with `packages/engine` (the `display-engine` package, entry point `display-engine/core`) and `examples/*` | `package.json`, `packages/engine/` |
| Strict TypeScript 5.9, Vite 6.4, Vitest 4.1, Playwright 1.63, three 0.187.0, all pinned to exact versions | `tsconfig.base.json`, `.npmrc` |
| The boundary lint: layers from PLAN.md 5.1, and the simulation-code rules from the data contract 4.11 (no clocks, timers, browser objects or `Math.random`; only maths classes from three.js; no module-level `let`/`var`) | `tools/boundaries/` |
| The smoke example: the section 3 scene, the artgen ghoul sprite and rigged warden model, drawn as one fixed frame | `examples/smoke/` |
| The Playwright harness: builds and serves an example, waits for its test hook, compares a stored picture | `tools/harness/`, `tests/accept/` |
| The session tool with `examples`, `screenshot` and `checks` | `tools/session/` |
| CI running all four checks on every pull request and on main | `.github/workflows/ci.yml` |
| MIT licence and the third-party notices | `LICENSE`, `NOTICES.md` |
| `CLAUDE.md` and the `engine-development` skill | `CLAUDE.md`, `.claude/skills/engine-development/` |

The accept for E0 holds: `npm run check`, `npm test`, `npm run lint:boundaries` and `npm run accept:smoke` pass.

## Where it differs from the plan

- **Fixture art is committed.** The smoke scene's art (about 520 KB) is copied from image_tools' billboard-crawler
  example, with a README naming its source and recipes. That keeps the check free of network access and of an artgen
  install. PLAN.md 10 already allows the billboard-crawler's assets as fixtures until E3.
- **The smoke example uses three.js and artgen-runtime directly**, because the engine's `render` and `artgen` modules
  arrive in E3. It is replaced or rebuilt on the engine then.
- **The boundary lint already carries the simulation-code rules** that E1 lists ("a rule check that bans clocks,
  `Math.random` and browser objects"). The data contract says the E0 lint enforces them, so they are here now. E1 can
  extend the list rather than build it.
- **The test hook** is a plain object, `globalThis.__engineTest`, that each example sets. The `debug` module's test hook
  in E3 should keep that shape or update `tools/harness/hook.ts`.
- **Tools run in Node directly**, using Node 22.18's type stripping, so no extra runner such as `tsx` is installed.

## What was not done

- Content checks, running a level for some ticks, replays and the benchmark in the session tool. Their phases add them
  (E2, E3, E15, E16).
- `npm run content:check`. E2 adds it.
- The stored picture was made here, in software drawing on Linux. If CI's Chromium draws it differently by more than
  1% of pixels, the picture is regenerated from CI's output.
- npm 10, which ships with Node 22, crashes when it resolves this workspace's dependencies from scratch. `npm ci` works.
  Adding a dependency needs `npx npm@11 install` (noted in CLAUDE.md).
