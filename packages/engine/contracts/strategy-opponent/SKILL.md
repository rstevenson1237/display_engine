---
name: strategy-opponent-contract
description: What a computer player for a display-engine strategy game must do, so you can write one for a game. Use when a strategy game needs an opponent that gathers, builds, trains, defends and attacks.
---

# Contract: a computer opponent for strategy games

- **Version:** 1 (`STRATEGY_OPPONENT_CONTRACT`).
- **What you write:** a plugin that plays every side whose `rts-side` names an `rts-ai` record.
- **What is fixed:** the names, the rules below and the tests. **What is yours:** everything else, such as where it builds, how it groups
  its fighters, whether it scouts, and what it remembers. If you see a better way than any you have met, take it.
- **You are done when** every check passes, the game's own tests pass, and a person has played against it.

It plays on a module that follows the `strategy` contract, and needs one: read that contract first.

## 1. What is already there

Import these. Do not write your own versions.

| From | You get |
|---|---|
| `display-engine/contracts/strategy-opponent/sim` | The `StrategyOpponent` type |
| `display-engine/contracts/strategy/sim` | The `StrategySim` type, and the `rts-ai` and `rts-type` records |
| `display-engine/contracts/strategy-opponent/checks` | `strategyOpponentChecks`, the tests |
| `display-engine/kit-common/sim` | `Team`, `alive` and `hostile` |

The strategy module answers what an opponent asks: what a unit is doing, how far a site is, what a side has, where a building may stand. It
also takes the orders. Types and their prefabs are in the content (`contentOf(world).content`).

## 2. What you hand over

One object, a **`StrategyOpponent`**: `strategy` (the module it plays on), `content` (the components it keeps its memory in, no systems) and `plugin` (with
the systems). It has no page half.

Run the checks in the game's own `npm test`:

```ts
import { describe, it } from 'vitest';
import { strategyOpponentChecks } from 'display-engine/contracts/strategy-opponent/checks';
import { opponent } from './strategy.ts'; // your StrategyOpponent

describe('the computer opponent', () => {
  for (const c of strategyOpponentChecks) it(`${c.rule} ${c.name}`, () => c.run(opponent), 60_000);
});
```

The strategy module it plays on should pass its own checks first. Otherwise a fault there shows up here.

## 3. What it must do

Each rule has a check with the same number. Quoted names such as `attack-at` are fields of the `rts-ai` record. Their meanings and
defaults are in the names file of the strategy contract. Never put one of these numbers in code.

### Names

- **N1** Both plugins are named `strategy-opponent`. `plugin` requires `kit-rts`. `content` has no systems, and lists every component that `plugin`
  does. The `rts-ai` record belongs to the strategy module, so neither lists it.

### What it plays

- **P1** It plays each side whose `ai` names a record, any number of them, and leaves the others alone.
- **P2** It gives no more orders for a side that has lost.
- **P3** It decides every `think` seconds, and does nothing between.
- **P4** It pays for everything it makes and keeps to its unit limit, as a player does. It may know where every enemy is. It may not get anything free.

### Its economy

- **E1** A gatherer with nothing to do is sent to work.
- **E2** It trains workers until it has `workers` of them, and replaces those it loses. What comes first when money is short is yours to choose.
- **E3** It builds each line of `builds` once it has that line's `workers`, up to its `count`, and no more.
- **E4** An unfinished site that lost its builder gets another.
- **E5** Its producers keep training the types in `trains`, taking turns between them.

### Its army

A fighter waits when it has no order and is not fighting.

- **A1** Its waiting fighters go for an enemy unit that comes within `defend` of one of its buildings, and leave one alone that stays farther off.
- **A2** Once `attack-at` fighters wait, it sends them all together at the nearest enemy building. Fewer stay at home.
- **A3** When fewer than `regroup` of the attackers are left, they go home and wait until there are enough again.

### The same game every time

- **R1** The same seed gives the same state, also with two worlds in one program.
- **R2** Saving in the middle of a match and restoring goes on exactly as if nothing had happened.
- **R3** Nothing depends on `Math.sin` and its like, the clock or `Math.random`.

### The whole

- **W1** It takes an outpost that only defends itself, and a match between two of them comes to an end.

## 4. How it fits with the rest

- **The strategy module** is the one you were made for. Use it only through `StrategySim`. Its own files, and fields that are not in the
  contract, may differ in the next game.
- **The page** needs nothing from you. The player sees the opponent's units as it sees any side's.
- **Level rules and other modules** may hurt, move, kill or remove any entity at any time, between any two ticks. A level may also give a side an army and
  no buildings, or buildings and no workers.

## 5. What it must never do

- Hold game state outside components, in a variable or a closure. A saved game would lose it. This includes the memory of a plan.
- Change a unit, a stock or a building itself. It acts only through `order`, `place`, `train` and `cancel`.
- Name a unit type, an asset or a level, or hold a tuning number. What a type can do is in its prefab.
- Import a kit other than `kit-common`, or page code.

## 6. Limits

- It takes under 0.1 ms a tick on average for each side with fifty units, in Node. No check measures this, so measure it.
- A decision may take longer than an ordinary tick, but not over 5 ms.

## 7. Facts that have cost time

These are facts about the engine, not advice on how to write the opponent.

- A component added inside a system is there only after that system has run. One that gives a side its memory and reads it in the same system finds nothing.
- `Math.sin`, `cos`, `atan2`, `hypot` and `**` give different last digits in Node and in browsers. `sameSin` and the others in
  `display-engine/core` do not.
- Order of entities is by id, so "the first that fits" is the same in every run.
- The nearest enemy of any kind is not the nearest enemy unit. An opponent that looked for buildings first never defended itself while the enemy still had one.
- An armed unit on its own goes for what it can see. An enemy that is near a building may still be out of every fighter's sight.
