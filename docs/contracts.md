# Contracts: how the engine manages them and games refine them

- **Purpose:** Say what belongs in a contract, what belongs in the engine's code and what stays in a game, and how a game's experience
  changes that.
- **For:** The sessions that build games on the engine, and the engine's own.
- **Read with it:** [the feedback route](feedback.md). The first contract is
  `packages/engine/contracts/third-person/SKILL.md`, and [its trial](design/E23-contract-trial.md) says why there are contracts at all.

Robert's aim, 2026-12-25: every project refines the skills and contracts that the engine provides, and the engine manages the contracts and
decides what is specific to one game and what is general enough to keep.

## 1. Three homes

| Home | What goes there | Examples |
|---|---|---|
| Engine code | What must be exactly the same everywhere, or whose faults are hard to see | Ticks, content, saves, drawing, physics, maps, sound, `kit-common`, `ai` |
| A contract | What every game of a kind needs, and each may write in its own way | Third-person fighting, a strategy game's opponent, making a model |
| The game | Everything else | Its rules, levels and numbers, and its modules written from contracts |

`kit-common` and `ai` stay code. Contracts work together only because they share the same `health`, teams, damage and events, so
those must not differ between games.

### Modules and packages

A contract covers one part that makes sense alone, such as first-person enemies. A **package** lists the contracts that make up a whole kind of game, and has
only the checks that need all of them. `first-person` is the first: it takes `fps-player` and `fps-enemy`, and a game may take either alone.

- **Each module has its own version, text and checks.** A stricter rule for enemies does not touch a game that has only the player.
- **A module does not import or name its neighbour,** and its checks use a plain stand-in for it. If that cannot be done, the two are one contract.
- **Where two modules meet, the engine holds what they share:** health, teams, noises, shots and events. The texts say which side does what, so that nothing is
  done twice or not at all.

## 2. Who changes what

- **The engine owns every contract.** Its text, names and checks are changed only in this repository.
- **A game owns its module.** It takes the contract as released, never edits it, and may do more than it asks.
- **A game that does not agree with a rule** leaves that check failing by name, with the reason under `exceptions` in its `contracts.json`, and reports it. It
  does not change the check. Its tests then expect that check to fail.

### In a game

| Command | What it does |
|---|---|
| `npm run contract -- list` | The engine's contracts, and what this game follows |
| `npm run contract -- add <name>` | Copies the text to `.claude/skills/`, adds the test that runs the checks, and records the version. A package takes its modules, and a contract takes what it builds on. `--example` also copies a module to start from |
| `npm run contract -- sync` | Copies the texts again after an engine update |
| `npm run content:check` | Fails when a copy was edited by hand or is behind the engine |

The contracts for assets (`model`, `sprite`, `portrait` and `icon`) are for code that makes art from a record and the theme. Their checks run on every asset
that the game has, so they go on checking each time a record is added. The rest of this document holds for them too.

A game made before these commands calls `npx display-engine contract …`, and adds `display-engine contract check` to its `content:check` script.

## 3. How a game reports back

A game's session sends a report when it finds one of these: `npm run feedback -- "<title>" --contract <name> --rule <rule>`
([feedback.md](feedback.md)). The title then starts with the contract's name.

| What it found | What the report holds |
|---|---|
| A fault that every check missed | The rule it breaks or the rule that is missing, and a check that fails, if it can write one |
| A rule that is unclear or silent | The question, and what the module chose |
| A rule that is wrong for this game | Why, and what the game does instead |
| Something it built beyond the contract that others may want | What it does, and how it played |
| A fact that cost time | The fact, without the method |

## 4. How the engine decides

Take the first line that fits:

1. **It must match exactly between games, or its faults are hard to see:** engine code.
2. **Every game of the kind needs it, or two modules must agree on it:** a rule in the contract, with a check, and a broken copy that proves the
   check works.
3. **Games may reasonably differ:** the contract says that the choice is the module's, so the next builder does not have to ask.
4. **It cost time and is true of any version:** a line under "Facts that have cost time".
5. **Anything else:** it stays in the game. The answer on the issue says so and why.

A second game that wants the same thing is the strongest reason to move it up a line. One game's wish is not enough for lines 1 and 2,
unless it is a fault. When two games want opposite things, line 3 applies.

## 5. Versions

A contract's version is one whole number.

- It **rises** when a module that passed may now fail: a new rule, a stricter check, a changed name.
- It **stays** when the text gets clearer, a fact is added or a choice is left to the module.
- The changelog names each contract that rose, the rules that changed and the issue that asked for it.

A game follows the version in the engine release it installs. After an update, `contract sync` brings the new
text and says which versions rose, and the game's own `npm test` shows which rules its module no longer meets.
