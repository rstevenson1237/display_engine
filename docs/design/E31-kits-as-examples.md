# E31: the kits leave the entry points, and the release

- **Purpose:** Finish the move to contracts. Games stop importing the genre kits and take their own copy of an example module instead. Then release 0.4.0.
- **For:** The session that builds E31, and anyone who adds an example module later.
- **Version:** 1, 2026-12-26. Status: built (sections 5 to 7). The release and the updates in `wargame` and `crpg` follow the merge.
- **Read first:** [the rules for contracts](../contracts.md) and [the E30 design](E30-contracts-in-games.md) section 5.

## 1. What changes for a game

`display-engine/kit-fps`, `kit-tps`, `kit-rts`, `kit-rts-opponent` and their `/sim` halves cannot be imported. `display-engine contract add <name> --example`
copies the module into the game, which owns it from then on. `kit-common`, `ai` and the `KIT_*_CONTENT` layers stay.

No game we know of imports a kit (checked 2026-12-25; `wargame` and `crpg` again 2026-12-26), so this is the cheapest time to do it.

## 2. How

The kits' source stays where it is. The crypt, the depths and the skirmish go on importing it by name, because a module that three games play on is
tested better than one that only has unit tests, and three copies would drift apart.

`tools/release/exports.ts` lists the folders that hold example modules. `publicExports` takes them out of the export map, and everything that a game sees uses
the result: the released `package.json`, the reference pages, and the imports of the copied examples. `tsconfig.build.json` leaves the same folders out of
the compiled package.

## 3. The third-person kit

Its contract's example is the arena's module, which Robert preferred. `kit-tps` loses its entry point here too. It stays as the second module that
the checks run on, and the broken copies that prove those checks are made from it. A contract that two different modules pass is less likely to
describe only one of them.

## 4. Checks

- A test fails when an example folder is in the released exports, or missing from the build's exclusions.
- `accept:scaffold` makes a game from the packed files, adds every contract with its example, and runs that game's checks.
- `wargame` and `crpg` pass their own checks on the packed files before the release.

## 5. What was built

Sections 1 to 4. The version is 0.4.0.

## 6. Where it differs from the design

The plan said that each kit's code stays as its contract's example. For the third-person contract, that is the arena's module (section 3).

## 7. What was not done

- The kits keep their folder names. The contracts require plugins named `kit-fps`, `kit-tps` and `kit-rts`, because other systems order
  themselves by those names, and changing them would raise every contract's version for no gain in play.
- The screenshot command, the second half of issue 44, is still only a design (pull request 50).
