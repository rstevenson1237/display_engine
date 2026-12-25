# artgen in games, and moving to a new artgen release

How artgen reaches a game made on display-engine, and the steps when image_tools releases a new artgen version. Nothing
updates by itself: a new artgen release changes nothing in the engine or in any game until someone follows these steps.

## How artgen gets into a game

| Part | Where it comes from | Fixed where |
|---|---|---|
| The library that makes 3D models: `artgen-generate` | A dependency of display-engine, by exact release URL (`.../releases/download/artgen-v<x>/<package>-<y>.tgz`). It is not bundled inside display-engine: npm installs it beside it. A game's own `package.json` does not list it | `packages/engine/package.json` |
| The tools: `tools/artgen/`, `art/`, artgen's skills and commands | artgen's committed install, run by `create-display-game --artgen` (or by hand later). The game commits the files | The `artgen-dist-v<x>` tag in `ARTGEN_DIST` (`packages/create-game/src/cli.ts`) and in the starter game's skill |

The map generators, the sprite player and the sound generator were artgen libraries until E24. They are now the engine's own code
(`display-engine/maps`, `/sprites` and `/soundgen`), so an artgen release does not change them.

A game without `--artgen` has the library but not the tools; `npm run art:sync` then only reads `public/assets`.

**Sound.** artgen's tools include the command `artgen soundgen` and the `sound-and-music` skill, which use artgen's own copy of the
sound generator. The engine makes a game's `sound` and `tune` records with its copy ([the E19 design](design/E19-generated-sound.md)).
Both give the same samples while their `GENERATION` is the same.

## Engine side

1. Change the `artgen-generate` URL in `packages/engine/package.json` to the new release, then `npx npm@11 install`. Set the version in
   `packages/engine/src/artgen/generate.test.ts` to match, and run `npm run reference:build`. If artgen changed its pack format, its
   map files or its sound generator, make the same change in `sprites`, `maps` or `soundgen`
   ([the E24 design](design/E24-maps-and-sound.md) section 5 says what else a changed map or sound needs).
2. Read artgen's CHANGELOG for format changes, and run every check (`npm run session -- checks`). `art:sync` and the
   artgen browser checks (`accept:artgen-load`, `accept:depths`) cover the export format and the library.
   Then compare what the old and new library generate from the same recipes, and write the result, with
   anything new the engine could use, in `docs/findings/artgen-v<x>.md`.
   If artgen's `GENERATION` changed, export the committed recipe bundles again: `examples/sandbox/public/assets/recipes`,
   `examples/depths/public/assets/recipes` and `packages/engine/src/artgen/fixtures`. The README in or above each says how. Then
   update the keys pinned in `generate.test.ts` and the cache name in `tests/accept/artgen-load.spec.ts`.
3. Update the `artgen-generate` row in `NOTICES.md`.
4. Change the `artgen-dist-v<x>` tag in `ARTGEN_DIST` (`packages/create-game/src/cli.ts`) and in the starter game's
   skill (`packages/create-game/template/_claude/skills/game-development/SKILL.md`).
   Read what changed in artgen's own skills too: a game made with `--artgen` gets them beside ours, so ours must not
   contradict them.
5. Check `docs/findings/artgen-upstream.md`: drop findings the release fixes, with their work-arounds.
6. Bump the engine version (`packages/engine/package.json`, `packages/create-game/package.json`, `core/version.ts`),
   add a CHANGELOG.md section that names the artgen version, and push the `v<version>` tag to release.

## Game side

1. Change the display-engine release URL's version in `package.json`, then `npx npm@11 install`. That brings the new
   artgen library, and the engine's maps, sprite player and sound generator.
2. If the game has artgen's tools: `npx -y github:rstevenson1237/image_tools#artgen-dist-v<new> update`. It replaces the
   files the game has not edited and keeps the ones it has (`--dry-run` shows the plan first). Use the artgen version
   the engine release names.
3. If the game has recipes that load in the page (`bake="load"`), export them again with `artgen export --recipes`. The page warns
   when a bundle is from another artgen generation.
4. `npm run art:sync`, then `npm run check`, `npm test` and `npm run content:check`.
5. Commit the lockfile, `tools/artgen/` and the regenerated `art.gen/` together.

## Move the tools and the engine together

The game's artgen tools write the export; the engine reads it. They are upgraded in different places,
so they can drift apart. If a new artgen release changes its export format and a game moves only one of them,
`art:sync` or the game's art can break. Move both in the same change, to the artgen version the engine release names.
