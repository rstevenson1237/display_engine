# E23: a module as a contract

- **Purpose:** Find out whether a kit can be kept as a contract that a session builds from, in place of code that games import.
- **For:** The session that builds E23, the session that then writes a kit from the contract, and Robert, who decides what the result means.
- **Version:** 1, 2026-12-25. Status: contract built (sections 6 to 8). The trial itself is still to run (section 5).
- **Read first:** [the plan](../PLAN.md) phase E23, and [the E13 design](E13-third-person-kit.md) for the kit that the contract describes. **The
  session that writes the trial kit reads neither.**

## 1. Why

Robert's reasoning, 2026-12-25: models improve so fast that writing a part afresh for a game can beat reusing old code. What
lasts is a firm statement of what the part does and how it works with the rest. This engine is the single source of truth for both.

The split that follows: code stays code where being exactly the same everywhere is the point (core, content, physics, saves, drawing, maps, sound). The
kits, AI and asset making are where taste and progress count, so they are candidates for contracts. The third-person kit is
the first trial, because it is the smallest kit with a whole game on it, the arena.

## 2. What a contract is

Four parts, all in the engine:

| Part | Where | What it holds |
|---|---|---|
| Rules | `packages/engine/contracts/third-person/SKILL.md` | What the module does, how it fits, what it must never do, limits, and facts that cost time. Never how |
| Names | `display-engine/contracts/third-person` | KDL fields, records, commands and events, the shape of a module, and a scripted player |
| Checks | `display-engine/contracts/third-person/checks` | One check for each numbered rule, run by the game's own `npm test` |
| Version | `THIRD_PERSON_CONTRACT` | Rises when a module that passed may no longer pass |

Five decisions shape it:

1. **Names are code, not text.** Two modules that share the same `TpsMove` object can swap places under a game's sounds, rules, HUD and
   recordings. A name in prose would drift.
2. **Fields are shared, components are not.** A module spreads `TPS_PLAYER_FIELDS` into its own component and adds its own state. KDL stays the
   same and the state stays private.
3. **Checks see only what the contract offers.** They read events, public components and four functions (`target`, `facing`, `fighter`, `attack`).
4. **Checks need no test library.** Each is a name and a function that throws, so a game runs them in whatever it uses.
5. **Facts, not methods.** The skill text says that Node and browsers round `Math.sin` differently. It does not say how to write a swing.

## 3. How a game plugs one in

The arena shows it. `src/third-person.ts` and `src/third-person-view.ts` are one line each and name the module. Everything else in the
arena imports only the contract. Another module goes in by changing those two lines.

## 4. How we know the checks work

- The present kit passes every check, through the arena.
- **Each check fails a kit that breaks its rule.** `teeth.test.ts` copies the kit, changes a line or a few for each rule, and expects that rule's
  check to fail in its own words. The whole-fight check, W1, has no broken copy, since most faults reach it.
- A third test keeps the rule numbers in the text and in the checks the same.

## 5. The trial

A fresh session gets the engine without the present kit, its tests, its design note, its reference pages or the third-person slice. It
gets the contract and the arena, and writes `examples/arena/src/third-person/`.

**It passes if all four hold:**

1. The new module passes every check.
2. The arena plays through with it: `play.test.ts` and `tests/accept/arena.spec.ts` pass.
3. Robert plays both and finds the new one at least as good.
4. It took about one session.

**If it passes,** the other kits follow, each as a phase of its own. **If it fails,** the kits stay code, and contracts are tried for asset making only. A
rule that the new module got wrong while passing every check is a gap in the contract: fix the contract, and count it in the result.

## 6. What was built

The contract as in section 2, with 36 checked rules and six for the page. The kit now takes its names from the contract and offers itself as `kitTpsModule`
and `kitTpsView`. `TpsBot` is the contract's scripted player with the kit filled in. The arena knows its third-person module only through
the contract. The arena played for 2,500 ticks by the scripted player ends in the same state hash as before the change.

Writing the broken copies found one weak check: with two targets, moving the lock right and moving it left are the same thing, so a
kit that swapped them passed. The check now uses three.

## 7. Where it differs from the design

Nothing yet. The design and the contract were written together.

## 8. What was not done

- The trial (section 5).
- The page rules, V1 to V6, have no check that a game can run. The arena's browser check covers walking, the lock, its marker and the HUD values.
- The limit on time per tick is measured (0.07 ms for the present kit with 40 enemies), not checked.
- Contracts for `kit-common` and `ai`, which the third-person contract still uses as code.
