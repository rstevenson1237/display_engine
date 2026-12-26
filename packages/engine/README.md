# display-engine

A three.js game engine for single-player desktop browser games: a fixed-tick simulation that runs the same in Node and
the browser, content in KDL, art from [artgen](https://github.com/rstevenson1237/image_tools), and contracts, with
example modules, for first-person, third-person and strategy games.

## Start a game

```bash
npx --package https://github.com/rstevenson1237/display_engine/releases/download/v<version>/create-display-game-<version>.tgz create-display-game my-game
cd my-game
npm run dev
```

The new repo has a walking starter game, its checks, CLAUDE.md, a game-building skill for Claude Code, and workflows
for CI and GitHub Pages.

## In this package

| Path | What it is |
|---|---|
| `dist/` | The engine, compiled, with type declarations. Import by entry point: `display-engine/core`, `display-engine/render`, `display-engine/kit-common`… |
| `contracts/` | What a module must do, for parts that a game may write itself, each with an example module. `display-engine contract list` |
| `docs/reference/` | One page per entry point: what it exports, with signatures and doc comments |
| `docs/content-reference.md` | Every KDL record and component the engine defines |
| `docs/contracts.md` | What belongs in a contract, and how a game's report changes one |
| `docs/feedback.md` | How a game repo reports engine problems |
| `docs/artgen-updates.md` | How artgen reaches a game, and how to move to a new artgen release |
| `content*/` | The engine's content layers (`ENGINE_CONTENT`, `AUDIO_CONTENT`, `KIT_*_CONTENT`) |
| `CHANGELOG.md` | What each release changed |

The `display-engine` command runs from a game's root: `content check|build`, `art check|sync`, `review <file>`,
`contract list|add|sync|check`, `feedback "<title>"`,
`version`.

Needs Node 22.18 or later. npm 10 cannot install the tree; use `npx npm@11 install` (then `npm ci` works).

MIT licence. Third-party licences are in `NOTICES.md`.
