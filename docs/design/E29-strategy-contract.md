# E29: the strategy kit as two contracts

- **Purpose:** Say what a strategy module and a computer opponent must do, so that a session can write either for a game, and prove that
  the present kit does it.
- **For:** The session that builds E29, and E30 and E31, which bring contracts to game repositories and take the kits out of the entry points.
- **Version:** 1, 2026-12-25. Status: built.
- **Read first:** [the plan](../PLAN.md) phase E29, [the E23 design](E23-contract-trial.md) for what a contract is,
  [contracts.md](../contracts.md) for what belongs in one, and [the E14 design](E14-strategy-kit.md) for the kit.

## 1. How many contracts

The plan asks for one contract each for the opponent, the economy and the combat, if they can be written apart. The test is whether two sessions
could write them without seeing each other's code, joined only by names and a few functions.

| Part | Apart? | Why |
|---|---|---|
| The computer opponent | **Yes** | It does what a player does: it looks at the game and gives orders, places buildings and trains. It needs nothing private |
| Combat | No | Attacking, chasing and holding are orders. They share one queue, one walk and one "what is it doing" with every other order |
| The economy | No | Gathering and building are orders in the same queue. To split them, the contract would have to say how a module keeps its queue |

So there are two contracts:

- **`strategy`**: sides, orders, combat, gathering, building, training, sight and winning, with the page half.
- **`strategy-opponent`**: a computer player for any module that follows `strategy`. It has no page half.

## 2. What each holds

The four parts of the E23 design, section 2: rules in `packages/engine/contracts/<name>/SKILL.md`, names in `display-engine/contracts/<name>/sim`,
checks in `display-engine/contracts/<name>/checks`, and a version. `strategy` also has `display-engine/contracts/strategy` for the page.

Decisions, beyond E23's:

1. **A module answers questions about itself.** A HUD, an opponent and a check need to know what a unit is doing, how far a site is and
   what a side owns. `StrategySim` has a function for each (`unit`, `building`, `stock`, `limit`, `sees`, `explored`, `match`), so no one reads a
   module's own state.
2. **Commands and functions do the same thing.** `order`, `place`, `train` and `cancel` are the four commands without the player number. An opponent
   calls them, so it plays by the same rules and pays the same costs.
3. **An opponent names the module it plays on** (`opponent.strategy`), and uses it only through the contract. It keeps its memory in a component of its own, not in `rts-side`.
4. **The `rts-ai` record belongs to `strategy`,** because the `ai` field of `rts-side` names it. A game without an opponent still compiles.
5. **The checks play with a scripted player.** `StrategyBot` sends only commands, as `ThirdPersonBot` does. Two of them play a match against each other
   for the repeatability rules, so `strategy` needs no opponent to be checked.
6. **The formation's shape is the module's choice.** The contract asks for what a player notices: everyone has a place of their own, the group keeps
   together, and nobody crosses it.
7. **The opponent may know where enemy buildings stand.** Scouting is a choice, not a rule.

## 3. How the skirmish plugs them in

`src/strategy.ts` names the module and the opponent, and `src/strategy-view.ts` names the page half. Everything else in the skirmish imports
only the contract.

## 4. How we know it works

- The present kit passes every check of both contracts.
- A broken copy of the kit fails the check of each rule, in the check's own words. The whole-match checks have no broken copy.
- The rule numbers in each text and its checks are the same.
- The skirmish plays to the same state as before, compared at eleven moments over its three levels. The opponent's memory moves to a component of
  its own, which changes the state hash by itself. So the comparison is made twice: the hashes are equal before that move, and after it every saved
  value is equal once the opponent's memory is left out.
- The skirmish's tests and browser checks pass.

## 5. Not in this phase

- A fresh build from the contract. The plan makes the first game that uses it the trial.
- Taking `kit-rts` out of the entry points (E31).

## 6. What was built

- **Two contracts**, each at version 1. `strategy` has 37 checked rules and twelve for the page. `strategy-opponent` has 17 checked rules.
- **The kit passes both.** It offers itself as `kitRtsModule` and `kitRtsView`, and takes its names from the contract. The opponent is now a
  module of its own, `kit-rts-opponent`, made for a strategy module by `rtsOpponent(module)`.
- **A broken copy fails each rule's check**, 52 copies in all. The two whole-match checks have none.
- **The skirmish knows both only through the contracts**, in `src/strategy.ts` and `src/strategy-view.ts`, and runs both sets of checks.
- **The match is the same.** State hashes over eleven moments of the three levels were equal before and after the kit took its names from
  the contract. After the opponent's memory moved, every other saved value was still equal.
- **`contract.json`** beside each text names the checks, the types and the example module, for the commands that E30 builds.

Cost in Node: the kit's systems take 0.17 ms a tick in the fifty-a-side battle, 6 ms at most, and the opponent 0.006 ms.

### A fault that the checks found

The kit's opponent never defended its buildings while the enemy had one. It looked for the nearest enemy of any kind, and buildings came first. Rule
A1 failed, and the fix is a commit of its own, after the comparison above. Matches against the computer now go another way: with two
computers in the skirmish, red wins after 10 minutes and not 8.

## 7. Where it differs from the design

- **The checks for the skirmish's modules run in the skirmish**, because the lint rightly stops one kit from importing another, even in a test.
- **Four broken copies got past their checks at first.** The checks for a dead building's training and for idle gatherers were too weak and are now
  stricter. For an opponent's saves and maths, the copies did not break anything, so better ones took their place.
- **The shared maths test was too strict** for `atan2` with a zero argument, which is exact everywhere. It leaves those alone now.

## 8. What was not done

- A fresh build. The first game that uses a contract is its trial.
- The page rules, V1 to V12, have no check that a game can run. The skirmish's browser checks cover selecting, orders, groups, placing, the command
  card, the minimap, the fog, edge panning and the one draw call for bars.
- The limits on time are measured, not checked.
- What a match feels like against an opponent that defends. Only a person can judge that.
