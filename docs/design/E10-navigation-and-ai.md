# E10: navigation and AI

- **Purpose:** Build phase E10: the `nav` module (grid pathfinding with A*, flow fields, moving obstacles, navigation
  meshes through Recast) and the `ai` module (steering and separation, a state machine, a small behaviour tree, sight
  and hearing), with debug drawings for both.
- **For:** The session that builds E10, and the kits that move enemies and units (E11, E13, E14) and the level
  builders that make terrain walkable (E12).
- **Version:** 1, 2026-12-09. Status: built 2026-12-09 (sections 8 to 10).
- **Read first:** [the plan](../PLAN.md) sections 4.1 (decision 4), 5.1, 5.4 and phase E10, and
  [the E5 design](E5-physics-and-character.md) sections 2 and 4 (colliders and the character body, which nav reads and
  drives). The plan marks flow fields and steering as Opus work, so this note covers them in more depth than the
  rest. It changes no earlier note.

## 1. Summary

Navigation and AI are simulation code. They run inside ticks, read only the world and the seeded random numbers, and
change only components. Six decisions shape the rest:

1. **Everything nav knows about the level is derived from the level, and none of it is saved.** A `nav-grid` or
   `nav-mesh` component on an entity marks an area to bake. The bake reads the solid colliders and the generated
   terrain already in the world, on the first tick after they appear. Baked grids, flow fields and Recast meshes
   are rebuilt after a restore. What is saved is the agents' own state: goal, path, waypoint and velocity. So a save
   holds no Recast bytes and no grid, and a replay cannot depend on a cache.
2. **Grid search, flow fields and agents are plain TypeScript; Recast is used only for meshes.** The grid code is
   small, exact and easy to test against a brute-force search. Recast (`recast-navigation` 0.44.0, WebAssembly
   embedded in its compat build, so the same import works in Node and Vite) builds multi-level meshes such as a room
   with stairs, which a 2D grid cannot describe.
3. **One agent pipeline, four systems in the `step` stage.** `nav-plan` finds paths, `nav-follow` turns the path or
   flow field into a wanted velocity, the ai module's `steer` adds separation and slows crowds at the goal, and
   `nav-move` applies the result: through the character body's `move` when there is one, otherwise by moving the
   `Transform` and sliding along blocked grid cells. The physics stage then runs after all of them.
4. **Agents with the same goal share one flow field.** A flow field is keyed by its grid, the goal cell and the
   grid's obstacle version. A small cache (`nav-settings` `flow-fields`, default 8) keeps the newest. 200 agents
   ordered to one point cost one field, not 200 searches.
5. **Behaviour is code, its numbers are content.** State machines and behaviour trees are rules of the game, so by
   PLAN.md 6.1 they are TypeScript. `defineMachine` and `defineBehaviour` each return a system, which the game lists in
   its plugin like any other. The component on the entity names which machine or tree runs it, and the tuning
   (speeds, ranges, patrol points) is in KDL.
6. **Sight uses physics when it is installed.** A sight check casts a physics ray to the target. Without the physics
   plugin it walks the nav grid instead, and with neither it sees through everything. Hearing reads `noise` events.

## 2. The `nav` module

`display-engine/nav`, layer simulation, simulation rules (already in `tools/boundaries/config.ts`). Content configs
list `navContent`; sims and pages take `await navPlugin()`, which loads Recast first, like physics.

### 2.1. Components

```kdl
prefab "field" {
    nav-grid size=40 40 cell=0.5 radius=0.3 climb=0.3 height=1.8 max-slope=40
}
prefab "rooms" {
    nav-mesh size=12 4 12 cell=0.1 radius=0.3 climb=0.3 height=1.8 max-slope=45
}
prefab "runner" {
    nav-agent speed=3 radius=0.3 mode="flow" arrive=0.3
    steering weight=1.5 range=1 accel=20
}
prefab "cart" {
    nav-obstacle radius=0.8
}
```

| Component | Fields |
|---|---|
| `nav-grid` | `size` vec2 (metres along x and z, centred on the entity); `cell` m (0.5); `radius` m (0.3: agents keep this far from walls); `climb` m (0.3: a solid lower than this does not block); `height` m (1.8: a solid wholly above this does not block); `max-slope` angle (40°: steeper terrain blocks) |
| `nav-mesh` | `size` vec3 (the box to bake, centred on the entity, bottom at its origin); `cell` m (0.1); `cell-height` m (0.05); `radius`, `climb`, `height`, `max-slope` as above |
| `nav-agent` | `speed` m/s (3); `radius` m (0.3); `mode` one of `path`, `flow`, `mesh`; `arrive` m (0.3); `accel` m/s² (0: at once); state: `goal` vec3, `moving` bool, `arrived` bool, `path` list of vec3, `waypoint` int, `version` int, `velocity` vec3, `wanted` vec3, `replan` bool |
| `nav-obstacle` | `radius` m (0.5): the cells it covers block grid agents while it stands there |

An agent of mode `path` or `flow` uses the first grid whose area holds it; `mesh` uses the first mesh. Games set a goal
with `setGoal(world, entity, point)` (or the `nav-goal` level-rule action), which sets `goal`, `moving` and `replan`,
and stop one with `stopAgent`.

### 2.2. The grid and the bake

A `NavGrid` is a width × depth array of cells with a cost each (0 blocked, otherwise a multiplier, 1 by default) and
a count of the moving obstacles on each. Baking a grid:

1. For each cell, the ground height is the generated terrain under its centre (`heightAt`) or the grid entity's own
   height. A cell whose terrain slope is above `max-slope` is blocked.
2. Every solid collider (not a sensor, not on a `dynamic` or `kinematic` body) with a box, sphere, capsule, cylinder or
   cone shape (`auto` takes the greybox `shape`, as physics does) blocks the cells whose centres fall inside its
   footprint grown by `radius`, unless its top is no higher than ground + `climb` or its bottom is above ground +
   `height`. Rotated boxes are tested in their own space. Planes never block.
3. The bake runs in `nav-bake` (stage `before`) when a grid component is added, when a collider is added or removed
   inside its area, and after every restore.

**A\*** works on 8 neighbours with octile distances times the cell's cost. A diagonal step needs both side cells open,
so no path cuts a corner. Ties in the open list break on lower `h`, then lower cell index, so every run expands the
same cells. The path is then pulled tight: waypoints are dropped while a straight line between their neighbours stays
on open cells (a supercover walk, which visits every cell the line touches). The last waypoint is the goal itself.
A goal on a blocked cell moves to the nearest open cell (a breadth-first ring search); no open cell in reach raises
`nav-failed`.

### 2.3. Flow fields

A flow field is one Dijkstra search outward from the goal cell over the same 8-neighbour rules, giving each open cell
its cost to the goal, then a direction per cell: toward the neighbour with the least cost, with the corner rule. An
agent in `flow` mode reads the direction of its cell and blends it with the direction of the cell it is heading into
by its position across the cell, so a crowd fans out instead of moving in 8 headings. Within one cell of the goal, or
with a clear straight line to it on the grid, it heads for the goal directly.

Fields are cached by `(grid, goal cell, obstacle version)` in a list of at most `flow-fields`, newest last; a lookup
moves its entry to the end. The cache is not saved: a restored run rebuilds the same field from the same inputs.

### 2.4. Moving obstacles

In `nav-obstacles` (stage `before`, after the bake) every `nav-obstacle` stamps the cells within its radius into its
grid's obstacle counts. If any count changed, the grid's `version` goes up. A `path` agent whose remaining path
crosses a cell that is now blocked replans; `flow` agents get a new field from the cache on their next lookup.
`mesh` agents do not see moving obstacles: Recast's tile cache is not used, and their steering keeps them apart.

### 2.5. Meshes through Recast

The bake collects triangles from the same solid colliders (each as its box, which is how the greybox stairs and
platforms are made) plus the generated terrain inside the area at its own resolution, and builds a solo mesh with
Recast's generator. `nav-plan` asks Detour for a straight path (`computePath`); a result whose last point is further
than `arrive` from the goal is a partial path and raises `nav-failed`, and the agent walks the partial path. Recast's
objects are freed when the mesh component goes, and on dispose.

### 2.6. The agent systems (stage `step`)

| System | Does |
|---|---|
| `nav-plan` | For each moving agent with `replan`, finds a path (`path`, `mesh`) or checks the goal (`flow`). At most `plans-per-tick` (default 32) in id order; the rest wait a tick |
| `nav-follow` | Sets `wanted`: toward the current waypoint, or along the flow field, at `speed`, slowing within `speed × 0.3` s of the goal. Advances `waypoint` within `radius` of it. Stops the agent and raises `nav-arrived` within `arrive` of the goal |
| `steer` (ai) | Sets `velocity` from `wanted` plus separation, limited by `accel`; see 3.1. Without `steering`, `nav-move` takes `wanted` as it is |
| `nav-move` | With a `character-body`, sets its `move`. Otherwise moves the `Transform` by `velocity × dt`, keeping a grid agent off blocked cells by trying x and z alone, and following the path's heights for a mesh agent. Turns the entity to face its velocity |

### 2.7. Settings, events and the action

```kdl
nav-settings "default" plans-per-tick=32 flow-fields=8
```

Events: `nav-arrived { entity }`, `nav-failed { entity }`. Action: `nav-goal entity="<name or @field>" to="<name>"`, or
`at=x y z` instead of `to`.

## 3. The `ai` module

`display-engine/ai`, layer simulation, simulation rules. It requires the nav plugin, because `steer` runs between two
of nav's systems. `aiPlugin` is plain data (no WebAssembly).

### 3.1. Steering and separation

`steering weight=1.5 range=1 accel=20 crowd=#true`. Each tick `steer` puts every agent in a spatial hash
(`SpatialHash` in core, cell = the largest `range`), then for each moving agent in id order:

- **Separation:** for each neighbour closer than the two radii plus `range × 0.5`, a push away from it, growing as
  the gap closes, summed and scaled by `weight × speed`. A stopped neighbour pushes too, so movers flow round a
  crowd that has arrived.
- **Crowd arrival:** with `crowd`, an agent touching a stopped agent that had the same goal stops as well, and raises
  `nav-arrived`. A crowd ordered to one point therefore fills a disc round it instead of jostling for the centre.
- The new velocity moves toward `wanted + separation` by at most `accel × dt`, and is capped at `speed`.

Why this passes a narrow gap: the flow field points every agent at the gap, separation spreads them across its width,
and `nav-move` slides them along its sides instead of stopping them. Because agents are visited in id order and every
sum is in that order, the result repeats bit for bit.

### 3.2. State machines

```ts
export const guard = defineMachine('guard', {
  initial: 'patrol',
  states: {
    patrol: { enter, tick: (c) => (seen(c) ? 'chase' : undefined) },
    chase: { tick: (c) => (lostFor(c) > 60 ? 'patrol' : undefined) },
  },
});
```

The `brain machine="guard"` component holds `state` and `since` (the tick it entered). `defineMachine` returns a system
(stage `before` by default) that, for each entity whose brain names this machine, runs the state's `tick` and, when it
returns another state, runs `exit` then `enter`. A brain with no state starts in `initial`. An unknown state name
throws, naming the machine.

### 3.3. Behaviour trees

```ts
export const sentry = defineBehaviour('sentry', selector(
  sequence(condition('sees-intruder', seesIntruder), action('chase', chase)),
  action('patrol', patrol),
));
```

Nodes: `sequence`, `selector`, `invert`, `condition` and `action`. Leaves return `success`, `failure` or `running`.
The tree is reactive: it runs from the root every tick, so a higher branch takes over as soon as its condition
holds. Memory lives in the entity's components, never in the tree. The `behaviour tree="sentry"` component records the
last leaf that ran and its status, for the inspector and checks.

### 3.4. Sight and hearing

| Component | Fields |
|---|---|
| `sight` | `range` m (12), `fov` angle (110°), `eye` m (1.6), `every` ticks (3), `team` int (0); state `seen` list of entities |
| `hearing` | `range` m (12); state `heard` entity, `heard-at` vec3, `heard-tick` int (-1) |
| `noticeable` | `eye` m (1): the height looked at; `team` int (0): sight ignores its own team |

`senses` (stage `after`, so it sees positions after physics) checks every `every` ticks, staggered by entity index so
a crowd of watchers spreads its rays over ticks. A target is seen when it is within range, within half the `fov` of
the entity's facing (+z turned by its rotation), and the line from eye to eye is clear. A new sighting raises
`spotted { entity, target }`; a target no longer seen raises `lost`. `makeNoise(world, at, loudness, source)` and the
`make-noise` action raise `noise { source, at, loudness }`; a hearer within `min(range, loudness)` of it stores it
and raises `heard { entity, source }`.

## 4. Debug drawings

Both plugins have a client half like physics: `client(engine)` takes the render host's debug lines. With
`navOf(world).debug` on, `nav-debug` (stage `render`, reads only) draws blocked cells as crosses, each agent's
remaining path, the newest flow field's arrows every few cells, the mesh's polygon edges and each obstacle's circle.
With `aiOf(world).debug` on, `ai-debug` draws each sight cone and a line to each seen target.

## 5. The sandbox

- **`crowd` level:** a 40 m field split by a wall with a 2 m gap, a `nav-grid` over it, 200 runners (a spawn grid)
  on one side and a rule that sends them to a point on the other side when the level loads. A cart, a `nav-obstacle`
  moved by a sandbox system, crosses the gap's approach. Debug drawing on. The page's hook reports how many have
  arrived.
- **`patrol` level:** the room's floor, walls and stairs with a `nav-mesh`, and a guard run by a state machine: it
  patrols from the floor up the stairs to the platform and back, chases a `noticeable` player when it sees one, and
  goes back to patrolling when it has lost them for two seconds. The player walks with the room's controls.

## 6. Checks

- **Node, nav:** A\* lengths equal a brute-force Dijkstra on 300 random maps with costs; hand-drawn maps with known
  shortest paths (a maze, a corner that must not be cut, a goal behind a wall); flow directions decrease cost
  everywhere; a moving obstacle makes a path agent replan; the bake blocks the right cells for a rotated box.
- **Node, the acceptance:** 200 flow agents pass the 2 m gap and all arrive within 900 ticks on the goal side, with
  the sim's mean tick under 4 ms; a second run gives the same state hash; a run saved halfway and restored ends with
  the same hash. A mesh path in the sandbox's `room` level climbs the stairs from the floor to the platform, and none
  reaches the 0.45 m ledge.
- **Node, ai:** separation keeps two agents apart; a machine changes state and runs `exit` and `enter` once; a
  behaviour tree picks its first branch whose condition holds; sight sees in front, not behind, not through a wall;
  hearing respects range and loudness.
- **Browser:** `tests/accept/nav.spec.ts` loads `crowd`, steps it until every runner arrives, and checks the count
  and that debug lines were drawn; loads `patrol` and checks the guard reaches the platform on the mesh.

## 7. Not in this phase

- **Labels over characters,** which E8 left undone. E10's debug shows state through lines and the test hook, not
  through world labels; the first kit with enemies (E11) or the strategy kit's health bars (E14) is the better home.
- Off-mesh links (jumps, ladders) and Recast's tile cache for moving obstacles on meshes.
- Formations: the strategy kit (E14) gives units their own slots and uses `path` agents or one field per slot group.

## 8. What was built

- **`nav`** (`packages/engine/src/nav/`): `NavGrid` with A*, line tests and path pulling (`grid.ts`), a keyed heap
  (`heap.ts`), `FlowField` and `FlowCache` (`flow.ts`), the bake from colliders and terrain (`bake.ts`), `MeshNav` over
  Recast 0.44.0 (`mesh.ts`, the only file that names Recast), and the plugin: the `nav-bake`, `nav-obstacles`,
  `nav-plan`, `nav-follow`, `nav-move` and `nav-debug` systems, `setGoal`, `stopAgent`, `navOf`, the `nav-goal` action
  and the client half (`plugin.ts`). `navContent` for content configs, `await navPlugin()` for sims and pages.
- **`ai`** (`packages/engine/src/ai/`): `steering` and the `steer` system, `defineMachine` with `brain`,
  `defineBehaviour` with `sequence`, `selector`, `invert`, `condition` and `action`, `sight`, `hearing`,
  `noticeable`, `makeNoise` and the `make-noise` action, `ai-debug` (sight cones), `aiContent` and `aiPlugin()`.
- **`core`**: `SpatialHash` (PLAN.md 5.4 lists it in core).
- **Sandbox:** the `crowd` and `patrol` levels, `content/prefabs/nav.kdl`, the guard machine as its own plugin
  (`src/sim/guard.ts`, `sandbox-guards`, so sims without nav and ai still run the sandbox's rules), nav and ai debug
  lines on in those two levels, and `info.nav` in the hook.
- **Checks:** `nav/grid.test.ts` (known maps, 300 random maps against brute force, flow fields, the cache),
  `nav/crowd.test.ts` (the acceptance: 200 runners through a 2 m gap, about 1,430 ticks at 60 a second and 0.7 ms a
  tick here; same hash twice and through a save and restore; obstacle replanning; the bake of a turned box),
  `ai/ai.test.ts`, `examples/sandbox/src/nav.test.ts` (the room's stairs on a mesh, the guard's rounds and chase, the
  crowd level) and `tests/accept/nav.spec.ts` with the picture `nav-crowd.png`.

## 9. Where it differs from the design

- **Steering adds to `wanted`, not `velocity`.** `nav-agent` gained `accel`; `nav-move` turns `wanted` into
  `velocity` at most `accel × dt` at a time. So `steer` never needs last tick's velocity overwritten by `nav-follow`,
  and an agent with no `steering` still accelerates. `steering` has `weight`, `range` (default 0.3 m) and `crowd`.
- **Crowd arrival needed two more rules.** Stopping on touching any arrived agent froze the single file coming out of
  the gap back through the gap. Stopping only where touching left a sparse, branching crowd that the last runners
  could not reach. What works: an agent stops on touching an arrived agent with the same goal that stands between it
  and the goal, only inside the disc that the arrived agents plus one would fill (`arrive + spacing × (√(1.6n/π) +
  0.5)`), and arrived agents still give way to neighbours, so newcomers press the crowd together. The disc assumes open
  ground round the goal; a goal against a wall fills less of it.
- **Flow sampling is bilinear** over the four nearest open cell centres the agent's cell can step to, rather than a
  blend with the next cell; it is simpler and needs no heading.
- **Round shapes bake as their boxes,** in grids and meshes alike: a cylinder blocks the square round it.
- **`nav-goal` takes `prefab=`** to order every agent made from a prefab, which is how the crowd level orders 200
  runners from one rule.
- **The crowd acceptance allows 1,800 ticks,** not 900. The crowd needs about 1,430 at 60 ticks a second: the gap
  passes about ten runners a second.
- **A moving obstacle rebuilds flow fields often.** The crowd level's cart changes the grid's cover whenever it
  crosses a cell edge, so the field is rebuilt then (139 fields in 450 ticks). Each costs about a millisecond on an
  80 × 128 grid; a game with many obstacles would want fields that patch the changed cells.

- **`display-engine/nav/grid`** (added in 0.3.0, issue 41) exports `NavGrid`, `FlowField` and `FlowCache` alone, from
  `nav/pure.ts`. Costs are 32-bit floats, so a cell may cost 2.2; an open cell must cost at least 1.

## 10. What was not done

- Labels over characters (E8's leftover) stay undone: section 7.
- Off-mesh links, Recast's tile cache, and moving obstacles on meshes.
- Mesh agents without a character body follow the path's heights rather than a sampled floor.
- No world-label or inspector view of brain states: the hook's `info.nav.guard` and the debug lines carry them for now.
