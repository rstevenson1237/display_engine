---
name: fps-enemy-contract
description: What an enemy module with guns or claws for display-engine must do, so you can write one for a game. Use when a game needs enemies that see, hear, hunt and shoot, in first person or in any other game on kit-common.
---

# Contract: enemies that hunt and shoot

- **Version:** 1 (`FPS_ENEMY_CONTRACT`).
- **What you write:** a module of enemies that see, hear, hunt and attack with the weapon they hold.
- **What is fixed:** the names, the rules below and the tests. **What is yours:** everything else, such as the files, the systems, the
  state you keep and how you compute any of it. If you see a better way than any you have met, take it.
- **You are done when** every check passes, the game's own tests pass, and a person has played against it.
- **It stands alone.** An enemy hunts any living hostile that it can notice, whatever moves it: a player module, another enemy or a game's own code. The package
  `first-person` takes this contract and `fps-player`. There is no page half.

## 1. What is already there

Import these. Do not write your own versions.

| From | You get |
|---|---|
| `display-engine/contracts/fps-enemy/sim` | The fields of this contract and the `FpsEnemySim` type |
| `display-engine/contracts/fps-enemy/checks` | `fpsEnemyChecks`, the tests |
| `display-engine/kit-common/sim` | Weapons and shots (`fireWeapon`, `weaponOf`, `Armed`), `Health`, `Team`, `alive`, `hostile`, and the events `shot`, `damaged` and `died` |
| `display-engine/nav` | Path finding (`NavAgent`, `setGoal`, `stopAgent`), which also walks the body |
| `display-engine/ai` | Senses (`Sight`, `Hearing`, `Noticeable`, `makeNoise`) and state machines (`defineMachine`, run by the `brain` component) |

The reference pages for each are in the engine's `docs/reference/`. KDL records and components are in the game's own
`content-reference.md`, which `npm run content:build` writes from the plugins in `content.config.ts`.

## 2. What you hand over

One object, `FpsEnemySim`: `content` (names only), `plugin` (with the systems) and the component. The type says exactly what is in it.

Run the checks in the game's own `npm test`. `display-engine contract add` writes this file:

```ts
import { describe, it } from 'vitest';
import { fpsEnemyChecks } from 'display-engine/contracts/fps-enemy/checks';
import { fpsEnemy } from './fps-enemy.ts'; // your FpsEnemySim

describe('the fps-enemy module', () => {
  for (const c of fpsEnemyChecks) it(`${c.rule} ${c.name}`, () => c.run(fpsEnemy), 60_000);
});
```

## 3. What it must do

Each rule has a check with the same number. Quoted names such as `aim-error` are fields that a game sets in KDL. Their
meanings and defaults are in the names file. Never put one of these numbers in code.

### Names

- **N1** Both plugins are named `fps-enemy`. `plugin` requires `kit-common`, `nav` and `ai`, and not `fps-player`. `content` has no systems.
- **N2** The component is `FpsEnemy`. It spreads the contract's fields (`...FPS_ENEMY_FIELDS`) and may add fields of its own: with `.state()` for what the module
  remembers, and without it for what a game may set in KDL.

### Enemies

An enemy is any entity with `brain "fps-enemy"` and the `fps-enemy` component. Whether the module uses `defineMachine` under that name is yours to choose. It holds a weapon and has `sight`, and it may have `hearing`.

- **E1** It stands until it sees a living hostile, then goes after it until it can attack. While it hunts, it sets a new path every `repath` seconds at most. How fast it
  turns, and what it does with its time between attacks, are yours to choose.
- **E2** It starts to attack within `attack-range` of a target that it sees, or within 0.9 of its weapon's range when that is 0. It may go on up to 1.25 times
  that distance. It does not fire at a target it cannot see, and comes closer until it does, however long its weapon's range. Distances are between
  the positions of the two entities.
- **E3** It goes after a hostile whose noise it hears, but not after one of its own team.
- **E4** An enemy that is hurt goes after what hurt it, also when it cannot see it. Whether it leaves a living target for that is yours to choose.
- **E5** When it starts a hunt, those of its team that stand idle within `alert` metres of it join, with the same target. Whether those call others in
  turn is yours to choose.
- **E6** When it has not seen its target for `give-up` seconds, it stops and stands. Until then it knows where the target is.
  Whether being hurt by it or hearing it starts the seconds again is yours to choose.
- **E7** It fires from its `armed` eye height towards the target's `noticeable` eye height (1 m if it has none), through `fireWeapon`. Each shot is off by up to
  `aim-error` in any direction, from the seeded random numbers. How the shots spread within that is yours to choose. Its body faces the target when it fires.
- **E8** When its target is dead, or has been removed from the world, and it finds no other, it stands. A dead enemy does nothing.
- **E9** An enemy with no `nav-agent` stays where it is and attacks what comes into range.
- **E10** An enemy's shot with a weapon that has a `loudness` makes a noise that loud where the enemy stands. With `loudness` 0 there is none. Nobody else's shots
  make a noise here: the module that they belong to sees to that.

### The same game every time

- **R1** The same seed and commands give the same state, also with two worlds in one program.
- **R2** Saving in the middle of a walk, a hunt or a fight and restoring goes on exactly as if nothing had happened.
- **R3** Nothing depends on `Math.sin` and its like, the clock or `Math.random`.

## 4. How it fits with the rest

- **Nav** walks the body along a path to the goal you set. Never move a `Transform` yourself. Turning it is yours, and so is setting the agent's
  `arrive`.
- **kit-common** owns weapons, ammunition, projectiles, health, teams and death. Ask it, and do not keep your own copy.
- **Sounds, sparks and score** hang on kit-common's events in KDL. This contract adds no events of its own.
- **Level rules and other modules** may hurt, move, kill or remove any entity at any time, between any two ticks. The target is one of those
  entities.

## 5. What it must never do

- Hold game state outside components, in a variable or a closure. A saved game would lose it.
- Name an asset, a key, a level or a text, or hold a tuning number.
- Import another kit than `kit-common`, or the other half of a first-person game.

## 6. Limits

- Cover, strafing and squads beyond the alert are not in the contract. A module may add them, with records of its own.

## 7. Facts that have cost time

These are facts about the engine and the web, not advice on how to write the module.

- `Math.sin`, `cos`, `atan2`, `hypot` and `**` give different last digits in Node and in browsers. One is enough to make a recording end
  differently. `sameSin` and the others in `display-engine/core` do not. `npm run lint:boundaries` finds the banned ones in this
  repository.
- `NavAgent.arrive` is measured in a straight line, through walls. An enemy with a long-range weapon that arrives by distance alone can stop behind a
  wall, near its target, and never see it.
- `Sight` looks every few ticks (`every`), so `seen` can be some ticks old. It sees only entities with `noticeable`.
- `Hearing` keeps the last noise until the next one. `heardTick` says when it came.
- `kit-common` needs the `scene` and `physics` plugins, and `ai` needs `nav`. A test of your own lists them too, or its world does not start.
- A weapon with several pellets raises one `shot` event for each.
- Adding up tick lengths drifts: sixty sixtieths are not 1. A wait can end a tick late.
- An entity that a component points to may be gone next tick. `alive(world, e)` is safe to ask about it.
- `world.events(Type)` gives a system the events it has not seen yet, so a system that runs earlier in the tick gets them a tick later.
  `sim.on` listeners hear them after the tick.
- An open door no longer blocks paths, but a shut one may not either: the nav grid is baked from fixed colliders only, unless the door has a `nav-obstacle`.
