# E5: physics and character movement

- **Purpose:** Build phase E5: the `physics` module (Rapier world, body and collider components, state sync both ways,
  casts, events, layers, debug drawing, state save) and the character body. The third-person rig gains camera collision.
- **For:** The session that builds E5, and the phases that move things through walls and floors: E6's slices, the
  kits (E11, E13, E14) and navigation (E10).
- **Version:** 1, 2026-12-06. Status: built 2026-12-06 (sections 9 to 11).
- **Read first:** [the plan](../PLAN.md) sections 5.2, 5.4 and phase E5, [the data contract](E1-E2-data-contract.md)
  sections 4 and 5, and [the E4 design](E4-input-and-cameras.md) section 3. The plan marks the character body as
  Opus work; this note is its design. It changes no earlier note.

## 1. Summary

Physics is simulation code. Rapier runs inside the `physics` tick stage, owned by a resource of the sim, and the
world's components stay the truth: a body is made from its entity's components, and after each step the body's motion
is written back into them. Everything Rapier keeps that the components do not (contacts, sleeping, solver warm
start) goes into the snapshot as Rapier's own bytes, so a restored run continues exactly as an unbroken one.

Five decisions shape the rest:

1. **Rapier's deterministic build, loaded before the sim.** `@dimforge/rapier3d-deterministic-compat` 0.21.0
   embeds its WebAssembly, so the same import works in Node and in Vite, and its maths gives the same bits on every
   platform. Loading is asynchronous and `createSim` is not, so `await physicsPlugin()` loads Rapier and returns the
   plugin. Content configs, which need only the kinds and components, list `physicsContent` instead, as they list
   `inputContent`.
2. **E5 writes its own character body.** Rapier's `KinematicCharacterController` was tried first: with a capsule it
   will not climb a 0.25 m step with autostep set to 0.3 m. The engine's mover is collide-and-slide on Rapier shape
   casts with an explicit step-up, written so each limit is a number in KDL and each rule has a test (section 4).
3. **Colliders stand on the entity's origin, as shapes do.** A `collider` with no shape takes the entity's greybox
   `shape`, so a wall written as `shape "box"` plus `collider` collides where it is drawn. A collider with no
   `rigid-body` is fixed.
4. **Bodies are rebuilt from components, never patched.** Adding or removing a physics component marks the entity;
   the physics system remakes its body at the start of the next step. A removed component frees its body at once, so
   casts never hit an entity that has gone.
5. **The client half is one structural method.** `physicsPlugin()` returns a plugin with a `client(engine)` method
   that sets `engine.cameras.probe` and hands debug lines to `engine.debug`. It names no render type, so the layer
   rule holds; the render host calls it like any client plugin's.

## 2. Content

### 2.1. Components

Sizes are metres, angles degrees in KDL. Like `shape`, a collider's `size` is its bounding box, standing on the
entity's origin; `offset` moves it in the entity's frame.

| Component (KDL) | Fields |
|---|---|
| `rigid-body` | `type` `dynamic` \| `kinematic` \| `fixed` (arg); `mass` (0: from the colliders' density); `gravity-scale` (1); `linear-damping` (0); `angular-damping` (0.05); `ccd` (#false); `lock-rotation` (#false); `can-sleep` (#true). State: `velocity` vec3, `spin` vec3 (radians a second) |
| `collider` | `shape` `auto` \| `box` \| `sphere` \| `capsule` \| `cylinder` \| `cone` (arg; `auto` takes the entity's `shape`, a plane becomes a 0.1 m slab under y = 0); `size` (1 1 1); `offset`; `layer` ref `physics-layer` (none: the default layer); `sensor`; `friction` (0.5); `restitution` (0); `density` (1); `events` (#false: raise `collision` events) |
| `character-body` | `radius` (0.3); `height` (1.8); `step-height` (0.3); `max-slope` (45); `jump-speed` (5); `gravity-scale` (1); `air-control` (1); `push` (0, newtons on dynamic bodies it walks into); `layer`. State: `move` vec3 (wanted ground velocity, m/s, set by game systems), `jump` (a request, cleared when the step reads it), `velocity` vec3, `grounded` |

Sphere, capsule, cylinder and cone take their radius from `size.x / 2`. A collider on an entity with a
`character-body` is ignored with a warning: the character makes its own capsule. `Transform.scale` scales a
collider's size when its body is made; a later change needs the body remade (remove and add the collider).

### 2.2. Kinds

```kdl
physics-settings "default" skin=0.02 solver-iterations=4 {
    gravity 0 -9.81 0
}
physics-layer "player"
physics-layer "debris" {
    ignores "player" "debris"
}
```

| Kind | Fields |
|---|---|
| `physics-settings` | `gravity` vec3 (0 −9.81 0); `skin` (0.02: the gap a character keeps from surfaces); `solver-iterations` (4) |
| `physics-layer` | `ignores` list of refs to `physics-layer` |

Both are optional. With no `physics-settings "default"` the defaults above apply, so the engine content layer needs
no physics file and games without physics need not list the module. Layers get bits by id order after bit 0, the
default layer, which collides with everything; at most 15 named layers. Two colliders touch unless either layer
ignores the other.

### 2.3. Events

| Event | Fields | When |
|---|---|---|
| `collision` | `a`, `b` (entities, `a < b`), `started` | Two solid colliders begin or stop touching and either has `events` |
| `trigger` | `sensor`, `other`, `entered` | Something enters or leaves a sensor collider |
| `landed` | `entity`, `speed` (m/s, downward, at impact) | A character body touches walkable ground after being in the air |

Each tick's physics events are raised in ascending order of their first two fields, after the step.

## 3. The physics world

### 3.1. One tick

The system `physics` runs in the `physics` tick stage, after game systems in `step` have set velocities, transforms
and character `move`:

1. **Rebuild** marked entities, in ascending order: free the old body, and make a new one if the entity still has a
   collider, a rigid body or a character body, and a `Transform`.
2. **Push.** A fixed body whose `Transform` changed since the last pull is moved; a kinematic body is given the
   `Transform` as its next pose, so Rapier works out its velocity; a dynamic body whose `Transform` or `velocity` a
   system changed is teleported or given that velocity.
3. **Step** Rapier once, with the world's tick length.
4. **Pull.** Every dynamic body's pose goes into its `Transform`, its motion into `velocity` and `spin`.
5. **Events** from the step are raised.
6. **Characters** move (section 4), in ascending order. Each writes its `Transform` and gives its kinematic body the
   result as its next pose. They run after the step because Rapier only sees new or moved colliders in casts once a
   step has run, so a character never walks through a wall made this tick.

The system keeps the last values it wrote to each entity, which is how step 2 tells a system's change from its own.

### 3.2. Casts

```ts
const physics = physicsOf(world);          // the resource, inside or outside a system
physics.ray(from, dir, maxDistance, filter?)           // → { entity, point, normal, distance } | null
physics.sphereCast(from, dir, radius, maxDistance, filter?)
physics.overlapSphere(center, radius, filter?)         // → entities, ascending
physics.cameraProbe()                                  // → (from, to, radius) => clear distance
physics.bodies                                         // live Rapier bodies, for leak checks
interface CastFilter { layers?: string[]; exclude?: Entity; sensors?: boolean; dynamic?: boolean }
```

`dir` need not be unit length. By default casts skip sensors and hit everything else. The camera probe hits only
fixed bodies, so neither the player nor a crate swings the camera.

### 3.3. Save and restore

`save` returns Rapier's snapshot as base64 and each record's entity and handles. `load` frees the live world,
restores Rapier from the bytes, rebuilds the records, and takes the components, which the core has already restored,
as the last values written. The snapshot hash therefore covers every contact and sleeping body.

### 3.4. Debug drawing

`physics.debug = true` makes the frame system `physics-debug` (stage `render`) draw Rapier's debug lines through the
line sink the client half set. It reads the world and changes nothing.

## 4. The character body

A character is a kinematic body with a capsule of the character's radius and height, its feet on the entity's origin.
The mover casts a slightly smaller capsule, `skin` thinner all round, and stops each cast `skin` short of what it hits
along the hit's normal, so the drawn capsule just touches the floor and walls.

Each tick, with `g` the world's gravity times `gravity-scale`:

1. **Velocity.** On the ground, horizontal velocity is `move`; in the air it moves toward `move` by `air-control`.
   A `jump` on the ground sets vertical velocity to `jump-speed`. Gravity is added. `jump` is cleared.
2. **Horizontal move: collide and slide.** Cast along the move; at a hit, go up to it, remove the part of the rest
   that points into the surface, and cast again, up to four times. Between two surfaces the rest follows their crease.
   While grounded, a surface steeper than `max-slope` counts as a vertical wall, so sliding never climbs it.
3. **Step up.** While grounded, also try: cast up by `step-height`, slide the same move from there, then cast down.
   Take this result when it got further than step 2, the ground it lands on is walkable, and that ground is at most
   `step-height` above the feet.
4. **Vertical move.** Falling, cast down by the fall: walkable ground stops the fall and grounds the character;
   anything steeper is slid down. Rising, a ceiling stops the rise and zeroes vertical velocity.
5. **Snap.** A character that was grounded, is not rising and has lost the ground casts down by `step-height` and
   lands on walkable ground, so it walks down stairs and slopes instead of skipping off them.
6. **Write back** the position, the velocity actually moved (distance over the tick), `grounded`, and `landed` when
   the character came down from the air.

**Walkable ground.** A capsule resting on a step's edge gets the edge's normal, which looks steep. So when a cast's
normal is steeper than `max-slope`, a short ray straight down just either side of the contact point finds the real
surface, and that surface's normal and height decide.

**Speed.** Every move is a cast, so no speed passes through a wall: the tests run a character into a 0.1 m wall at
500 m/s. Dynamic bodies are obstacles; with `push` above 0 a character pushes what it walks into.

**Not handled in E5:** moving platforms carrying a character, crouching (changing height), and pushing a character
out of something that moved into it. Each is a kit-level need that E11 or E13 can add.

## 5. Camera collision

`engine.cameras.probe` gains a third argument, the radius, and the third-person rig two fields: `probe-radius`
(0.2 m) and `probe-return` (0.3 s). The rig keeps the clear arm length in its state: when the probe says less, the arm
shortens at once; when more, it eases back out over `probe-return`, so the camera does not jump as a pillar passes.
The physics plugin's client half sets the probe when the game has not set its own.

## 6. The sandbox

A new level `room` (earlier levels and their pictures stay): a floor and four walls, three stairs of 0.2 m, a 25 degree
ramp that can be walked and a 50 degree ramp that cannot, a 0.45 m ledge that is too high to step, a stack of four
dynamic crates, and a sensor pad. The player has a `character-body`; the sandbox's walk system sets its `move`, and a
new `jump` action (Space) and command set `jump`. The camera follows with the third-person rig, so walking against a
wall shows the camera pulling in. The hook reports the player's position and `grounded`, the crates' positions, the
trigger count and the camera's arm length.

## 7. Files

```text
packages/engine/src/physics/
  rapier.ts       loading Rapier
  components.ts   rigid-body, collider, character-body
  kinds.ts        physics-settings, physics-layer, the events, physicsContent
  layers.ts       layer bits and interaction groups
  world.ts        PhysicsWorld: records, sync, step, events, casts, save, debug lines
  character.ts    the mover
  plugin.ts       physicsPlugin(), physicsOf()
  index.ts
packages/engine/src/render/rigs/rigs.ts, scene/cameras.ts     probe radius and return
examples/sandbox/content/levels/room.kdl, prefabs/room-physics.kdl
tests/accept/physics.spec.ts
```

## 8. Tests that define done

In Node:

1. The kinds and components decode; an unknown layer name in `ignores` fails the content check.
2. **Settling.** A stack of five boxes is still after three seconds: every speed under 0.01 m/s and each box within
   2 cm of its place.
3. **Repeatability.** Two runs of the same scene give the same hash; a run saved and restored halfway and continued
   gives the same hash as an unbroken one.
4. **Character limits.** A character walks up a 0.25 m step and not a 0.4 m one (step height 0.3); up a 30 and a 40
   degree slope and not a 55 degree one (max slope 45); up and down a flight of stairs, grounded throughout the
   descent; into a wall at 50 and 500 m/s without passing it; a jump under a low ceiling stops at the ceiling; walking
   off a ledge falls and raises `landed`.
5. **Events and layers.** A character entering and leaving a sensor raises `trigger` twice; two layers that ignore
   each other pass through; `collision` events name both entities.
6. **Casts.** A ray and a sphere cast name the entity they hit, with point, normal and distance; the filter's
   `exclude` and `layers` apply.
7. **Leaks.** Despawning every physics entity, or loading another level, returns `bodies` to zero.
8. **Budget.** 200 dynamic boxes and 10 characters take under 4 ms a tick in Node, averaged over 300 ticks.
9. **Rigs.** The probe shortens the arm at once and lets it back out over `probe-return`.

In the browser (`npm run accept:physics`):

1. **Walking round the room.** Holding `KeyW` walks the player into the far wall, where it stops; walking up the
   stairs raises it by their height; the steep ramp and the high ledge stop it; the crates have settled.
2. **Camera collision.** With the player's back to a wall, the camera is nearer than the rig's arm and stays inside
   the room.
3. **Trigger.** Walking onto the pad counts one trigger.
4. A stored picture of the room after the crates settle.

## 9. What was built

| Part | Where |
|---|---|
| Loading Rapier's deterministic build (0.21.0) | `packages/engine/src/physics/rapier.ts` |
| `rigid-body`, `collider`, `character-body` | `physics/components.ts` |
| `physics-settings`, `physics-layer`, the `collision`, `trigger` and `landed` events, `physicsContent` | `physics/kinds.ts` |
| Layer bits and interaction groups | `physics/layers.ts` |
| `PhysicsWorld`: rebuild, push, step, pull, events, characters, casts, the camera probe, debug lines, save and restore | `physics/world.ts` |
| The character body's mover | `physics/character.ts` |
| `physicsPlugin()`, `physicsOf()`, the client half that sets the camera probe and the line sink | `physics/plugin.ts` |
| The probe radius and the arm that eases back out (`probe-radius`, `probe-return`) | `render/rigs/rigs.ts`, `scene/cameras.ts` |
| The sandbox's `room` level, the `hero`, a `jump` command and action, `KeyB` for debug lines | `examples/sandbox/` |
| Five browser checks | `tests/accept/physics.spec.ts` (`npm run accept:physics`) |

All of section 8 passes. In Node: tests 1 to 8 in `physics/physics.test.ts` (the budget test runs 200 boxes and 10
characters well under 4 ms a tick), test 9 in `render/rigs/rigs.test.ts`, and the room settling with its player
grounded in `examples/sandbox/src/room.test.ts`. In headless Chromium: the crates settle and a stored picture of the
room matches; holding `KeyW` crosses the pad (one trigger), climbs the stairs to 0.6 m and stops at the far wall; the
ledge stops the player and the 25 degree ramp does not; the 50 degree ramp stops it; with its back to a wall the
camera's arm shortens and the camera stays in the room. E3's and E4's pictures did not change.

## 10. Where it differs from the design

- **`ignores` is a child node.** A list field is written `physics-layer "debris" { ignores "player" "debris" }`, as
  every list in the content is; section 2.2 now shows it so.
- **A fixed collider needs no `Transform`.** A level spawn with no `at` has none, so a fixed collider without one
  sits at the origin, as its shape is drawn. A dynamic or kinematic body or a character without one is not made.
- **Edges count as ground only from below.** An edge under a steep cast normal is walkable only when it touches the
  bottom half-sphere of the capsule and the surface beyond is no more than the radius above the feet. Without that, a
  character that had walked off a ledge hung on its side face. A character rolls off an edge over at most its radius.
- **Dropping onto ground can lift.** The drop onto walkable ground may raise the capsule by up to `skin`, so a
  character that ends a step-up nearer a floor than `skin` is put back on top of it instead of floating inside it.
- **The physics world exposes `raw`**, Rapier's world, for what the module does not wrap yet. It is replaced on restore.
- **The sandbox room's player starts at z = 1.5**, not against the back wall, so the camera has room behind it, and
  `KeyB` turns debug lines on. The browser checks split the ledge and the steep ramp into two tests.
- **The engine-wide content reference lists the physics kinds and components**, beside scene and input.

## 11. What was not done

- Moving platforms that carry a character, crouching, and pushing a character out of a body that moved into it
  (section 4). Kinematic bodies push dynamic ones, but not characters.
- Joints, more than one collider per body (a child entity's collider makes its own body rather than joining its
  parent's), triangle meshes and height fields. E12's levels from maps will want the last two.
- A change to `Transform.scale` or to a collider's fields after its body is made does nothing until the component is
  removed and added again.
- Content reload does not reapply `physics-settings` or `physics-layer`; a page reload does.
- Debug lines are not exercised in the browser checks: they draw through `engine.debug`, which E3 checks, and Rapier's
  line buffers. `KeyB` in the room shows them.
- Character feel (speeds, jump height, gravity scale, air control) is tuned only as far as the tests need. It is
  Robert's to tune in the sandbox, as the plan's risk table says.
