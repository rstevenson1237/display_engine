# E17. Package the engine for game repos

Status: built 2026-12-17 (sections 8 to 10).

The last engine phase (docs/PLAN.md section 10, E17). Until now the engine was only usable from inside this repo: its
package points at TypeScript sources, its tools scan `examples/`, and nothing was released. This phase makes it
something a new game repo installs and builds on.

**Builds** (PLAN.md): a `create-game` scaffold (Vite, the engine, the artgen install, a starter `content/` folder,
`CLAUDE.md`, a game-building skill and a deploy workflow), a release workflow that attaches the package file, a
changelog, generated reference pages, and the feedback route in section 9.1.

**Accept** (PLAN.md): in a clean container, the scaffold makes a new repo where `npm run dev` shows a walking
placeholder character, `npm run content:check` passes and `npm run art:sync` runs.

## 1. What was open, and what was decided

| Question | Decision | Why |
|---|---|---|
| Ship TypeScript sources or compiled JavaScript? | Compiled JavaScript with `.d.ts` files, in `dist/` | Node refuses to strip types under `node_modules`, so the content tools could not run from sources in a game repo. Compiled files also spare the game's `tsc` from checking the engine under the game's own settings |
| How is it compiled? | `tsc` with `rewriteRelativeImportExtensions` (TypeScript 5.7+) on `packages/engine/tsconfig.build.json` | No bundler: one file in, one file out, so every entry point and the worker keep their paths. The sources keep their `.ts` imports |
| Where does the package come from? | A `.tgz` attached to a GitHub release, installed by URL, as artgen's library packages are | PLAN.md section 4 item 7. No registry account is needed |
| How does a game run the content tools? | A `display-engine` command in the package (`bin`): `content check\|build`, `art check\|sync`, `feedback`, `version` | Game repos have no `examples/` folder; the command works on the game at the repo root |
| What does the scaffold build on? | Its own small game (a walker with a follow camera, menus, a HUD value), not a kit | Genre-neutral and small enough to read in one sitting. CLAUDE.md points at the kits and the example games for each genre |
| How is the scaffold run? | `create-display-game`, a second release file run with `npx --package <url> create-display-game <folder>` | `npm create` needs a registry; `npx --package` takes a URL |
| The artgen install | Optional: `--artgen` runs artgen's committed install at a fixed tag (`artgen-dist-v0.15.0`) | artgen's install is large (skills, CLI, MCP server) and its art direction has to be set by the person first. The game works with no art: the placeholder character is a capsule |
| Feedback route | `display-engine feedback "<title>"` writes a report under `feedback/` and prints a link to a prefilled issue form on the engine repo; the engine sends artgen findings to image_tools the same way, listed in `docs/findings/artgen-upstream.md` | Mirrors artgen's own route (`artgen upstream` writes a patch for the artgen repo), with files a session can write and a person can file |
| Reference pages | Generated from the doc comments of every entry point with the TypeScript compiler, into `docs/reference/`, checked by `npm run content:check` and shipped in the package | Sessions in a game repo read them under `node_modules/display-engine/docs/` |
| Version | 0.1.0 for the first release; the engine and the scaffold share one version | One release holds both files |

## 2. The release files

`npm run release:pack` (`tools/release/cli.ts`, `pack.ts`) writes `.release/` (ignored by git):

- `display-engine-<v>.tgz`: `dist/` (compiled modules and declarations), the content layers (`content/`,
  `content-audio/`, `content-kit-*`), `docs/reference/`, `docs/content-reference.md`, `docs/feedback.md`, a package
  README, `LICENSE`, `NOTICES.md` and `CHANGELOG.md`.
- `create-display-game-<v>.tgz`: `dist/cli.js` and `template/`.

### 2.1. The released package.json

`releasedEnginePackage` takes `packages/engine/package.json` and:

- maps every export `./x` → `./src/x.ts` to `{ types: ./dist/x.d.ts, default: ./dist/x.js }`, and adds
  `./package.json`;
- adds `bin: { display-engine: ./dist/content/dev/bin.js }`, `files`, `repository`, `bugs` and `homepage`;
- drops `private`;
- adds `vite` as an optional peer dependency at the repo's exact version (the Vite plugin's types name it).

Dependencies stay as they are, including artgen's release URLs, so a game installs the same artgen libraries.

### 2.2. One compile fix

`tsc` rewrites import specifiers but not `new URL('./worker.ts', import.meta.url)`. `rewriteWorkerUrls` turns such a
`.ts` into `.js` in the compiled files.

### 2.3. Release workflow and changelog

`.github/workflows/release.yml` runs on a pushed tag `v*` (publishing a release on GitHub's Releases page pushes
one; the run then attaches the files to that release), and by hand: as a dry run that keeps the files as a
workflow artifact, or with the `publish` input on, when it makes the tag itself (for sessions that cannot push tags):

1. `npm ci`, then the checks that need no browser (`check`, `test`, `content:check`, `lint:boundaries`).
2. Fails if the tag is not `v` plus the engine's version.
3. `npm run release:pack`, then the scaffold check (section 7) against the packed files.
4. `npm run release:notes -- <v> notes.md`, which takes the version's section of `CHANGELOG.md`.
5. `gh release create v<v> --notes-file notes.md .release/*.tgz`.

`CHANGELOG.md` at the repo root has one `## <version>` section per release. `ENGINE_VERSION` (core/version.ts),
`packages/engine/package.json` and `packages/create-game/package.json` must agree; a unit test checks it.

## 3. The `display-engine` command

`packages/engine/src/content/dev/bin.ts`. The content and art commands move out of the repo scripts into
`content/dev/commands.ts` (`contentCommand`, `artCommand`), which take the game folders. The repo scripts pass every
`examples/*` game and the engine's own content reference; the command passes the repo root's game and links the data
contract on GitHub in the game's `content-reference.md`.

### 3.1. Commands

| Command | What it does |
|---|---|
| `display-engine content check` | Compiles the game's content, prints errors, fails on stale generated files |
| `display-engine content build` | Writes `src/content.gen.json`, `src/content.gen.ts` and `content-reference.md` |
| `display-engine art sync` | Runs artgen's export when artgen is installed with a locked direction, then writes `art.gen/art.kdl` |
| `display-engine art check` | Fails when `art.gen/art.kdl` differs from what sync would write |
| `display-engine feedback "<title>"` | Section 5 |
| `display-engine version` | Prints the engine version |

### 3.2. artgen with no direction yet

A new artgen install has a draft `art/direction.json`, and `artgen export` refuses to run until a direction is locked.
`artgenState(gameDir)` reads it the way artgen does (`status: "draft"` and no `palette`). Until then `art sync` skips
the export, says why, and still writes the art layer from whatever the export folder holds.

### 3.3. Vite and the package

In a game repo the engine is a dependency under `node_modules`, which Vite pre-bundles. Pre-bundling breaks the
generation worker's `new URL(…, import.meta.url)` (the worker fails with "no message" and generation falls back to the
page). `contentPlugin` therefore adds `optimizeDeps.exclude: ['display-engine']` unless the game's own config
includes it. In this repo the engine is a linked workspace, which Vite never pre-bundles, so nothing changes here.

## 4. The scaffold

`packages/create-game/` (`create-display-game`), a workspace of its own. `src/cli.ts` uses only Node's modules.

```text
create-display-game <folder> [--title "<title>"] [--engine <npm spec>] [--artgen] [--no-install] [--no-git]
```

1. Copies `template/` into the folder, which must be missing or empty. A top-level `_x` becomes `.x` (npm leaves
   `.gitignore` and `.npmrc` out of packages, and this repo should not run the template's workflows or load its skill).
2. Fills `{{name}}`, `{{title}}`, `{{engine}}` and `{{version}}` in text files. `{{engine}}` is the release URL of
   the engine at the scaffold's own version unless `--engine` names another (checks pass `file:<tgz>`).
3. `npx -y npm@11 install` (npm 10 fails on this tree with "Cannot read properties of null (reading 'edgesOut')", as
   in this repo), then `npm run art:sync`, which writes the art layer and the generated content files.
4. With `--artgen`, `npx -y github:rstevenson1237/image_tools#artgen-dist-v0.15.0 init`.
5. `git init -b main`, `git add -A` and a first commit (staged only when git has no identity).

### 4.1. The template

| Path | What it is |
|---|---|
| `package.json` | `dev`, `build`, `preview`, `check` (tsc), `test` (vitest), `content:check`, `content:build`, `art:sync`, `feedback`. Exact versions, the same as this repo's |
| `content.config.ts` | `ENGINE_CONTENT`, `content`, `art.gen`; scene, physics, input, ui and the game's plugin; `art.exportDir` |
| `content/` | `game.kdl`, `input.kdl` (play and menu contexts), `cameras.kdl` (a follow rig), `budget.kdl`, `levels/start.kdl` (a walled yard), `prefabs/world.kdl`, `ui/` (flow, main, pause, settings, controls, a HUD label), `text/en.kdl` |
| `src/sim/game.ts` | `Walker` component, `walk` and `jump` commands, the `walk` system; counts metres walked |
| `src/controls.ts` | Input to commands, relative to the camera |
| `src/main.ts` | The page: menus on (off with `?loop=manual` unless `&menus=1`), the test hook, budgets and the replay panel behind `?debug=1`, content reload |
| `src/headless.ts`, `src/play.test.ts` | The game in Node: walks, jumps, and repeats to the same hash |
| `CLAUDE.md` | The rules from PLAN.md 11.3, the checks, where the reference is, how to report to the engine |
| `_claude/skills/game-development/SKILL.md` | How to add a system, a prefab, a level, a screen, a kit, art; where the example games are |
| `_github/workflows/ci.yml`, `deploy.yml` | The checks on every push; the game on GitHub Pages from `main` with `BASE_PATH=/<repo>/` |
| `feedback/README.md`, `public/assets/README.md`, `README.md`, `_gitignore`, `_npmrc` | |

## 5. The feedback route (PLAN.md 9.1)

**Game repo → engine.** `npm run feedback -- "<title>"` writes `feedback/<date>-<slug>.md` with the engine version,
the game, Node's version and headings that match the issue form `.github/ISSUE_TEMPLATE/game-feedback.yml`, and prints
`https://github.com/rstevenson1237/display_engine/issues/new?template=game-feedback.yml&title=…&version=…&game=…`. The
session fills the file in (with a replay bundle from `?debug=1` beside it when it can); the person opens the link.
The game's skill says when: a bug whose cause is in the engine, a missing feature worked round in the game, or a
document that was wrong.

**Engine → artgen.** `docs/feedback.md` says how the engine raises artgen findings: an issue on image_tools naming
the artgen version, asset or map, and what the engine saw. `docs/findings/artgen-upstream.md` lists the open ones.

## 6. Reference pages

`tools/reference/build.ts` reads every entry point in the engine's `exports` with the TypeScript compiler and writes
`docs/reference/<entry>.md` (`./kit-fps/sim` → `kit-fps-sim.md`) plus `README.md`, an index. Each page has the entry
file's leading comment and a table per kind (functions with signatures, classes, values, interfaces, types), each name
with the first paragraph of its doc comment. `npm run reference:build` writes them; `npm run content:check` fails when
they are stale.

## 7. Checks

| Check | What it proves |
|---|---|
| `tools/release/release.test.ts` | Export mapping, worker URL rewrite, changelog notes, versions agree, the packed files hold what a game needs |
| `packages/create-game/src/cli.test.ts` | Argument parsing, names, placeholders, `_x` paths; the template written to a temp folder compiles its content with the repo's engine and its versions match this repo's |
| `packages/engine/src/content/dev/feedback.test.ts` | Report text, file name and issue link |
| `tests/accept/scaffold.spec.ts` (`npm run accept:scaffold`) | The acceptance test of PLAN.md: packs both files, runs the packed scaffold into a temp folder with `--engine file:<tgz>`, which installs from npm; then `content:check`, `art:sync`, `check` and `test` pass in the new repo, and `npm run dev`'s page, opened from the main menu, walks the placeholder character with W |

## 8. What was built

- `npm run release:pack`: the engine compiled with `tsc` into `dist/` with declarations, its content layers, reference
  pages, feedback doc and licence files, packed as `display-engine-0.1.0.tgz`; the scaffold packed as
  `create-display-game-0.1.0.tgz`. Version 0.1.0 everywhere (engine, scaffold, `ENGINE_VERSION`, examples' dependency).
- The `display-engine` command (`content/dev/bin.ts`) over shared `contentCommand` and `artCommand`
  (`content/dev/commands.ts`); the repo's own scripts now call the same functions.
- `create-display-game` (`packages/create-game/`) and its template: a walled yard, a capsule walker with a follow
  camera, main and pause menus, settings, controls, a "Walked N m" HUD label, a Node play test, CLAUDE.md, the
  `game-development` skill, CI and Pages workflows. The boundary lint covers the template's `src/` as game code.
- `.github/workflows/release.yml`, `CHANGELOG.md` with the 0.1.0 section, `npm run release:notes`.
- `tools/reference/build.ts` and 31 pages in `docs/reference/`, checked by `content:check`.
- The feedback route: `display-engine feedback`, `.github/ISSUE_TEMPLATE/game-feedback.yml`, `docs/feedback.md`,
  `docs/findings/artgen-upstream.md` with the four open artgen findings.
- Checks: `tools/release/release.test.ts`, `packages/create-game/src/cli.test.ts`, `content/dev/feedback.test.ts`, and
  `npm run accept:scaffold`, which runs the packed scaffold into a temp folder (installing from npm, about 30 s here),
  runs `content:check`, `art:sync`, `check`, `test` and `build` there, and plays the dev server's page from the main
  menu: W walks the capsule more than 3.5 m, the HUD shows it, Escape pauses, and the page logs no warnings.

## 9. Where it differs from the design

- The scaffold runs `npm run art:sync` (which ends with the content build) rather than only the content build, so
  `art.gen/art.kdl` exists from the first commit and `art check` passes.
- A content-reference.md's link to the data contract is chosen by where the game is (`contractLinkOf`), not passed by
  the caller: the Vite plugin writes the same file and must agree with the command, or `content:check` finds it stale
  after `npm run dev`.
- The scaffold removes `npm_config_package` from the environment of what it starts: run by `npx --package <file>`, the
  inner `npx npm@11 install` otherwise looked for a command named `npm@11` in the scaffold's package.
- Found while testing: Vite pre-bundling breaks the generation worker when the engine is under `node_modules`. The
  content plugin now leaves the engine out of pre-bundling (section 3.3); a game with a terrain level was tried by
  hand both ways.

## 10. What was not done

- No release has been cut. Pushing the tag `v0.1.0` after this merges runs the release workflow; until then the URLs
  in the README, CHANGELOG and the scaffold's default `--engine` do not resolve.
- The scaffold check runs in CI's container and in this session's, not in a fresh one from nothing: it uses the
  machine's npm cache and Chromium. It does install every package from npm into an empty folder.
- `--artgen` was tried by hand (artgen 0.15.0 installs, and `art:sync` then skips the export until a direction is
  locked), but no check runs it: it downloads artgen's whole distribution from GitHub.
- No `update` command for the CLAUDE.md and skill a game was scaffolded with, as artgen has for its install. A game
  updating its engine reads the CHANGELOG and edits them by hand.
- The session-driven tool server of PLAN.md 9.2 is not built; the test hook and `session` tool cover playtesting.
- The reference pages are Markdown in the repo and the package, not part of the Pages site.
