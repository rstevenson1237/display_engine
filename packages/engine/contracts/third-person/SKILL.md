---
name: third-person-contract
description: What a third-person melee module for display-engine must do and how it fits with the rest of the engine, so you can write one for a game. Use when a game needs third-person movement, dodging, melee swings, target lock or melee enemies.
---

# Contract: third-person fighting

- **Version:** 1 (`THIRD_PERSON_CONTRACT`).
- **What you write:** a module that lets a player walk, dodge, swing and lock onto enemies, with enemies that fight back.
- **What is fixed:** the names, the rules below and the tests. **What is yours:** everything else, such as the files, the systems, the
  state you keep and how you compute any of it. If you see a better way than any you have met, take it.
- **You are done when** every check passes, the game's own tests pass, and a person has played it.

## 1. What is already there

Import these. Do not write your own versions.

| From | You get |
|---|---|
| `display-engine/contracts/third-person/sim` | The fields, records, commands and events of this contract, the `ThirdPersonSim` type and the scripted player `ThirdPersonBot` |
| `display-engine/contracts/third-person` | The same, and the `ThirdPersonView` type with its options, for the page |
| `display-engine/contracts/third-person/checks` | `thirdPersonChecks`, the tests |
| `display-engine/kit-common/sim` | `Health`, `Team`, `damage`, `guard`, `alive`, `hostile`, and the events `damaged`, `died` and `player-died` |
| `display-engine/physics` | `CharacterBody`, which moves a body from `move` and `jump` |
| `display-engine/nav`, `display-engine/ai` | Path finding (`NavAgent`, `setGoal`, `stopAgent`), senses (`Sight`) and state machines (`defineMachine`) |
| `KIT_TPS_CONTENT` in `display-engine/content/node` | The keys, the pad buttons, the camera record `follow` and the English names for the controls screen |

The reference pages for each are in the engine's `docs/reference/`. KDL records and components are in the game's own
`content-reference.md`, which `npm run content:build` writes from the plugins in `content.config.ts`.

## 2. What you hand over

Two objects, one for each half. The types say exactly what is in them.

- **`ThirdPersonSim`**, from simulation code: `content` (names only), `plugin` (with the systems), the three components, and four
  functions through which other code looks at a fight (`target`, `facing`, `fighter`) or starts a swing (`attack`).
- **`ThirdPersonView`**, from page code: `controls(input)`, `hud(ui)` and `findPlayer(world)`.

Run the checks in the game's own `npm test`:

```ts
import { describe, it } from 'vitest';
import { thirdPersonChecks } from 'display-engine/contracts/third-person/checks';
import { thirdPerson } from './third-person.ts'; // your ThirdPersonSim

describe('the third-person module', () => {
  for (const c of thirdPersonChecks) it(`${c.rule} ${c.name}`, () => c.run(thirdPerson), 60_000);
});
```

## 3. What it must do

Each rule has a check with the same number. Quoted names such as `turn-rate` are fields that a game sets in KDL. Their
meanings and defaults are in the names file. Never put one of these numbers in code.

### Names

- **N1** Both plugins are named `kit-tps`, and list the contract's own commands, events and `melee-attack` record. `plugin` requires
  `kit-common`, `physics`, `nav` and `ai`. `content` has no systems.
- **N2** The components are `TpsPlayer`, `Melee` and `TpsEnemy`. Each spreads the contract's fields
  (`...TPS_PLAYER_FIELDS`) and may add fields of its own, marked `.state()`.

### The player

- **P1** `tps-move` sets a walking direction that lasts until the next one. It walks at `speed`. A direction longer than 1 counts as 1.
- **P2** A player acts only on commands from its own player number (`player`).
- **P3** The body turns to face the way it walks, by `turn-rate` at most, and keeps its heading when it stops. It starts with the
  heading it was spawned with. Heading 0 is along +z, as models face.
- **P4** `tps-jump` jumps, from the ground only.
- **P5** A dead player ignores commands, stands still and holds no target. `player-died` is raised once.

### Dodging

- **D1** `tps-dodge` moves the body along the direction sent, at `dodge-speed` for `dodge-time`, without turning it, and raises `dodged`.
- **D2** The dodger takes no damage for `dodge-guard` from the start.
- **D3** The next dodge can start `dodge-rest` after the last one ended. Commands sent sooner are ignored, not kept for later.
- **D4** With no direction, it steps straight back from the way it faces.
- **D5** No dodge starts during a swing, during a stagger or in the air.

### Swings

A swing belongs to any entity with `melee`: the player, an enemy, or a training dummy that a level rule tells to swing.

- **S1** A swing lasts as long as the clip that the attack's `clip` names in the entity's model, divided by its animator's `rate`. With no
  model or no such clip, it lasts `duration`.
- **S2** It can hit from `hit-from` to `hit-to`, which are fractions of its length, and hits each target once at most. It raises
  `swing` when it starts and `struck` for each hit. Damage goes through kit-common's `damage`.
- **S3** It hits the living hostiles inside `reach` (measured to the edge of the target's body), inside `arc` (centred on the swing's
  heading) and within `height` up or down.
- **S4** No swing starts during another, during a stagger, or for `cooldown` after one ends. `attack` then returns false. Whether
  a swing may start during a dodge is yours to choose. So is keeping an early press: a module may remember one `tps-attack` from the end of the
  hit window on, and start that swing as soon as it may. The version that kept it was
  slightly preferred in the first trial, which had other differences too.
- **S5** A swinging player walks at `swing-speed` times its speed, and holds the heading it swung with.
- **S6** Only where the target stands during the window counts, so stepping away in time avoids the hit. `fighter().threatens`
  is true from the swing's start to the window's end.
- **S7** The entity's `animator`, if it has one, shows `walk`, `idle`, the attack's clip or `hurt`, each from its beginning.

### Staggers

- **G1** A melee hit, and no other damage, ends the target's swing and raises `staggered`. The target then stands still, and cannot swing, for the length of its model's
  `hurt` clip, or for `hurt` seconds without one.
- **G2** `stagger=#false` turns that off for an entity: its swing goes on, and it still takes the damage.
- **G3** A blow that does no damage, as to a dodger, raises neither `struck` nor `staggered`.

### Target lock

- **L1** `tps-lock` takes the hostile nearest in angle to the camera's aim, with nearness as a smaller part of the choice. With a target
  held, it lets go. Yaw 0 looks along -z.
- **L2** With `step` +1 or -1, a held lock moves to the next target to the right or left as the camera sees them, and wraps round. With
  nothing held, it locks as usual.
- **L3** When the target dies, the nearest hostile in range is locked, unless `relock` is off.
- **L4** Only targets within `lock-range` can be locked. A held one is let go past 1.5 times that.
- **L5** With a target held, the body faces it in place of its way, and a swing goes straight at it even if the body has not finished
  turning.

### Enemies

- **E1** How fast an enemy turns is yours to choose. An entity with `brain "tps-enemy"` stands until a hostile player comes within `notice` or into its `sight`, then closes in and
  swings. It sets a new path every `repath` seconds at most.
- **E2** An enemy that is hurt goes after what hurt it, however far away that is.
- **E3** No more than `crowd` of one team swing at the same target at once. The rest wait about `space` from it, facing it, and each gets a
  turn.
- **E4** After a swing it rests for `rest` plus up to `rest-jitter`, from the seeded random numbers. After a swing cut short by
  a stagger it rests for a quarter of `rest`.
- **E5** When its target is dead and no other is near, it stands still. A dead enemy does nothing.

### The same game every time

- **R1** The same seed and commands give the same state, also with two worlds in one program.
- **R2** Saving in the middle of a swing, a stagger or a lock and restoring goes on exactly as if nothing had happened.
- **R3** Nothing depends on `Math.sin` and its like, the clock or `Math.random`.

### The whole

- **W1** `ThirdPersonBot`, which sees only what this contract offers, wins a small fight.

### The page

No check in Node covers these. Test them in a browser, starting from the main menu at least once.

- **V1** `controls` sends the contract's commands before the frame's ticks, and never changes the world. Walking is relative to the camera's
  yaw. `tps-move` goes out when the direction changes, not every frame, with x and z rounded to 3 places so that a recording
  stays small.
- **V2** `controls` reads the actions its options name, and nothing else. `start()` makes the player's `camera` the active one, following
  the player.
- **V3** While a target is held, `controls` keeps the camera on the place it is drawn at (`engine.cameras.lockOn`), `lockHeight` above its
  feet. It lets the camera go when the target or the player does.
- **V4** `hud` sets these values each frame: `health` and `target-health` (0 to 1), `hp`, `max-hp` and `enemies` (whole numbers), and `target` (the
  target's `world-label` text, or empty).
- **V5** `hud` shows one element with the class `de-lock-marker` in the ui's `de-layer-world` over the held target, in the `play` state only,
  and reports its place as `marker`.
- **V6** Leaving the page part removes the marker and lets the camera go.
- **V7** After a save is loaded, `controls` sends the direction of the keys held now, even when it is none. Otherwise a save made while walking
  leaves the player walking with no key held.

## 4. How it fits with the rest

- **Physics** moves bodies. Set `move` and `jump` on `character-body` in the `step` stage, and never move a `Transform` yourself. Turning it is
  yours.
- **kit-common** owns health, teams, death and what happens to the fallen. Ask `alive` and `hostile`, and do not keep your own copy.
- **The camera** belongs to the page. The simulation cannot see it, so its yaw travels in the commands.
- **Sounds, sparks and score** hang on your events in KDL. That is why each event is raised exactly once and in the tick it happens.
- **Level rules and other modules** may hurt, move, kill or remove any entity at any time, between any two ticks.

## 5. What it must never do

- Hold game state outside components, in a variable or a closure. A saved game would lose it.
- Name an asset, a key, a level or a text, or hold a tuning number.
- Import another kit than `kit-common`.
- Import page code (`render`, `input`, `ui`) into the simulation half.

## 6. Limits

- 40 enemies around one player take under 0.5 ms a tick for this module's own systems in Node. No check measures this, so measure it.
- `fighter()` calls a dead fighter `free`, with `threatens` false.
- One player to a world is what games use today. Several with different player numbers must work.

## 7. Facts that have cost time

These are facts about the engine and the web, not advice on how to write the module.

- `Math.sin`, `cos`, `atan2`, `hypot` and `**` give different last digits in Node and in browsers. One is enough to make a recording end
  differently. `sameSin` and the others in `display-engine/core` do not. `npm run lint:boundaries` finds the banned ones in this
  repository.
- Adding up tick lengths drifts: sixty sixtieths are not 1. A wait can end a tick late.
- `CharacterBody.velocity` and `grounded` are from the last tick. On the first tick of a level nothing is grounded yet.
- An entity that a component points to may be gone next tick. `alive(world, e)` is safe to ask about it.
- `world.events(Type)` gives a system the events it has not seen yet, so a system that runs earlier in the tick gets them a tick later.
  `sim.on` listeners hear them after the tick.
- A `brain` machine runs in the `before` stage unless it says otherwise. Two enemies that decide in the same tick see each other's choice only in entity order.
- An agent with no goal may still have speed left from the last one.
- A check that starts with the menus off has missed faults in the HUD before, because opening and closing menus redraws parts of the page.
