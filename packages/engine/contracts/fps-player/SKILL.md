---
name: fps-player-contract
description: What a first-person player module for display-engine must do, so you can write one for a game. Use when a game needs walking, looking, shooting, switching weapons or opening doors in the first person, or a held weapon on screen.
---

# Contract: the first-person player

- **Version:** 1 (`FPS_PLAYER_CONTRACT`).
- **What you write:** a module that lets a player walk, look, shoot, switch weapons and open doors in the first person, with its controls, its HUD values and
  the weapon in hand on screen.
- **What is fixed:** the names, the rules below and the tests. **What is yours:** everything else, such as the files, the systems, the
  state you keep and how you compute any of it. If you see a better way than any you have met, take it.
- **You are done when** every check passes, the game's own tests pass, and a person has played it.
- **It stands alone.** What the player shoots at is not this module's business: the `fps-enemy` contract, another module or a game's own code may bring it. The package
  `first-person` takes both.

## 1. What is already there

Import these. Do not write your own versions.

| From | You get |
|---|---|
| `display-engine/contracts/fps-player/sim` | The fields, records and commands of this contract, the `FpsPlayerSim` type and the scripted player `FirstPersonBot` |
| `display-engine/contracts/fps-player` | The same, and the `FpsPlayerView` type with its options, for the page |
| `display-engine/contracts/fps-player/checks` | `fpsPlayerChecks`, the tests |
| `display-engine/kit-common/sim` | Weapons and shots (`fireWeapon`, `switchWeapon`, `carriedWeapons`, `nextWeapon`, `weaponOf`), doors (`openDoor`), `Health`, `Team`, `alive`, `hostile`, and the events `shot`, `damaged`, `died` and `player-died` |
| `display-engine/physics` | `CharacterBody`, which moves a body from `move` and `jump`, and rays (`physicsOf(world).ray`) |
| `display-engine/content`, `display-engine/scene` | `contentOf(world).content.get(FirstPersonCameraKind, id)`, which reads the `camera` record |
| `display-engine/ai` | `makeNoise`, which those with `hearing` hear, and `Brain` |
| `KIT_FPS_CONTENT` in `display-engine/content/node` | The keys, the pad buttons, the camera record `eyes` and the English names for the controls screen |

The reference pages for each are in the engine's `docs/reference/`. KDL records and components are in the game's own
`content-reference.md`, which `npm run content:build` writes from the plugins in `content.config.ts`.

## 2. What you hand over

Two objects, one for each half. The types say exactly what is in them.

- **`FpsPlayerSim`**, from simulation code: `content` (names only), `plugin` (with the systems), the component, and `eyeHeight`, which
  tells other code where a player looks from.
- **`FpsPlayerView`**, from page code: `controls(input)`, `hud(ui)`, `weapon()` and `findPlayer(world)`.

Run the checks in the game's own `npm test`. `display-engine contract add` writes this file:

```ts
import { describe, it } from 'vitest';
import { fpsPlayerChecks } from 'display-engine/contracts/fps-player/checks';
import { fpsPlayer } from './fps-player.ts'; // your FpsPlayerSim

describe('the fps-player module', () => {
  for (const c of fpsPlayerChecks) it(`${c.rule} ${c.name}`, () => c.run(fpsPlayer), 60_000);
});
```

## 3. What it must do

Each rule has a check with the same number. Quoted names such as `reach` are fields that a game sets in KDL. Their
meanings and defaults are in the names file. Never put one of these numbers in code.

### Names

- **N1** Both plugins are named `fps-player`, and list the contract's own commands and `weapon-view` record. `plugin` requires
  `kit-common`, `physics` and `ai`, and not `fps-enemy`. `content` has no systems.
- **N2** The component is `FpsPlayer`. It spreads the contract's fields (`...FPS_PLAYER_FIELDS`) and may add fields of its own: with `.state()` for what the module
  remembers, and without it for what a game may set in KDL.

### The player

- **P1** `fps-move` sets a walking direction that lasts until the next one. It walks at `speed`, reached within a third of a second. A direction longer
  than 1 counts as 1.
- **P2** A player acts only on commands from its own player number (`player`).
- **P3** `fps-jump` jumps, from the ground only. One sent in the air does nothing, and is not kept.
- **P4** A dead player ignores commands and stands still. The module raises `player-died`, once for each death. Whether a
  player who is brought back walks on is yours to choose.
- **P5** Each `fps-fire` and `fps-use` turns the body to the yaw it carries, in the same tick, so that others see where it aims. Yaw 0 looks along -z and grows to the
  left, so a quarter turn looks along -x. A body's
  heading 0 is along +z, as models face. Whether anything else turns the body is yours to choose.

### Shooting

- **A1** `fps-fire` fires the weapon in hand through kit-common's `fireWeapon`, from the player's eye and along the yaw and pitch that it carries. Pitch above 0
  looks up. The eye is `eye-height` of the `camera` record above the feet, or 1.6 m with no camera. `eyeHeight` gives the same number. The `eye` of `armed` is for
  entities with no camera, and does not count here.
- **A2** One `fps-fire` gives one shot at most. Sent on every tick, it fires as often as the weapon's `cooldown` allows. Whether one that comes a
  little early is dropped or kept is yours to choose.
- **A3** A player's shot with a weapon that has a `loudness` makes a noise that loud where the player stands. With `loudness` 0 there is none. Whether the
  pellets of one shot make one noise or several is yours to choose. Nobody else's shots
  make a noise here: the module that they belong to sees to that.
- **A4** `fps-switch` takes a carried weapon in hand: the one at `slot`, counted from 1, or the one `step` places on, wrapping round. A slot with nothing in it
  changes nothing. With both set, `slot` counts.

### Using things

- **U1** `fps-use` opens the door that the aim falls on first, with nothing solid before it, within `reach` of the eye, through kit-common's `openDoor` with the player as the one who opens it. Locks
  and keys follow from that. What else it works on is yours to choose.

### The same game every time

- **R1** The same seed and commands give the same state, also with two worlds in one program.
- **R2** Saving in the middle of a walk, a hunt or a fight and restoring goes on exactly as if nothing had happened.
- **R3** Nothing depends on `Math.sin` and its like, the clock or `Math.random`.

### The whole

- **W1** `FirstPersonBot`, which sees only what this contract offers, crosses two rooms and a door, and shoots the three targets on its way.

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
- **V6** `hud` sets these values each frame: `health` (0 to 1), `hp`, `max-hp`, `enemies` (the living with a `brain` that are hostile to the player) and `weapons` (carried), all whole numbers but the first. It also sets `ammo` (a
  number, or ∞ for no limit), `weapon` (the record's `text`, or its id), `items` (the text `item-<id>` of each, joined by commas) and `has-<id>`, which is 1 for each item held.
- **V7** When the player is hurt, `hud` flashes one element with the class `de-hud-flash` behind the HUD's layer. It stays unseen while the ui's root has the class
  `de-reduced-motion`. `flash` says how strong it is.
- **V8** Changing weapons and leaving the page part free every geometry, material, element and listener that they made.

## 4. How it fits with the rest

- **Physics** moves bodies. Set `move` (metres a second) and `jump` on `character-body` in the `step` stage, and never move a `Transform` yourself. Turning it is
  yours.
- **kit-common** owns weapons, ammunition, projectiles, doors, pickups, health, teams and death. Ask it, and do not keep your own copy.
- **The camera** belongs to the page. The simulation cannot see it, so the aim travels in the commands.
- **Enemies** find the player by its `noticeable`, its `team` and the noises it makes. Nothing here needs to know of them.
- **Sounds, sparks and score** hang on kit-common's events in KDL. This contract adds no events of its own.
- **Level rules and other modules** may hurt, move, kill or remove any entity at any time, between any two ticks. A player may walk on into another
  level as the same entity.

## 5. What it must never do

- Hold game state outside components, in a variable or a closure. A saved game would lose it.
- Name an asset, a key, a level or a text, or hold a tuning number.
- Import another kit than `kit-common`, or the other half of a first-person game.
- Import page code (`render`, `input`, `ui`) into the simulation half.

## 6. Limits

- One player to a world is what games use today. Several with different player numbers must work.
- Reloading, crouching and aiming down sights are not in the contract. A module may add them, with commands and records of its own.

## 7. Facts that have cost time

These are facts about the engine and the web, not advice on how to write the module.

- `Math.sin`, `cos`, `atan2`, `hypot` and `**` give different last digits in Node and in browsers. One is enough to make a recording end
  differently. `sameSin` and the others in `display-engine/core` do not. `npm run lint:boundaries` finds the banned ones in this
  repository.
- `kit-common` needs the `scene` and `physics` plugins, and `ai` needs `nav`. A test of your own lists them too, or its world does not start.
- A weapon with several pellets raises one `shot` event for each.
- Adding up tick lengths drifts: sixty sixtieths are not 1. A wait can end a tick late.
- `CharacterBody.velocity` and `grounded` are from the last tick. On the first tick of a level nothing is grounded yet.
- An entity that a component points to may be gone next tick. `alive(world, e)` is safe to ask about it.
- `world.events(Type)` gives a system the events it has not seen yet, so a system that runs earlier in the tick gets them a tick later.
  `sim.on` listeners hear them after the tick.
- A check that starts with the menus off has missed faults in the HUD before, because opening and closing menus redraws parts of the page.
