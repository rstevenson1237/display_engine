---
name: first-person-contract
description: What a first-person shooting module for display-engine must do and how it fits with the rest of the engine, so you can write one for a game. Use when a game needs first-person movement, shooting, using doors, a held weapon on screen or enemies that hunt and shoot.
---

# Contract: first-person play

- **Version:** 1 (`FIRST_PERSON_CONTRACT`).
- **What you write:** a module that lets a player walk, look, shoot, switch weapons and open doors in the first person, with enemies that hunt.
- **What is fixed:** the names, the rules below and the tests. **What is yours:** everything else, such as the files, the systems, the
  state you keep and how you compute any of it. If you see a better way than any you have met, take it.
- **You are done when** every check passes, the game's own tests pass, and a person has played it.

## 1. What is already there

Import these. Do not write your own versions.

| From | You get |
|---|---|
| `display-engine/contracts/first-person/sim` | The fields, records and commands of this contract, the `FirstPersonSim` type and the scripted player `FirstPersonBot` |
| `display-engine/contracts/first-person` | The same, and the `FirstPersonView` type with its options, for the page |
| `display-engine/contracts/first-person/checks` | `firstPersonChecks`, the tests |
| `display-engine/kit-common/sim` | Weapons and shots (`fireWeapon`, `switchWeapon`, `carriedWeapons`, `nextWeapon`, `weaponOf`), doors (`openDoor`), `Health`, `Team`, `damage`, `alive`, `hostile`, and the events `shot`, `damaged`, `died` and `player-died` |
| `display-engine/physics` | `CharacterBody`, which moves a body from `move` and `jump`, and rays (`physicsOf(world).ray`) |
| `display-engine/nav`, `display-engine/ai` | Path finding (`NavAgent`, `setGoal`, `stopAgent`), senses (`Sight`, `Hearing`, `Noticeable`, `makeNoise`) and state machines (`defineMachine`) |
| `KIT_FPS_CONTENT` in `display-engine/content/node` | The keys, the pad buttons, the camera record `eyes` and the English names for the controls screen |

The reference pages for each are in the engine's `docs/reference/`. KDL records and components are in `docs/content-reference.md`.

## 2. What you hand over

Two objects, one for each half. The types say exactly what is in them.

- **`FirstPersonSim`**, from simulation code: `content` (names only), `plugin` (with the systems), the two components, and `eyeHeight`, which
  tells other code where a player looks from.
- **`FirstPersonView`**, from page code: `controls(input)`, `hud(ui)`, `weapon()` and `findPlayer(world)`.

Run the checks in the game's own `npm test`:

```ts
import { describe, it } from 'vitest';
import { firstPersonChecks } from 'display-engine/contracts/first-person/checks';
import { firstPerson } from './first-person.ts'; // your FirstPersonSim

describe('the first-person module', () => {
  for (const c of firstPersonChecks) it(`${c.rule} ${c.name}`, () => c.run(firstPerson), 60_000);
});
```

## 3. What it must do

Each rule has a check with the same number. Quoted names such as `aim-error` are fields that a game sets in KDL. Their
meanings and defaults are in the names file. Never put one of these numbers in code.

### Names

- **N1** Both plugins are named `kit-fps`, and list the contract's own commands and `weapon-view` record. `plugin` requires
  `kit-common`, `physics`, `nav` and `ai`. `content` has no systems.
- **N2** The components are `FpsPlayer` and `FpsEnemy`. Each spreads the contract's fields (`...FPS_PLAYER_FIELDS`) and may add fields of its
  own, marked `.state()`.

### The player

- **P1** `fps-move` sets a walking direction that lasts until the next one. It walks at `speed`, reached within a third of a second. A direction longer
  than 1 counts as 1.
- **P2** A player acts only on commands from its own player number (`player`).
- **P3** `fps-jump` jumps, from the ground only.
- **P4** A dead player ignores commands and stands still. `player-died` is raised once.
- **P5** Each `fps-fire` and `fps-use` turns the body to the yaw it carries, in the same tick, so that others see where it aims. Yaw 0 looks along -z, while a body's
  heading 0 is along +z, as models face. Whether anything else turns the body is yours to choose.

### Shooting

- **A1** `fps-fire` fires the weapon in hand through kit-common's `fireWeapon`, from the player's eye and along the yaw and pitch that it carries. Pitch above 0
  looks up. The eye is `eye-height` of the `camera` record above the feet, or 1.6 m with no camera. `eyeHeight` gives the same number.
- **A2** One `fps-fire` gives one shot at most. Sent on every tick, it fires as often as the weapon's `cooldown` allows. Whether one that comes a
  little early is dropped or kept is yours to choose.
- **A3** A shot of a weapon with a `loudness` makes a noise that loud where the shooter stands, whoever fired it. With `loudness` 0 there is none.
- **A4** `fps-switch` takes a carried weapon in hand: the one at `slot`, counted from 1, or the one `step` places on, wrapping round. A slot with nothing in it
  changes nothing.

### Using things

- **U1** `fps-use` opens the door that the aim falls on first, within `reach` of the eye, through kit-common's `openDoor` with the player as the one who opens it. Locks
  and keys follow from that. What else it works on is yours to choose.

### Enemies

An enemy is any entity with `brain "fps-enemy"`. It holds a weapon and has `sight`, and it may have `hearing`.

- **E1** It stands until it sees a living hostile, then goes after it until it can attack. While it hunts, it sets a new path every `repath` seconds at most. How fast it
  turns, and what it does with its time between attacks, are yours to choose.
- **E2** It starts to attack within `attack-range` of a target that it sees, or within 0.9 of its weapon's range when that is 0. It may go on up to 1.25 times
  that distance. It does not fire at a target it cannot see, and comes closer until it does, however long its weapon's range.
- **E3** It goes after a hostile whose noise it hears, but not after one of its own team.
- **E4** An enemy that is hurt goes after what hurt it, also when it cannot see it. Whether it leaves a living target for that is yours to choose.
- **E5** When it starts a hunt, those of its team that stand idle within `alert` metres of it join, with the same target.
- **E6** When it has not seen its target for `give-up` seconds, it stops and stands. Until then it knows where the target is.
- **E7** It fires from its `armed` eye height towards the target's `noticeable` eye height (1 m if it has none), through `fireWeapon`. Each shot is off by up to
  `aim-error`, from the seeded random numbers. Its body faces the target when it fires.
- **E8** When its target is dead and it finds no other, it stands. A dead enemy does nothing.
- **E9** An enemy with no `nav-agent` stays where it is and attacks what comes into range.

### The same game every time

- **R1** The same seed and commands give the same state, also with two worlds in one program.
- **R2** Saving in the middle of a walk, a hunt or a fight and restoring goes on exactly as if nothing had happened.
- **R3** Nothing depends on `Math.sin` and its like, the clock or `Math.random`.

### The whole

- **W1** `FirstPersonBot`, which sees only what this contract offers, crosses two rooms with three enemies and a door.

### The page

No check in Node covers these. Test them in a browser, starting from the main menu at least once.

- **V1** `controls` sends the contract's commands before the frame's ticks, and never changes the world. Walking is relative to the camera's
  yaw. `fps-move` goes out when the direction changes, not every frame, with x and z rounded to 3 places so that a recording
  stays small.
- **V2** While `fire` is held, `fps-fire` goes out every frame. `use`, `jump` and the weapon keys send one command for each press. Fire and use carry the camera's yaw and
  pitch. `controls` reads the actions its options name, and nothing else.
- **V3** `start()` puts the camera in the player's eyes, through the player's `camera` record and with no blend.
- **V4** After a save is loaded, the player walks the way the keys say, not the way the saved body was walking.
- **V5** `weapon()` draws the weapon in hand from its `weapon-view` record, over the finished scene, so that it never sinks into a wall. It jumps back by `kick` on the player's own
  shots and sways by `bob` as the player walks. It draws nothing with no weapon, no such record, no active camera rig or a dead player. `state` says what it drew.
- **V6** `hud` sets these values each frame: `health` (0 to 1), `hp`, `max-hp`, `enemies` (living ones) and `weapons` (carried), all whole numbers but the first. It also sets `ammo` (a
  number, or ∞ for no limit), `weapon` (the record's `text`, or its id), `items` (the text `item-<id>` of each, joined by commas) and `has-<id>`, which is 1 for each item held.
- **V7** When the player is hurt, `hud` flashes one element with the class `de-hud-flash` behind the HUD's layer. It stays unseen while the ui's root has the class
  `de-reduced-motion`. `flash` says how strong it is.
- **V8** Changing weapons and leaving the page part free every geometry, material, element and listener that they made.

## 4. How it fits with the rest

- **Physics** moves bodies. Set `move` and `jump` on `character-body` in the `step` stage, and never move a `Transform` yourself. Turning it is
  yours.
- **kit-common** owns weapons, ammunition, projectiles, doors, pickups, health, teams and death. Ask it, and do not keep your own copy.
- **The camera** belongs to the page. The simulation cannot see it, so the aim travels in the commands.
- **Sounds, sparks and score** hang on kit-common's events in KDL. This contract adds no events of its own.
- **Level rules and other modules** may hurt, move, kill or remove any entity at any time, between any two ticks. A player may walk on into another
  level as the same entity.

## 5. What it must never do

- Hold game state outside components, in a variable or a closure. A saved game would lose it.
- Name an asset, a key, a level or a text, or hold a tuning number.
- Import another kit than `kit-common`.
- Import page code (`render`, `input`, `ui`) into the simulation half.

## 6. Limits

- One player to a world is what games use today. Several with different player numbers must work.
- Cover, strafing, reloading, crouching and aiming down sights are not in the contract. A module may add them, with commands and records of its own.

## 7. Facts that have cost time

These are facts about the engine and the web, not advice on how to write the module.

- `Math.sin`, `cos`, `atan2`, `hypot` and `**` give different last digits in Node and in browsers. One is enough to make a recording end
  differently. `sameSin` and the others in `display-engine/core` do not. `npm run lint:boundaries` finds the banned ones in this
  repository.
- `NavAgent.arrive` is measured in a straight line, through walls. An enemy with a long-range weapon that arrives by distance alone can stop behind a
  wall, near its target, and never see it.
- `Sight` looks every few ticks (`every`), so `seen` can be some ticks old. It sees only entities with `noticeable`.
- `Hearing` keeps the last noise until the next one. `heardTick` says when it came.
- A weapon with several pellets raises one `shot` event for each.
- Adding up tick lengths drifts: sixty sixtieths are not 1. A wait can end a tick late.
- `CharacterBody.velocity` and `grounded` are from the last tick. On the first tick of a level nothing is grounded yet.
- An entity that a component points to may be gone next tick. `alive(world, e)` is safe to ask about it.
- `world.events(Type)` gives a system the events it has not seen yet, so a system that runs earlier in the tick gets them a tick later.
  `sim.on` listeners hear them after the tick.
- An open door no longer blocks paths, but a shut one may not either: the nav grid is baked from fixed colliders only, unless the door has a `nav-obstacle`.
- A check that starts with the menus off has missed faults in the HUD before, because opening and closing menus redraws parts of the page.
