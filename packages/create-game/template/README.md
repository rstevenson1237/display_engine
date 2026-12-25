# {{title}}

A browser game on [display-engine](https://github.com/rstevenson1237/display_engine) {{version}}.

Needs Node 22.18 or later.

```bash
npm ci
npm run dev        # the game at http://localhost:5173 with content reload
```

| Command | What it does |
|---|---|
| `npm run dev` | Serves the game; saving a `.kdl` file updates the running game |
| `npm run build` | Builds the game into `dist/` |
| `npm run check` | Type checks under strict TypeScript |
| `npm test` | Plays the game in Node and checks it repeats |
| `npm run content:check` | Checks every KDL file, that the generated files are current, and the copies of the engine's contracts |
| `npm run content:build` | Writes the generated content files |
| `npm run art:sync` | Runs artgen's export (when installed) and writes the generated art layer |
| `npm run audio:review -- <file>` | Saves the answers copied from a published listening page (`npm run dev` has the page at `/listen/`) |
| `npm run contract -- list` | Lists the engine's contracts and the ones this game follows; `add <name>` takes one |
| `npm run feedback -- "<title>"` | Writes a report for the engine and prints the issue link; add `--contract <name>` for one on a contract |

Add `?debug=1` to the address for the frame budget and the replay panel.

## Publishing

`.github/workflows/deploy.yml` publishes the game from `main` to GitHub Pages once Settings > Pages > Source is set to
"GitHub Actions". `.github/workflows/ci.yml` runs the checks on every push and pull request.
