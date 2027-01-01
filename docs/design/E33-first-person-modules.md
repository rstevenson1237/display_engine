# E33: the first-person contract in modules

- **Purpose:** Say how a contract becomes a package of smaller contracts, and how the first-person one splits into a player and an enemy.
- **For:** The session that builds E33, and the one that splits another contract the same way.
- **Version:** 1, 2027-01-01. Status: built and tried (sections 7 to 9).
- **Read first:** [the E28 design](E28-first-person-contract.md), [the E30 design](E30-contracts-in-games.md) for the commands, and
  [contracts.md](../contracts.md). The proposal is [issue 85](https://github.com/rstevenson1237/display_engine/issues/85).

Robert's aim, 2027-01-01: a game takes a whole package, or picks the modules it wants. First-person is the trial. Third-person and strategy follow only if
it works.

## 1. A module and a package

A **module** is a contract as it was: its own text, version, names, checks and example. Nothing about it says that it came from a package.

A **package** is a contract whose manifest lists `modules`. Its text says what they are together, its checks test only what needs all of them, and the
code that joins them is the engine's. So a game writes nothing for a package but its modules.

| Contract | What it holds | Rules |
|---|---|---|
| `fps-player` | Walking, jumping, shooting, switching weapons, using doors, and the page half | N, P, A, U, R, W, V |
| `fps-enemy` | Sees, hears, hunts, shoots. No page half | N, E, R |
| `first-person` | Both, and the fight between them | W |

## 2. The joints

Each thing that one half knew of the other, and what it becomes:

| Joint | Now |
|---|---|
| One plugin named `kit-fps` | Two, named `fps-player` and `fps-enemy`. A package holds lists of plugins, not one that hides its parts |
| The player's half made the noise of every shot | Each module makes the noise of its own entities' shots (A3, E10) |
| The HUD counted `FpsEnemy` | It counts the living entities that have a `brain` and are hostile to the player |
| The scripted player shot at `FpsEnemy` | It shoots at any living hostile with `health` that it sees. It belongs to `fps-player`, and works with any enemies |

The enemy's half knew nothing of the player's: it hunts any hostile that is `noticeable`. So `fps-enemy` can be taken by a third-person game for its archers.

`FirstPersonSim` becomes `{ player, enemy, content, plugins }`, made by `firstPersonOf(player, enemy)`. The last two are lists, enemy first, so that the
systems run in the order they ran in before.

## 3. Checks without the other module

The checks of `fps-player` use targets that stand still. The checks of `fps-enemy` use a **stand-in**: a plain body in the checks' own code that walks and fires
on commands of its own. Neither imports the other module, or its names.

The package has one check, the old W1: the scripted player crosses two rooms with three enemies and a door.

One rule gets stricter. An enemy whose target is *removed* stands, as it does for a target that died (E8). A removed target was what the checks of two
contracts missed ([issue 70](https://github.com/rstevenson1237/display_engine/issues/70)).

## 4. The commands

- `contract add first-person` takes each module that the game has not taken, and then the package. It writes `src/first-person.ts`, which joins them.
- `contract add fps-enemy` takes that one. A contract in its `needs` is now taken with it, and no longer refused.
- `--example` goes for everything that is taken. `--module` names the file of the contract that was asked for.
- Nothing is written when any file of any of them is in the way.
- `contract list` says which modules a package holds.

## 5. The example modules

`kit-fps` becomes `kit-fps-player` and `kit-fps-enemy`, since an example is a folder that a game copies whole. The crypt and the depths get the
three files that the commands would write.

## 6. How we know it works

- Each kit passes the checks of its module. A broken copy fails for each rule, in that check's own words.
- The two games play to the same state hash as before, with their scripted players:

| Game | Tick | Hash |
|---|---|---|
| crypt | 500 | `1b5fe121e3f0249f` |
| crypt | 1000 | `4bd3ae5c7492dfa9` |
| crypt | 2500 | `9b4d00caa8012098` |
| depths | 900 | `f786f504e8808c1b` |
| depths | 3000 | `bc714cf6c7544045` |
| depths | 9000 | `fbb5cc8b27062b7d` |

- **A fresh build of each half,** by a session that has read only that module's text and the engine's documents, passes its checks and then W1 together. This is
  the trial that E28 left out ([issue 73](https://github.com/rstevenson1237/display_engine/issues/73)). Its questions show where the text is silent.
- **If the halves have to know more of each other than their texts say,** the split stops here.

## 7. What was built

Sections 1 to 5. `fps-player` has 16 checked rules and eight for the page, `fps-enemy` has 15, and `first-person` has one. Each rule but the whole-game ones has a broken
copy of the kit that fails in the check's own words, and A3, E8 and E10 have two. A test for `contract add` takes the package, one module, and the package after one module.
`accept:scaffold` takes all of it in a game made from the packed engine.

**The games play as before.** The depths reach every hash in section 6. The crypt's hashes differ, for one reason: a save also holds how far each system
has read each event, and the enemies' noises are now a system of their own. The whole saved state at tick 2500, compared line by line, is otherwise the same.

**The fresh builds passed.** Two sessions each read one module's text, its names file and the reference pages, and nothing of the kit, the checks or the other half. The player
passed all 16 checks and the enemies all 15, each on the first run. W1 passes with both, and with each of them beside the kit's other half. So neither half needs to
know more of the other than its text says, and the split stands. The two modules stay in `examples/sandbox/src/trials/` as second modules for the checks to run on.

**What their notes changed.** The player's listed 14 places where the text was silent, and the enemies' 13. The texts now answer those that two builders could take in ways
that matter, such as which way yaw grows and who raises `player-died`, and say of the others that the choice is the module's. No rule changed. Both found
the reference pages too thin to write code from, since classes and interfaces are listed without their members. That holds for every contract, and has
[an issue of its own](https://github.com/rstevenson1237/display_engine/issues/87).

**What the trial does not show.** The page rules, V1 to V8, were not built afresh. Nobody has played either module. Neither session planted faults.

## 8. Where it differs from the design

- **The crypt's hashes changed,** as section 7 says. Recordings and saves from before still load, and the new ones are the same in Node and in the browser.
- **A shot by an entity of neither module makes no noise.** Before, the player's half made one for anybody. No example has such an entity.

## 9. What was not done

- **The page half** was not built afresh.
- **No limit on time per tick.** That is still open in [issue 70](https://github.com/rstevenson1237/display_engine/issues/70), as is the same check of a removed target for
  third-person play.
- Third-person and strategy, which wait for Robert.
