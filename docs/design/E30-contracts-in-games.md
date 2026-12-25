# E30: contracts in game repositories

- **Purpose:** Let a game take a contract from the engine it installs, show which version it follows, and send what it learns back.
- **For:** The session that builds E30, and later sessions that add a contract.
- **Version:** 1, 2026-12-25. Status: built 2026-12-25 (sections 8 to 10).
- **Read first:** [the rules for contracts](../contracts.md), [the E23 design](E23-contract-trial.md) section 2, and [the E17 design](E17-packaging.md)
  sections 3 to 5 for the command, the starter and the feedback route that this extends.

## 1. What a game has once it takes a contract

`npm run contract -- add third-person` writes these. A game commits all of them.

| File | What it is | Who changes it |
|---|---|---|
| `.claude/skills/third-person-contract/SKILL.md` | The contract's text, copied from the installed engine | Only `contract sync` |
| `contracts.json` | The contracts taken: version, a hash of the copied text, the module, its test, and rules it does not meet | The command. The game writes `exceptions` |
| `src/third-person.contract.test.ts` | Runs the contract's checks in `npm test` | The game may |
| `src/third-person.ts` | The module, or one line that names it | The game |

The text is copied because a session finds skills in `.claude/skills/`, not under `node_modules`.

**Without a module, `npm test` fails.** Nothing stands in for it: a stand-in could be mistaken for a module that works. With
`--example`, the engine's example module is copied to `src/third-person/`, with `src/third-person.ts` and `src/third-person-view.ts` naming
it, and the checks pass at once.

`--module <file>` puts the module somewhere other than `src/<name>.ts`. The test goes beside it. Files that are already there are never
overwritten: a game that has its own module keeps it.

## 2. The command

| Command | What it does |
|---|---|
| `display-engine contract list` | Every contract in the installed engine, with its version, and what this game follows |
| `display-engine contract add <name> [--example] [--module <file>]` | Section 1 |
| `display-engine contract sync [--force]` | Copies the texts again after an engine update, and says which versions rose |
| `display-engine contract check` | Fails on the problems below. Part of the starter's `content:check`, so CI runs it |

`contract check` tells apart three reasons for a text that differs from the engine's, by the hash in `contracts.json`:

- **Edited by hand** (the copy does not match the hash). It names the report command, since a better rule belongs in the engine. `sync` refuses to
  overwrite the edit without `--force`.
- **Out of date** (the copy matches the hash, the engine's text differs). It asks for `sync`, and names both versions if the version rose.
- **Missing.** It asks for `sync`.

It also fails when the module's test is gone, when a contract is not in this engine, and for an exception with no reason or for a rule that the
contract does not have. Line endings do not count, since git may change them.

**The version in `contracts.json` is the one whose text the game has.** Whether the module meets it is for `npm test` to say, which always
runs the checks of the installed engine.

## 3. A rule that a game does not meet

[contracts.md](../contracts.md) section 2 lets a game disagree with a rule. It leaves the check failing by name and says why. A test run that is
always red hides new faults, so the reason goes in `contracts.json`:

```json
"exceptions": { "E3": "Bosses here fight as a pack of five" }
```

The test then expects E3 to fail, and fails if it passes, so an exception that is no longer needed shows up. `contract list` prints
exceptions, and a report about that contract includes them. Rules for the page (`V1` and on) have no check, so an exception there is only a note.

## 4. The report

`npm run feedback -- "Enemies block doorways" --contract third-person --rule E3` writes the report in the shape of
[contracts.md](../contracts.md) section 3, and links to an issue form of its own, `contract-feedback.yml`. The title starts with the contract's name. The
version, the rule and the game are filled in. A contract or rule that does not exist is refused.

## 5. What the engine holds for each contract

`packages/engine/contracts/<name>/contract.json`, beside `SKILL.md`:

```json
{
  "checks": "thirdPersonChecks",
  "module": { "type": "ThirdPersonSim", "export": "thirdPerson" },
  "view": { "type": "ThirdPersonView", "export": "thirdPersonView" },
  "example": {
    "source": "examples/arena/src/third-person",
    "module": { "file": "sim/index.ts", "export": "thirdPerson" },
    "view": { "file": "index.ts", "export": "thirdPersonView" }
  }
}
```

- `checks` is the export of `display-engine/contracts/<name>/checks`. `module` is what the checks run on; its type comes from
  `display-engine/contracts/<name>/sim`. `view` is the page half, from `display-engine/contracts/<name>`, and may be left out.
- The version, the name and the summary are read from `SKILL.md`, so nothing is written twice.
- `example.source` is a folder in this repository. **Packing copies it** to `contracts/<name>/example/` as TypeScript, without its tests, and turns
  imports that leave the folder into `display-engine/…` ones. So the example is always code that this repository tests, whether it
  is a kit in `packages/engine/src/` or a module of an example game.
- **A contract may build on another**, as a computer opponent does on a strategy module. `"needs": ["strategy"]` names it, and a game takes that one
  first. With `"call": true` in `example.module`, the example exports a function, and the game's file calls it with the modules that `needs` names:
  `export const opponent = rtsOpponent(strategy);`.
- The third-person example is the arena's module, not `kit-tps`: it was written from the contract, and Robert slightly preferred it.

## 6. The starter

`create-display-game my-game --contract third-person --example` takes contracts while making the game. `--contract` may be repeated, and `--example` applies to
all of them. With none, the starter prints the list at the end. Both need the engine installed, so `--contract` with `--no-install` is refused. The
starter's `CLAUDE.md` and skill say how to take a contract, build from it, disagree with it and report on it.

## 7. Checks

- Unit tests for each problem in section 2, for `add` that overwrites nothing, for the exceptions, for the report, and that every contract
  has a valid `contract.json` whose names exist.
- `accept:scaffold`, on a game made from the packed files: it takes third-person with one command, runs its checks in `npm test`, sees a
  hand-edited copy reported, and writes a report under the right contract. Every contract's example passes that game's type check and its checks.

## 8. What was built

Everything in sections 1 to 6. The command is `packages/engine/src/content/dev/contracts.ts`, the report is in `feedback.ts` beside it, and
packing the examples is `tools/release/examples.ts`. A game made from the packed files takes third-person with one command and passes all of its
checks. The same check adds every other contract that has an example, so later contracts are covered as they arrive.

## 9. Where it differs from the design

`needs` and `call` in section 5 were added while E29 was being written, for its opponent contract.

## 10. What was not done

- **The arena has no `contracts.json`.** It lives in this repository, beside the contract itself, so a copy of the text would only be one more
  file to keep in step.
- **Plugging the module into the page is left to the game's session.** The command prints no code for `content.config.ts` or `main.ts`,
  because games differ there. The starter's skill says what goes where, and points to the arena.
- **Contracts for making assets** (E27) may need another shape of `contract.json`, since their module is not a `Sim`. That phase decides.
- `wargame` and `crpg` get the commands with the release, in E31.
