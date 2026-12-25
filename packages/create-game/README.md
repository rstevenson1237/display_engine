# create-display-game

Makes a new game repo on [display-engine](https://github.com/rstevenson1237/display_engine).

```bash
npx --package https://github.com/rstevenson1237/display_engine/releases/download/v<version>/create-display-game-<version>.tgz create-display-game my-game
```

| Option | What it does |
|---|---|
| `--title "<title>"` | The game's title (default: from the folder name) |
| `--engine <npm spec>` | What package.json names for display-engine (default: the engine release file of the same version) |
| `--contract <name>` | Take one of the engine's contracts, such as `third-person`. May be repeated |
| `--example` | With `--contract`: start from the engine's example module |
| `--artgen` | Also run artgen's committed install |
| `--no-install` | Skip `npm install` and the first content build |
| `--no-git` | Skip `git init` and the first commit |

The design is docs/design/E17-packaging.md in the engine repo.
