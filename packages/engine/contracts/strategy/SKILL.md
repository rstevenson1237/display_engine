---
name: strategy-contract
description: What a real-time strategy module for display-engine must do and how it fits with the rest of the engine, so you can write one for a game. Use when a game needs units that take orders, gathering, building, training, fog of war or a side that wins.
---

# Contract: real-time strategy

- **Version:** 1 (`STRATEGY_CONTRACT`).
- **What you write:** a module in which sides order units, gather, build, train, fight, see part of the map, and win or lose.
- **What is fixed:** the names, the rules below and the tests. **What is yours:** everything else, such as the files, the systems, the
  state you keep and how you compute any of it. If you see a better way than any you have met, take it.
- **You are done when** every check passes, the game's own tests pass, and a person has played it.

The computer player is a contract of its own, `strategy-opponent`. It plays on any module that follows this one.

## 1. What is already there

Import these. Do not write your own versions.

| From | You get |
|---|---|
| `display-engine/contracts/strategy/sim` | The fields, records, commands and events of this contract, the `StrategySim` type and the scripted player `StrategyBot` |
| `display-engine/contracts/strategy` | The same, and the `StrategyView` type with its five parts, for the page |
| `display-engine/contracts/strategy/checks` | `strategyChecks`, the tests |
| `display-engine/kit-common/sim` | `Health`, `Team`, `damage`, `alive`, `hostile`, and the events `damaged` and `died` |
| `display-engine/nav` | Path finding on a grid (`NavAgent`, `setGoal`, `stopAgent`), `Steering`, `NavObstacle`, and the grid itself (`navOf`) |
| `display-engine/procgen/gen` | `heightAt`, the height of generated ground |
| `KIT_RTS_CONTENT` in `display-engine/content/node` | The keys and buttons, the camera record `overview` and the English names for the controls screen |

The reference pages for each are in the engine's `docs/reference/`. KDL records and components are in the game's own
`content-reference.md`, which `npm run content:build` writes from the plugins in `content.config.ts`.

## 2. What you hand over

Two objects, one for each half. The types say exactly what is in them.

- **`StrategySim`**, from simulation code: `content` (names only), `plugin` (with the systems), the ten components, and the functions through
  which other code acts (`order`, `place`, `train`, `cancel`) and looks (`canPlace`, `unit`, `building`, `stock`, `limit`, `sees`, `explored`,
  `defeated`, `match`). A HUD and a computer opponent use nothing else.
- **`StrategyView`**, from page code: `controls(input)`, `hud(ui, controls)`, `overlay(controls)`, `fog(controls)` and `minimap(ui, controls)`.

Run the checks in the game's own `npm test`:

```ts
import { describe, it } from 'vitest';
import { strategyChecks } from 'display-engine/contracts/strategy/checks';
import { strategy } from './strategy.ts'; // your StrategySim

describe('the strategy module', () => {
  for (const c of strategyChecks) it(`${c.rule} ${c.name}`, () => c.run(strategy), 60_000);
});
```

## 3. What it must do

Each rule has a check with the same number. Quoted names such as `fog-every` are fields that a game sets in KDL. Their
meanings and defaults are in the names file. Never put one of these numbers in code.

### Names

- **N1** Both plugins are named `kit-rts`, and list the contract's own commands, events and records. `plugin` requires `kit-common` and
  `nav`. `content` has no systems.
- **N2** The components are `RtsSide`, `RtsMap`, `RtsUnit`, `RtsArmed`, `Gatherer`, `Builder`, `ResourceNode`, `DropOff`, `RtsBuilding` and
  `Producer`. Each spreads the contract's fields (`...RTS_UNIT_FIELDS`) and may add fields of its own, marked `.state()`.

### Orders

`rts-order` and `order()` do the same thing, and so do the other three commands and their functions. The side of a unit or building is its kit-common `team`.

- **O1** A player commands only the side whose `player` is its number. Anything it sends for another side is ignored and costs nobody
  anything. `order()` returns how many units took the order.
- **O2** `move` walks to the point at the unit's `speed`, and fights nothing on the way. The order ends on arrival.
- **O3** Orders sent with `queue` run in turn after the ones a unit has. Any other order replaces them. `stop` clears them all and leaves
  the unit idle where it is.
- **O4** Units ordered together walk together, at the pace of the slowest, and arrive together. Each gets a place of its own near the goal, with some of
  `spacing` between bodies, and they do not cross: who was on the left stays on the left. The shape of the group is yours.
- **O5** `attack-move` walks to the point, fights each enemy that comes into its sight on the way, and walks on.
- **O6** `attack` goes after its target wherever that is, until the target is dead, and fires at nothing else. A unit that cannot attack walks to where the target was.
- **O7** `hold` fires at enemies in range and never leaves its place. It lasts until another order.
- **O8** An idle armed unit goes for an enemy in its `sight`, then goes back to where it stood. That is no order: `unit().order` stays empty.
- **O9** `rts-ordered` is raised once for each order, with the side and how many units took it. An order that nobody took raises nothing.

### Fighting

- **F1** A shot hits at once and always, every `cooldown`, for the weapon's `damage`, through kit-common's `damage` in the shooter's name. A
  building takes `building` times that. A unit faces what it fires at. Each shot raises `rts-fired`.
- **F2** `range` goes from a unit's centre to the edge of its target. A building's edge is its footprint, which turns with it.
- **F3** An armed building fires by itself, measured from its own edge. An unfinished one does not.
- **F4** The dead have no orders, take none, lie still and do not fire. A dead building does not train or finish what it was training.

### Gathering

- **E1** `gather` walks to the node, fills up to `carry` at `rate`, brings the load to a drop-off and goes back, until told otherwise. The
  side's stock grows when the load is home, with one `deposited`.
- **E2** It uses the nearest drop-off that is its own side's, is finished, and takes that resource.
- **E3** A node with nothing left is removed. The gatherer goes on to the nearest node of the same resource within `next-node`, and
  otherwise brings home what it holds and stops.

### Building

- **E4** `canPlace` snaps the point to `placement`, gives the height of the ground, and otherwise says why not: `type` (not a building), `outside` the
  map, `slope`, on another `building`, on a `resource`, or on ground that is `blocked`. It changes nothing.
- **E5** `rts-build` takes the cost at once, puts up an unfinished site with `site-health` of its health, sends the builders among the
  units to it, and raises `site-placed`. Otherwise it raises `refused` with `place`, `cost` or `type` (none of the units builds it), and costs nothing.
- **E6** A builder at the site finishes it in the type's `time`, divided by its `rate`. Health grows with the work, and damage taken meanwhile
  stays. `built` is raised once.
- **E7** More builders make it faster, each adding its own rate. Without one, nothing goes on. An unfinished building does not train, and `build` picks a site up again. A
  unit that cannot build walks there.

### Training

- **T1** `rts-train` takes the cost at once and puts the type in the producer's queue. One is trained at a time, in the type's `time`. The new unit
  stands just outside the building, on its side, and `trained` is raised.
- **T2** It raises `refused` once, and changes nothing, for a type the producer does not offer (`type`), a full queue (`queue`), a full
  side (`limit`) or too little stock (`cost`).
- **T3** `rally` gives a producer the point that its new units walk to.
- **T4** `rts-cancel` drops the last one in the queue and gives its whole cost back. The one in training goes on, unless it is the last.
- **T5** The unit limit counts the living and those in training. A type's `limit` says how much one counts.

### The ground

- **B1** Units and buildings stand at the height of the ground, however hilly. A building, finished or not, blocks its footprint for path finding, turned as
  it is, for as long as it stands.

### Sight

- **S1** A side sees what is within `sight` of its own living units and buildings, looked at again every `fog-every`. Outside the map counts as
  seen.
- **S2** Ground a side has once seen stays explored. Each side has its own.

### Winning

- **M1** A side has lost with its last building, or with its last unit and building when `lose` is `everything`. `side-defeated` is
  raised once for each.
- **M2** The match ends when one side is left. `match-over` names it, once.
- **M3** A newly loaded level starts a new match, unexplored.

### The same game every time

- **R1** The same seed and commands give the same state, also with two worlds in one program, and when a recording is replayed.
- **R2** Saving in the middle of a match and restoring goes on exactly as if nothing had happened: loads, queues, sites, cooldowns and all.
- **R3** Nothing depends on `Math.sin` and its like, the clock or `Math.random`.

### The whole

- **W1** `StrategyBot`, which sees only what this contract offers, gathers, builds, trains and takes an outpost.

### The page

No check in Node covers these. Test them in a browser, starting from the main menu at least once. The actions are named by the `rts-controls`
record, and the looks by `rts-view`.

- **V1** `controls` sends the contract's commands before the frame's ticks, for its own `player`, and never changes the world. The
  selection and the control groups are the page's: no command and no save holds them.
- **V2** `start()` makes the strategy camera active, looking at the player's own first building or unit, or at the point given, with nothing selected. After a
  save is loaded, the selection and the groups are empty too.
- **V3** A click selects what is under the pointer. A drag selects the player's own units in the box. With `add` held, both add to the selection, and a click
  on a selected unit takes it out. The dead leave the selection.
- **V4** The order button gives the order that the place suggests: attack an enemy that is shown, gather from a node, build at an own unfinished
  site, and otherwise move. With only producers selected it sets their rally point. `queue` held queues the order.
- **V5** A group key recalls its group. With `group-set` held it stores one. Pressed twice within `twice`, it also moves the camera there.
- **V6** A type's own key, or its button, trains it at the selected producer with the shortest queue, or starts placing it. While placing, `ghost` shows where it
  would stand and whether it may. The select button places it, and `cancel` or the order button stops.
- **V7** A pointer that rests within `edge` pixels of the view's side pans the camera, and stops when it leaves the page.
- **V8** `hud` sets these values each frame: the player's stock under each resource's id, `units`, `limit`, `selected`, `selected-name`, `queue` and
  `progress`. It shows a button for each type that the selection offers, with its name, cost and key, disabled while the side cannot
  pay or has no room. It also shows the selection box.
- **V9** `overlay` draws a disc in the side's colour under each unit and building that is shown, wider when selected, and also health bars, shot
  tracers and the ghost. All health bars together are one draw call.
- **V10** `fog` clears what the player sees now, dims what it has explored and darkens the rest. Enemy units show only where the player sees now. Enemy
  buildings show once the player has seen where they stand. Nothing the fog hides can be picked, or appears on the overlay or the minimap.
- **V11** `minimap` shows the ground, the fog, nodes, what is shown of each side, and what the camera sees. The left button moves the camera there, the
  right one orders the selection there.
- **V12** Leaving the page part removes all it added to the page, the scene and the document.

## 4. How it fits with the rest

- **nav** moves units. Give an agent a goal and leave its `Transform` alone. Turning it and its height are yours.
- **kit-common** owns health, teams, death and what happens to the fallen. Ask `alive` and `hostile`, and do not keep your own copy.
- **A level** holds one entity with `rts-map` and a `nav-grid`, and one with `rts-side` for each side. Its units and buildings join a side by
  their team, and buildings it places are finished.
- **A computer opponent** calls your functions between any two of your systems, and expects to be charged and refused as a player is.
- **Sounds, sparks and objectives** hang on your events in KDL. That is why each event is raised exactly once and in the tick it happens.
- **Level rules and other modules** may hurt, move, kill or remove any entity at any time, between any two ticks.

## 5. What it must never do

- Hold game state outside components, in a variable or a closure. A saved game would lose it.
- Name an asset, a key, a level or a text, or hold a tuning number.
- Import another kit than `kit-common`, or a computer opponent.
- Import page code (`render`, `input`, `ui`) into the simulation half.
- Let the simulation read the fog to decide what a player may do. Fog hides things on the page. Orders do not depend on it.

## 6. Limits

- A battle of fifty a side takes under 0.5 ms a tick on average for this module's own systems in Node, and no tick over 15 ms. No check
  measures this, so measure it.
- `sees`, `explored`, `unit` and `canPlace` are asked many times a frame. They must be cheap.
- Two sides is what games use today. More must work.

## 7. Facts that have cost time

These are facts about the engine and the web, not advice on how to write the module.

- `Math.sin`, `cos`, `atan2`, `hypot` and `**` give different last digits in Node and in browsers. One is enough to make a recording end
  differently. `sameSin` and the others in `display-engine/core` do not. `npm run lint:boundaries` finds the banned ones in this
  repository.
- Adding up tick lengths drifts: thirty thirtieths are not 1. A wait can end a tick late.
- A component added inside a system is there only after that system has run.
- Steering lets an agent with no goal step aside for others, but not one whose agent is marked `arrived`. Before that rule, a builder behind a
  crowd of idle workers stood still for good.
- The grid bakes a new obstacle on the next tick, so a path asked for in the tick a building goes up may still lead through it.
- An entity that an order points to may be gone next tick. `alive(world, e)` is safe to ask about it.
- An overlay or fog made in `frameEnd` misses the first frame that is drawn.
- Opening and closing menus redraws the HUD layer. Whatever you add to it must survive that. Checks that start with the menus off have missed this.
- Elements with the class `de-hud-item` are placed absolutely, so several of them in one place stack.
- Medium quality draws only 80 m, which limits how far the camera can pull back.
- A press near the corner of the page may land on the minimap, not on the ground.
