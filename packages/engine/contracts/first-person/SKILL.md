---
name: first-person-contract
description: How the modules of a first-person shooting game for display-engine go together. Use when a game needs both a first-person player and enemies that hunt and shoot, or swaps one of them for another.
---

# Package: first-person play

- **Version:** 2 (`FIRST_PERSON_CONTRACT`).
- **What it is:** two contracts that together make a first-person shooter. You write the modules, each from its own text. This package has nothing to write.
- **You are done when** the checks of both modules and of this package pass, and a person has played it.

## 1. The modules

| Contract | What it does | Skill |
|---|---|---|
| `fps-player` | Walking, looking, shooting, switching weapons, using doors, the HUD's values and the weapon in hand | `fps-player-contract` |
| `fps-enemy` | Enemies that see, hear, hunt and shoot | `fps-enemy-contract` |

A game that wants only one takes that one: `display-engine contract add fps-enemy`.

## 2. How they go together

`firstPersonOf(player, enemy)`, from `display-engine/contracts/first-person/sim`, joins them. The file `first-person.ts` that
`display-engine contract add first-person` writes does this. List `...firstPerson.content` in `content.config.ts`, and `...firstPerson.plugins` in the page and in
Node, after `kit-common`.

- **Neither imports the other,** and neither names the other's component. They meet only in what the engine holds: `health`, `team`, `noticeable`, noises, shots and damage.
- **Each makes the noise of its own shots.** A third module whose entities shoot does the same for them.
- **Either may be replaced.** Every player module goes with every enemy module.

`display-engine/contracts/first-person` has the names of both modules, for a page that uses both.

## 3. What it must do

- **W1** `FirstPersonBot`, which sees only what the `fps-player` contract offers, crosses two rooms with three enemies and a door.

If W1 fails while both modules pass their own checks, a rule is missing in one of the two texts. Report it.
