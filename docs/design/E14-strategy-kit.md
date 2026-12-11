# E14: the strategy kit and the skirmish

- **Purpose:** Design and build phase E14: `kit-rts` (the strategy camera, click and box selection, control groups,
  order queues, group movement in formation, buildings and placement, production, resources, fog of war, a minimap and
  a simple computer opponent), a batch renderer for health bars, and a skirmish game on generated terrain that runs at
  30 ticks a second.
- **For:** The session that builds E14, and the phases that build on it: E15 (saves and replays of the skirmish), E16
  (team colours by palette, sprite stand-ins, the 200-unit budget scene) and E17 (a strategy starter in `create-game`).
- **Version:** 1, 2026-12-10. Status: designed and built 2026-12-10 (sections 9 to 11).
- **Read first:** [the plan](../PLAN.md) sections 5.4, 8.2 and phase E14; [the E6 design](E6-greybox-slices.md) and
  [findings](../findings/E6.md) (the strategy slice this grows from); [the E10 design](E10-navigation-and-ai.md)
  sections 2 and 3 (grids, path agents, steering); [the E11 design](E11-first-person-kit.md) sections 1 to 3 (the kit
  pattern) and [the E13 design](E13-third-person-kit.md) (the same-in-every-engine angle maths).

## 1. Summary

`kit-rts` follows the other kits: a simulation half in `kit-rts/sim/` (`display-engine/kit-rts/sim`) and a view half
beside it (`display-engine/kit-rts`). Eight decisions shape it:

1. **Selection is the page's, orders are the sim's.** What a player has selected, and their control groups, live in
   the controls (the view half). Every order command names its units. Selection changes nothing in the game, so it is
   not saved, hashed or replayed, and two players never share it. The E6 slice kept selection in the sim; the kit
   does not.
2. **One order queue per unit.** A unit holds a list of orders (`move`, `attack-move`, `attack`, `gather`, `build`,
   `hold`). Orders sent with `queue` join the end; others replace the list. A unit with no order is idle and fights
   what comes into reach. `stop` empties the queue.
3. **Formations are slots fixed at the order.** A move order to many units lays out a box of slots at the goal, facing
   the way the group travels, and gives each unit the slot that keeps its place in the group (sorted by depth, then by
   side). The group walks at its slowest unit's speed, so it arrives together and keeps its shape on open ground. Each
   unit walks its own `path` agent to its slot, with E10's steering to keep apart.
4. **Combat has no physics.** Strategy weapons hit what they aim at after a cooldown, within range. A spatial hash of
   every living unit and building, made once a tick, answers "nearest hostile within r". Damage, death and teams are
   kit-common's `damage`, `Health` and `Team`; a unit's side is its team.
5. **Buildings are obstacles, not colliders.** A building blocks the nav grid with a box (`nav-obstacle` gains `size`),
   so placing one never rebakes the grid. A site starts at 10% health and grows to full as builders add progress.
6. **Costs, times and names are records.** An `rts-type` record per unit and building type holds its prefab, build or
   training time, costs, text and hotkey action. Producers and builders list type ids; the HUD's command card reads the
   same records.
7. **Fog is sim state, drawn by a shader.** Each side has a visible and an explored bit grid, updated a few times a
   second from its units' and buildings' sight, saved with the game. The view draws it as a texture blended over the
   ground, hides enemy units in fog and shades the minimap. The computer opponent does not read the fog (section 2.9).
8. **The computer opponent is a sim system.** It acts every `think` seconds on a `rts-ai` record (workers wanted, what
   to build, when to attack) through the same functions that player commands call. A match of two computer sides is
   therefore a pure Node run, which is the phase's acceptance.

The simulation runs at the game's `tick-rate`, 30 for the skirmish. Sim code uses `sameAtan2`, `sameSin`, `sameCos`
and `setYaw` from `display-engine/core` for every angle, and `Math.sqrt` rather than `Math.hypot`.

## 2. `kit-rts`, the simulation half

### 2.1. Records

```kdl
rts-resource "crystal" text="res-crystal" color="#60e0c0"

rts-weapon "rifle" damage=8 range=7 cooldown=1 building=0.6
rts-weapon "bow" damage=10 range=11 cooldown=1.6 building=0.4

rts-type "worker" prefab="worker" time=6 text="type-worker" action="train-worker" {
    cost "crystal" 50
}
rts-type "barracks" prefab="barracks" time=20 text="type-barracks" action="build-barracks" {
    cost "crystal" 150
}

rts-ai "normal" think=1 workers=8 attack-at=8 regroup=4 defend=18 {
    build "barracks" count=1 workers=5
    build "barracks" count=2 workers=8
    train "soldier"
    train "ranger"
}

rts-settings "default" fog-every=0.25 repath=0.5 acquire=0.5 spacing=0.4 placement=1 slope=14 site-health=0.1
```

| Record | Fields |
|---|---|
| `rts-resource` | `text` ref, `color` (for the HUD and minimap) |
| `rts-weapon` | `damage`, `range` m (centre to the target's edge), `cooldown` s, `building` (damage factor against buildings), `cue` ref (fired sound, optional) |
| `rts-type` | `prefab` ref, `time` s, `text` ref, `action` (the input action of its hotkey), `costs` list of `cost "<resource>" <amount>`, `limit` (counts against the side's unit limit; default 1 for units, 0 for buildings) |
| `rts-ai` | `think` s, `workers` wanted, `attack-at` (idle army units that start an attack), `regroup` (an attack that falls below this many falls back), `defend` m (an enemy this near a building of its own is attacked), `builds` list of `build "<type>" count= workers=` (wanted count once it has that many workers), `trains` list of `train "<type>"` (army types its producers keep training) |
| `rts-settings` | `fog-every` s, `repath` s (a chase sets a new goal this often), `acquire` s (idle units look for targets this often), `spacing` m (extra space between formation slots), `placement` m (building positions snap to this), `slope` degrees (the steepest ground a building stands on), `site-health` (fraction a new site starts with) |

### 2.2. Components

| Component | Fields (state in italics) |
|---|---|
| `rts-side "<team>"` | on a side's entity in the level: `player` (the command player that controls it; -1 for none), `color`, `ai` ref (`rts-ai`, empty for a person), `limit` (most units), `lose` (`buildings`: lost with its last building, `everything`: with its last unit and building), `stock` list of `stock "<resource>" <amount>`; *`defeated`*, *`think`* s, *`attacking`*, *`target`* point |
| `rts-map` | on one entity of the level: `size` vec2 m, `fog-cell` m. The area units, placement, fog and the minimap cover, centred on the entity |
| `rts-unit` | `type` ref (its `rts-type`), `speed` m/s (its own; the nav agent's speed changes with formations), `sight` m, `radius` m (selection, slots and range), `height` m (for health bars); *`orders`* list of `{ order x z target type queue }`, *`busy`* (what it is doing now: `idle`, `move`, `chase`, `fire`, `gather`, `build`), *`target`* entity, *`wait`* s, *`home`* point (where an `attack-move` resumes) |
| `rts-armed` | `weapon` ref (`rts-weapon`); *`wait`* s |
| `gatherer` | `rate` per second, `carry`, `reach` m; *`resource`*, *`held`*, *`node`* entity, *`phase`* (`to-node`, `gather`, `to-drop`) |
| `builder` | `types` list of `rts-type` refs it may build (`builds "<type>" …`), `rate` (progress factor) |
| `resource-node "<resource>"` | `amount` |
| `drop-off` | `resources` list (empty: all) |
| `rts-building` | `size` vec2 m (the footprint), `sight` m, `radius`; *`progress`* 0..1, *`done`*, *`placed`* (the obstacle and ground height are set) |
| `producer` | `types` list of `rts-type` refs (`trains "<type>" …`), `queue-limit`; *`queue`* list of type ids, *`progress`* s, *`rally`* point, *`rallied`* |

A prefab's `team` names its side. Spawned units take their producer's team; buildings take their builder's.

### 2.3. Commands and events

| Command | Fields | Does |
|---|---|---|
| `rts-order` | `units` list, `order` (`move`, `attack-move`, `attack`, `gather`, `build` (help with a site), `stop`, `hold`, `rally`), `x`, `z`, `target` entity, `queue` | the order for each unit the player's side owns; `rally` sets each listed producer's rally point |
| `rts-build` | `units`, `type`, `x`, `z`, `queue` | pays, places a site if the spot is free, sends the builders to it |
| `rts-train` | `building`, `type` | pays and queues the type if the producer offers it and the limit allows |
| `rts-cancel` | `building` | drops the last queued type and refunds it |

Events: `rts-ordered { side units order }`, `site-placed { entity type side }`, `built { entity type side }`,
`trained { entity type side building }`, `deposited { side resource amount }`, `rts-fired { attacker target }`,
`refused { side reason }` (a command that could not be done: `cost`, `limit`, `place`, `type`), `side-defeated
{ side }`, `match-over { winner }`.

Functions: `orderUnits(world, side, units, order)`, `placeBuilding(world, side, builders, type, x, z, queue)`,
`train(world, building, type)`, `canPlace(world, type, x, z)` (also used by the page's placement ghost),
`formationSlots(points, goal, spacing)`, `sideOf(world, e)`, `sideEntity(world, team)`, `stockOf(world, team,
resource)`, `canAfford`, `visibleTo(world, team, x, z)`, `exploredBy(world, team, x, z)`.

### 2.4. Systems

| System | Stage | Does |
|---|---|---|
| `rts-commands` | `before` | applies the four commands for the side whose `player` sent them |
| `rts-settle` | `before` | new units stand on the ground; new buildings snap to `placement`, stand on the ground and block their footprint |
| `rts-ai` | `before`, after `rts-commands` | every `think` s, each side with an `ai` decides (2.8) |
| `rts-orders` | `step`, before `nav-plan` | runs the head of each unit's queue: sets nav goals for moves and chases, starts gathering and building, pops finished orders |
| `rts-combat` | `step`, after `rts-orders` | builds the hash; finds targets for idle, holding and attack-moving units every `acquire` s; fires when in range and rested; stops a firing unit's walk |
| `rts-gather` | `step`, after `rts-combat` | gathers from nodes, carries to the nearest drop-off of the side, deposits |
| `rts-build` | `step`, after `rts-gather` | builders next to their site add progress and health; a finished site raises `built` |
| `rts-produce` | `step` | advances each producer's head; a finished one spawns at the building's edge toward its rally point and walks there |
| `rts-fog` | `after`, every `fog-every` s | each side's visible grid from sight circles, OR'd into explored |
| `rts-victory` | `after` | marks sides defeated; when one side is left, raises `match-over` once |

### 2.5. Orders in detail

- **move**: formation slot (2.6). Done on arrival or when the agent stops. Fights nothing on the way.
- **attack-move**: as move, but a unit that meets a hostile within its sight chases and fires, then walks on to its
  slot. Done on arrival.
- **attack**: chase the target, fire when in range. Done when it dies. A target outside sight for the chasing side is
  still chased (the order named it).
- **gather**: walk to the node, fill to `carry`, walk to the nearest finished drop-off of the side, deposit, go back.
  When a node runs out, the gatherer takes the nearest node of the same resource within 20 m, or goes idle.
- **build**: walk to the site's edge, add progress at `dt / time × rate` a tick. Done when the site is done.
- **hold**: stand; fire at hostiles within weapon range; never chase.
- **stop**: empty the queue, stand idle.

A unit stands in reach when its centre is within `reach` (gather), `range` (fire) or `radius` + 0.6 m (build) of the
other thing's edge: a building's edge is its footprint box, a unit's edge is its `radius`.

### 2.6. Formations

`formationSlots` takes the units' positions and the goal. The forward axis runs from the group's centre to the goal
(the last forward axis when they are already there). Columns = ceil(√n × 1.5) so a group is wider than it is deep;
spacing = twice the largest radius plus `spacing`. Units sort by how far forward they stand, are cut into rows of
`columns`, and each row sorts by how far right; slot k goes to unit k, so nobody crosses the group. A single unit takes
the goal itself.

### 2.7. Placement

`canPlace(world, type, x, z)` snaps x and z to `placement`, then refuses when the footprint leaves the `rts-map`, any
footprint corner or centre is steeper than `slope` or higher than 0.8 m from the others, it touches another building's
footprint or a resource node's radius plus 1 m, or a nav grid cell under it is blocked by the bake (cliffs, rocks). It
returns the snapped point or a reason. Units standing on the spot do not refuse it; they are pushed out by the grid
(an agent standing on a newly blocked cell walks to the nearest open one, as E10 does).

### 2.8. The computer opponent

Every `think` seconds, for a side with `ai`:

1. Idle gatherers go to the nearest node to the side's main drop-off.
2. While it has fewer workers than `workers` and a drop-off producer is idle, it trains a worker if it can pay.
3. For each `build` line whose `workers` it has reached and whose `count` it lacks (sites count), a free worker builds
   that type at the first free spot on rings round the main building, nearest the map centre first.
4. Each idle producer of army types trains the next `trains` type it can pay for, round robin.
5. An enemy unit within `defend` m of one of its buildings: idle army units attack-move there.
6. With `attack-at` idle army units, all of them attack-move to the nearest enemy building (or the nearest enemy unit
   when it has none). An attack whose army falls below `regroup` returns home and waits for `attack-at` again.

It knows where enemy buildings are without scouting; that is the simple opponent the plan asks for.

### 2.9. Fog

The fog grid covers the `rts-map` in `fog-cell` squares. Visible and explored are bit lists (30 bits to an int) per
side in the `RtsFog` resource, so they are saved and hashed. Units and finished or unfinished buildings see a circle of
`sight` m; height does not block sight. Only the view and `visibleTo` read the fog; the sim's own rules (targeting,
the computer opponent) do not, so a side is never blinded by bookkeeping and a match does not hinge on the fog's
timing.

## 3. `kit-rts`, the view half

- **`rtsControls(input, options)`**: `start(focus?)` makes the strategy rig active. Reads an `rts-controls` record that
  names the actions: `select` (left button: click or drag a box), `order` (right button: the order the place suggests:
  attack an enemy, gather from a node, build an own unfinished site, otherwise move), `add` (held: add to or remove from
  the selection), `queue` (held: queue orders), `group-set` (held with a group key: store), the `group` keys (recall;
  twice quickly also centres the camera), `attack-move` (then `select` on the ground), `stop`, `hold`, `cancel`
  (leaves a placement or attack-move mode). Each `rts-type`'s `action` trains it (a producer is selected) or starts
  placing it (a builder is selected). A placement ghost follows the pointer, green where `canPlace` allows and red where
  it does not; `select` places, `queue` keeps placing. Ground points come from marching the pointer ray over
  `heightAt`. Exposes `selection`, `groups`, `mode`, `hover` for the HUD and checks. Selects only the player's own
  units, or one own building, or one enemy thing to look at.
- **`rtsOverlay()`**: one instanced mesh of team discs under every unit and building (the ring is brighter and wider
  when selected, red-tinted for hostile), one instanced mesh of health bars, and shot tracers as one line buffer. The
  bars are the plan's batch renderer: one draw call for every bar, each bar a camera-facing quad whose fill, width and
  colour are instance attributes. A bar shows over a damaged unit or building, and over everything selected.
- **`fogView()`**: a grid mesh over the `rts-map` that follows the ground, drawn after it with a shader that reads the
  player's fog as a texture (visible: clear, explored: dimmed, unexplored: dark), sampled smoothly. Enemy units outside
  the visible grid are hidden; enemy buildings show once explored.
- **`rtsMinimap(ui, controls)`**: a canvas in the HUD layer: ground shades from the terrain once, the fog, resource
  nodes, units and buildings as side-coloured dots, the camera's view on the ground as an outline. `select` on it moves
  the camera there; `order` sends the selection there.
- **`rtsHud(ui, controls)`**: values `<resource>` (stock of each resource), `units` and `limit`, `selected` (count),
  `selected-name`, `queue` (the selected producer's queue length), `progress` (0 to 1, its head). A command card in the
  HUD layer: a button per type the selection can train or build, with its text, cost and key; disabled while it cannot
  be paid for. A click does what its key does. Clicks on the card or minimap never reach the game (E8).
- `render`: `CameraDirector.focusOn(point)` moves the active rig's focus (the minimap and group recall use it).

## 4. Changes to earlier modules

- `nav`: `nav-obstacle` gains `size` (vec2 m): above 0, it blocks that box (turned with the entity's yaw in quarter
  turns) instead of the circle.
- `render`: `CameraDirector.focusOn`.
- `package.json` (engine): entry points `./kit-rts` and `./kit-rts/sim`; `tools/boundaries` already knows the kit.

## 5. The skirmish

`examples/skirmish`, greybox shapes with team discs (E16 brings artgen units and palette colours).

- **Map:** generated terrain 160 m across, 4 m of gentle hills, with a nav grid of 1 m cells. Blue starts in the south
  west, red in the north east, each with a headquarters (a drop-off that trains workers), four workers, two soldiers
  and two crystal fields near it; a contested field in the middle.
- **Types:** worker (gathers, builds), soldier (rifle, sturdy), ranger (bow, longer range, frail), hall (the
  headquarters: a drop-off that trains workers), barracks (trains soldiers and rangers). Every number is in `content/rts.kdl` and the
  prefabs.
- **Levels:** `skirmish` (a person, blue, against the `normal` computer opponent, red), `battle` (fifty units a side,
  both computer sides, armies only: the Node acceptance and a performance scene), `drill` (the browser scenario: blue
  has workers, soldiers and a hall; red has an outpost of a barracks and three guards and no
  computer opponent).
- **Content:** `game.kdl` (`tick-rate=30`), `input.kdl` (play and menu contexts), `cameras.kdl`, `rts.kdl`,
  `prefabs/`, `levels/`, `ui/` (theme, flow, main, pause, settings, controls, won, lost, HUD), `text/en.kdl`,
  `audio.kdl`.
- **Page:** the kit's controls, overlay, fog, minimap and HUD; won and lost screens on `match-over`; `?level=` picks a
  level; the test hook reports units, selection, screen points, stock, fog,
  the overlay's draw calls and the recording for replay.

## 6. Checks

- **Node, kit-rts** (`kit-rts/sim/kit-rts.test.ts`): formation slots keep order and spacing and face the way of travel;
  a group arrives together and keeps its shape on open ground; queued orders run in turn and `stop` clears them;
  attack-move fights and walks on, move does not fight; hold never chases; gathering fills, carries and deposits, and a
  spent node sends the gatherer to the next; a site is placed only where `canPlace` allows, is paid for, builds at the
  builders' rate and blocks the grid; production pays, queues, refuses past the limit, spawns at the rally point, and
  cancel refunds; fog sees circles, keeps explored and is saved; a side with no buildings is defeated and `match-over`
  fires once; commands for another side's units do nothing.
- **Node, the acceptance** (`examples/skirmish/src/play.test.ts`): the `battle` level (fifty a side) runs to a winner;
  two runs give the same winner, tick and hash; the sim's mean tick is under 10 ms and its 99th percentile under the
  33 ms tick budget. The `skirmish` level with both sides on the computer opponent: each side builds a barracks and
  trains an army, one side wins inside twenty minutes of game time, the run repeats, and a run saved halfway and
  restored ends in the same state. A recording replays to the same hash.
- **Browser** (`tests/accept/skirmish.spec.ts`), on `drill`, with the mouse and keys only: drag a box round the
  soldiers, check the selection; recall a control group; right-click to move and see them go in formation; select a
  worker, place a barracks with its key and a click, see it built; select it, train a soldier with its key; attack-move
  the army into the outpost and win: `match-over` names blue and the won screen shows. Also: enemy units in fog are
  hidden and the fog texture changes as units move; a minimap click moves the camera; every health bar is one draw
  call; the recording replays to the same hash in the page and in Node; a picture of the start matches.

## 7. Not in this phase

- artgen units and buildings (tanks with turrets, creatures, buildings with stages): E16 with palette colours.
- Line-of-sight fog over hills, fog-aware computer opponents, scouting.
- Unit upgrades, research, supply buildings, walls, repairing, transports, flying units, multiplayer.
- Edge panning with the pointer (the rig pans with keys and the minimap).

## 8. Order of work

1. `nav-obstacle` size, `focusOn`, the kit's records, components and commands, orders and formations, with tests.
2. Combat, gathering, building, production, fog, victory, with tests.
3. The computer opponent; the `battle` level and the Node acceptance.
4. The view half: controls, overlay, fog view, minimap, HUD.
5. The skirmish page, its levels and screens; the browser checks; closing notes.

## 9. What was built

- **`kit-rts`, simulation half** (`packages/engine/src/kit-rts/sim/`): the records (`rts-resource`, `rts-weapon`,
  `rts-type`, `rts-ai`, `rts-settings`, and the view records `rts-controls` and `rts-view`), the components, the four
  commands and nine events of sections 2.1 to 2.3 (`components.ts`); shared helpers (`common.ts`); formation slots
  (`formation.ts`); order queues and the command system (`orders.ts`); placement, sites, building, training,
  gathering and settling on the ground (`economy.ts`); combat on a spatial hash (`combat.ts`); fog as saved bit lists
  (`fog.ts`); defeat and `match-over` (`victory.ts`); the computer opponent (`ai.ts`). Tests in `kit-rts.test.ts`
  (formations, group moves, queues and stop, side checks, attack-move against move, hold, gathering and the next node,
  placement and building, training with the limit, rally and refunds, fog saved and restored).
- **`kit-rts`, view half** (`packages/engine/src/kit-rts/`): `rtsControls` (click, Shift-click and box selection,
  control groups with a double press to centre, right-button context orders, attack-move, stop, hold, type hotkeys,
  the placement ghost from `canPlace`), `rtsOverlay` (instanced side discs, the batched health bars in one draw call
  with a billboard shader, tracers, the ghost), `fogView` (a ground-following mesh with a fog texture; hides enemy
  units in fog and enemy buildings until explored), `rtsMinimap` (ground, fog, dots, the camera's outline; left button
  moves the camera, right button orders) and `rtsHud` (values and the command card). `groundPoint` marches the pointer
  ray over the terrain.
- **Earlier modules:** `nav-obstacle` `size` boxes; `NavVersions`, a saved resource of each grid's obstacle version
  (section 10); `CameraDirector.focusOn`; entry points `./kit-rts` and `./kit-rts/sim`.
- **`examples/skirmish`**: greybox units and buildings with team discs on generated terrain at 30 ticks a second;
  levels `skirmish` (person against the `normal` opponent), `battle` (fifty a side) and `drill` (the browser
  scenario); menus, settings, controls, won and lost screens, sounds for shots, finished buildings and new units.
- **Checks:** `examples/skirmish/src/play.test.ts`: the battle runs to the same winner, tick and hash twice, with a
  mean tick of about 0.5 ms and a 99th percentile of about 2 ms here (budget 10 ms and 33 ms); two `normal` opponents
  play the skirmish to a winner in about eight minutes of game time, each building barracks and training armies, the
  same way twice and after a save and restore halfway; the drill is won with player commands and its recording
  replays. `tests/accept/skirmish.spec.ts` (`npm run accept:skirmish`): the start picture with red hidden in fog; the
  whole drill with the mouse and keys (box select, group store and recall, a right-click move in formation, a barracks
  placed with B and a click and built, a soldier trained with R, Shift-click into the group, a minimap click that
  moves the camera, A and a click into the outpost until blue wins, bars in one draw call), the page's recording
  replaying to the same hash in the page and in Node; the battle drawing every bar in one call.

## 10. Where it differs from the design

- **Restores and nav versions.** The skirmish's save-and-restore check found that nav rebaked its grids after a restore
  with obstacle version 0, while path agents kept the version they had checked, so they re-checked paths the unbroken
  run did not and the hash drifted. Nav now saves each grid's version (`NavVersions`) and restores it with the
  obstacle cover. Any game with moving `nav-obstacle`s gains this fix.
- **No tower.** Section 5 listed a tower (a building with a weapon). Combat is written for units; the drill's outpost
  is a barracks with guards instead. A defensive building is left for a game that needs one.
- **No `?ai=both`.** Making blue a computer side from the page would change game state outside a tick. The `battle`
  level shows two computer sides; the Node tests set both sides' `ai` before the first tick.
- **The won screen is not checked in the browser.** The drill runs with menus off in manual mode, so the check reads
  `match-over` and the match resource; the screens open from the same event with menus on.
- **Lists of types** are written `trains "worker" "soldier"` and `builds "barracks" "hall"` (one node holding the
  list), the content format's rule for lists of plain values.
- **`rts-order` gained `build`**, so builders can be sent to help with a site that already stands (the right button
  on an own unfinished building).
- **Group keys use G, not Ctrl.** Browsers keep Ctrl with a number for switching tabs and pages cannot stop it.
- **Gathered amounts are fractions** (rate × tick length each tick); the HUD shows whole numbers.

## 11. What was not done

- artgen units and buildings, palette team colours and the 200-unit budget scene: E16.
- Line-of-sight fog over hills, a fog-aware opponent, scouting, upgrades, supply buildings, repairing, defensive
  buildings, edge panning with the pointer. (Defensive buildings and edge panning: section 13.)
- The fog mesh and minimap sample the terrain once per level; a level whose ground changes while it runs would need
  them rebuilt.
- `nav` still uses `Math.hypot` and kit-fps, kit-common and procgen still use `Math.sin`/`cos`; the E15 cleanup
  Robert agreed covers them. New E14 sim code uses `sameSin`, `sameCos`, `sameAtan2`, `setYaw` and `Math.sqrt`.

## 12. Kit review, 2026-12-10

Played from the main menu, as a person plays it, the skirmish could not be won: the browser checks had all run with
menus off. Found and fixed:

- **The command card and the minimap vanished** when play started from the menu: the ui redrew the HUD layer with
  `replaceChildren`, deleting what kits had added to it. The ui now replaces only its own HUD cells.
- **Builders stalled for good** when an idle unit stood between them and the site: steering skipped idle agents, so
  they never gave way and the walker was pushed to a standstill. An idle agent with `steering` now steps aside for an
  agent that walks into it (and ignores other idle agents, so a still crowd stays still).
- **The opponent was invisible**: no minimap (above), red 147 m away in dark fog, and the start crystals outside the
  hall's 13 m sight. The hall now sees 20 m and the main menu says where red is.
- **Red's training could be heard**: `sound-on` cues fired for every side. `audioPlugin({ hears })` filters them; the
  skirmish passes its fog check.
- Sites now rise from the ground with their progress, and the card's buttons show their keys (`[B]`).
- A browser check now starts from the main menu, finds the card and minimap, and has the worker at the back of the
  group build a barracks that another worker stands in front of.
- Shared with every game: `ui.boot({ play })` names the level that Play starts, so the landing page's level links
  work with menus on; the kit games fill the window, keeping 960 × 600 only for checks (`?loop=manual`).

## 13. Kit gaps closed, 2026-12-10

Robert chose to close every medium gap the review found, in a second pull request.

- **Defensive buildings.** An `rts-armed` building fires once it is done, at the nearest hostile within its weapon's
  range plus half its longer side (`combat.ts`, `towerFires`). It is not a unit, so it never moves or takes orders.
  The skirmish's workers build a `tower` (key N).
- **Edge panning.** `rts-controls edge=` (pixels, default 10; 0 turns it off): the pointer resting at a side of the
  view moves the camera that way, through the new `engine.cameras.nudge(x, y)`, which adds to the active rig's move
  input for one update. It stops while dragging a box and when the pointer leaves the page.
- **The kit's content layer.** `KIT_RTS_CONTENT` (`display-engine/content/node`) holds the `play` and `menu`
  contexts, every action `rtsControls` reads by default, the menu actions, the `overview` rig and the "default"
  `rts-settings`, `rts-controls` and `rts-view`. A game lists it after `ENGINE_CONTENT` and replaces any record by id.
  The skirmish now keeps only its own training and building hotkeys.
- Not done: the names on a controls screen stay the game's text, because a later layer replaces a whole `language`
  record, so a kit layer cannot add texts without the game losing them.

## 14. Command card and scenarios, 2026-12-11

Robert found two more things playing from the main menu.

- **The command card's buttons were drawn on top of each other.** They carried the ui's `de-hud-item` class, which
  places a HUD cell absolutely, so every button sat on the same spot and their labels ran together over the progress
  bar. The buttons are now plain buttons in the card's row, which wraps instead of growing wider than half the view,
  so it stays clear of the bottom corners (the selection's name and the minimap). A browser check now measures the
  buttons against each other, the minimap and the HUD cells.
- **The drill and the skirmish felt the same.** The levels always differed as section 5 designed them (the drill: a
  small field, more crystal, an outpost and no opponent that thinks; the skirmish: a wide valley against the `normal`
  opponent), but the main menu only told the skirmish's story, and `?level=drill` showed it too, with a button that
  said "Start the skirmish". The main menu now offers the three scenarios, each with its own briefing (`brief-<level>`
  screens, whose button plays that level); `?level=` opens the briefing of the level it names. The HUD shows an
  objective from the `objective-<level>` text; in the drill it walks through three steps as the player gets there
  (workers on the crystal, a finished barracks, then the outpost: `objective-drill-<step>`). A level may have its
  own end screens (`won-drill`, `won-battle`, `lost-battle`); the others share `won` and `lost`.
- **Crystals were never missing from the drill.** It has three fields, a short walk west of the hall and inside its
  sight; the skirmish has eight at each base and five in the middle, so its minimap shows many more dots.
- Not done: the world behind the main menu is still the game's start level (the skirmish) whichever briefing opens,
  because `ui.boot` loads the start level for every game.
