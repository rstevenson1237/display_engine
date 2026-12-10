# E13: the third-person kit and the arena

- **Purpose:** Build phase E13: `kit-tps` (camera-relative movement, the spring-arm camera with target lock, melee
  attacks timed from clip data, enemy behaviour and a HUD) and a small arena game with waves of enemies built on it.
- **For:** The session that builds E13, and the phases that reuse its parts: E14 (the strategy kit, which shares
  `kit-common`), E15 (replays, which grow from this phase's replay check) and E16 (effects on swings and hits).
- **Version:** 1, 2026-12-10. A short note: the plan marks E13 as a Sonnet phase with no Opus design step. Status: built
  2026-12-10 (sections 7 to 9).
- **Read first:** [the plan](../PLAN.md) sections 5.4 and phase E13, [the E11 design](E11-first-person-kit.md)
  sections 1 to 3 (the kit pattern this phase copies), [the E4 design](E4-input-and-cameras.md) section 3 (rigs) and
  [the E6 findings](../findings/E6.md) section 4.

## 1. Summary

`kit-tps` follows `kit-fps` exactly: a simulation half in `kit-tps/sim/` (`display-engine/kit-tps/sim`) and a view
half beside it (`display-engine/kit-tps`). Five decisions shape it:

1. **A swing lasts as long as its clip.** A `melee-attack` record holds the numbers (damage, reach, arc, the hit
   window as fractions of the swing, the cooldown after it). The swing's length is the duration of the attacker's
   `attack` clip in its `model` record (written by `art:sync` from artgen's export), divided by its animator's rate.
   An attacker with no model uses the record's `duration`. Hits land only inside the window, once per target a swing.
2. **Commitment makes movement matter.** An attacker turns to its target when the swing starts and then holds that
   facing. Stepping out of reach or out of the arc before the window opens avoids the hit. A hit staggers a fighter
   that can be staggered: its swing is cancelled and it stands for its `hurt` clip.
3. **Lock is sim state, the camera follows it.** `tps-lock` carries the camera's yaw; the sim picks the hostile nearest
   that aim within `lock-range`, keeps it while it lives and stays within range, and moves to the next nearest when it
   dies. A locked player faces its target, so swings aim at it. The view half tells the camera director where the
   target is each frame; the third-person rig turns its yaw toward it.
4. **The camera's spring arm is E5's probe.** The third-person rig already shortens its arm when a ball cast from the
   pivot meets a fixed body. This phase adds nothing to it except the lock, and proves it in the browser: every frame
   of a play-through and of a full orbit against a wall, the camera stands in free space with a clear line to the
   pivot.
5. **Waves are the game's, not the kit's.** The arena's `wave` records and its wave system live in the example. A
   feature moves into a kit only when a second game needs it (PLAN.md 11.3).

## 2. `kit-tps`

### 2.1. Components, records and commands

```kdl
melee-attack "blade" damage=25 reach=1.9 arc=110 hit-from=0.3 hit-to=0.6 cooldown=0.3
melee-attack "club" damage=12 reach=1.7 arc=100 hit-from=0.5 hit-to=0.75 cooldown=0.3

prefab "hero" {
    art-model "warden"
    animator
    character-body radius=0.3 height=1.7
    tps-player camera="follow" speed=5 lock-range=14
    melee attack="blade"
    health hp=100 max=100
    team "hero"
}
prefab "grunt" {
    character-body radius=0.35 height=1.6
    nav-agent "path" speed=2.6 radius=0.35
    brain "tps-enemy"
    tps-enemy notice=40 rest=1.4 rest-jitter=0.8 crowd=2 space=3
    melee attack="club" hurt=0.35
    health hp=50 max=50 linger=1.5
    team "pit"
}
```

| Part | Fields |
|---|---|
| `tps-player` | `camera` ref (a `third-person-camera`), `speed` m/s, `turn-rate` degrees a second (how fast the body turns to face its way), `swing-speed` (fraction of speed while swinging), `lock-range` m, `relock` bool, `player` int; state the walking direction, `facing` yaw and `target` entity |
| `melee` | `attack` ref (a `melee-attack`), `hurt` s (stagger length with no `hurt` clip), `stagger` bool (hits interrupt its swings; default true); state `swing` s into the swing (-1: none), `length` s, `wait` s, `stun` s, `struck` list of entities |
| `melee-attack` record | `damage`; `reach` m from the attacker's centre to the target's; `arc` degrees across the facing; `height` m (the most height between the two); `hit-from` and `hit-to`, fractions of the swing; `cooldown` s after it; `clip` (default `attack`); `duration` s (with no clip) |
| `tps-enemy` | `notice` m, `repath` s, `rest` s between swings plus up to `rest-jitter` s from the seeded random numbers, `crowd` (most of its team swinging at one target at once), `space` m (where it waits when the crowd is full); state `target`, `left` s |
| Commands | `tps-move { x z }` (world space, length up to 1), `tps-jump`, `tps-attack`, `tps-lock { yaw }` (toggles) |
| Events | `swing { entity attack }`, `struck { attacker target amount }`, `staggered { entity }`; `player-died` moves from `kit-fps` to `kit-common`, now that two kits raise it |

Functions: `meleeAttack(world, e)` (false while swinging, stunned, cooling down or dead), `clipLength(world, e, clip,
fallback)`, `lockTarget(world, player, yaw)`, `inSwingWindow(world, e)`.

### 2.2. Systems

| System | Stage | Does |
|---|---|---|
| `tps-move` | `step` | reads `tps-move`/`tps-jump`; turns the body toward its target (locked) or its way, at `turn-rate`; moves it, slowed while swinging |
| `tps-actions` | `step`, after `tps-move` | `tps-attack` starts a swing; `tps-lock` locks or releases |
| `melee` | `step`, after `tps-actions` | counts down waits and stuns; advances swings; inside the window, finds hostiles within `reach` and the arc with `overlapSphere` and damages each once; staggers the struck; ends swings and sets the animator back |
| `tps-lock` | `after` | drops a dead or distant target, and with `relock` takes the next nearest |
| `tps-deaths` | `after` | `died` on a player raises `player-died` |
| `machine:tps-enemy` | the ai stage | `idle` → `chase` → `strike` → `chase`…, `dead` (2.3) |

### 2.3. Enemy behaviour

| State | Each tick | Leaves for |
|---|---|---|
| `idle` | stands | `chase` when a living hostile `tps-player` is within `notice` (or seen, with `sight`), or when hurt |
| `chase` | every `repath` s sets a nav goal near the target; when `crowd` of its team are already in `strike` at the target, waits at `space` m, facing it | `strike` when within reach, rested and the crowd has room; `idle` when the target is dead |
| `strike` | turns to the target once, swings, holds still | `chase` when the swing ends or is staggered away, resting `rest` + jitter |
| `dead` | nothing | — |

### 2.4. The view half

- **`tpsControls(input, options)`**: `start()` makes the player's rig active, following it. Each frame: `move` turned by
  the rig's yaw into `tps-move`, `jump`, `attack` (pressed) and `lock` (pressed, with the rig's yaw). While the player
  holds a target, it calls `engine.cameras.lockOn(point)` with the target's drawn position, and `lockOn(null)` when it
  does not.
- **`tpsHud(ui)`**: values `health`, `hp`, `max-hp`, `enemies`, `target` (the locked target's label text) and
  `target-health`; a lock marker over the target in the ui's `world` layer.
- **Swing sounds**: a `sound-on "swing"` on a fighter plays its cue on each swing; hits use level rules.

## 3. Changes to earlier modules

- `scene`: `third-person-camera` gains `lock-ease` (seconds for the yaw to close most of the gap to a lock; default
  0.12).
- `render`: `RigInput.lock` (a point or null) and `CameraDirector.lockOn(point | null)`. While locked, the third-person
  rig eases its yaw to look from the pivot at the point and ignores sideways look input; pitch and zoom still follow
  input.
- `kit-common`: `PlayerDied` (`player-died`) moves here from `kit-fps`, which re-exports it and still raises it.
- `package.json` (engine): entry points `./kit-tps` and `./kit-tps/sim`.

## 4. The arena

`examples/arena`, greybox with an artgen model for the fighters. An octagonal pit 26 m across with four pillars and four
gates. The player starts in the middle. Waves come through the gates: three grunts, then four, then three grunts and a
brute that cannot be staggered. Clearing the third raises `arena-won`.

- Content: `game.kdl`, `input.kdl` (play and menu contexts; `move`, `look`, `zoom`, `attack`, `lock`, `jump`, `pause`
  and the menu actions), `cameras.kdl`, `combat.kdl` (melee attacks), `waves.kdl`, `audio.kdl`, `prefabs/`,
  `levels/arena.kdl`, `ui/` (theme, flow, main, pause, settings, controls, won, died, HUD), `text/en.kdl`.
- The fighters draw image_tools' warden model (copied as fixture art with a README, as the sandbox does), so the swing
  is timed by its 0.5 s `attack` clip and the stagger by its 0.25 s `hurt` clip.
- The arena's plugin: `wave` records (`order`, `rest` s before it, groups of `prefab count gate every`), the
  `arena-gate` component, the `Arena` resource (wave, phase, queue of spawns) and the `wave-started`, `wave-cleared`
  and `arena-won` events.
- The scripted player is `TpsBot` (`kit-tps/sim`): it locks the nearest enemy, closes in and swings when in reach and
  facing, and backs out of reach of any enemy whose swing has started and whose arc it stands in.

## 5. Checks

- **Node, kit-tps** (`kit-tps/sim/kit-tps.test.ts`): walking turns the body; a swing lasts the model's clip (and the
  record's duration without one) and hits once inside its window only; the arc and reach hold; a hit staggers and
  cancels a swing, a brute is not staggered; lock picks the hostile nearest the aim, relocks on a death, releases out
  of range; the enemy machine goes idle → chase → strike and keeps the crowd limit.
- **Node, rigs** (`render/rigs/rigs.test.ts`): a lock turns the third-person yaw toward the point.
- **Node, the acceptance** (`examples/arena/src/play.test.ts`): the bot survives wave 1, and the whole arena, using
  movement, attacks and lock (it locks, swings and dodges in the run); two runs give the same hash; a fresh sim
  replaying the recording reaches it; a run saved halfway and restored ends with it.
- **Browser** (`tests/accept/arena.spec.ts`): the bot plays the arena in the page through wave 1 and on to the end with
  the camera clear of walls on every frame; the recording replays to the same hash in the page and in Node; with keys
  and the mouse a player walks, locks on and lands a hit, the camera turns to the target; orbiting the camera a full
  turn with the player against a wall and against a pillar never puts it inside a solid or behind one; the HUD and
  lock marker show; the menus reach play; a picture of the start matches.

## 6. Not in this phase

- Combos, dodge rolls, blocking and ranged attacks for the player. Enemies may still carry a kit-common weapon.
- Root motion: movement comes from the character body, never from the clip.
- A wave or encounter module shared by games: the arena keeps its own until a second game wants it.

## 7. What was built

| Part | Where |
|---|---|
| `kit-tps`'s sim half: `tps-player`, `melee`, `tps-enemy`, the `melee-attack` table, the four commands, the `swing`, `struck` and `staggered` events, `meleeAttack`, `stagger`, `clipLength`, `lockTarget`, `swingThreatens`, the `tps-move`, `tps-actions`, `melee`, `tps-lock`, `tps-deaths` and `tps-enemy-alarm` systems, the `tps-enemy` machine, and the scripted player `TpsBot` | `packages/engine/src/kit-tps/sim/` (`display-engine/kit-tps/sim`) |
| `kit-tps`'s view half: `tpsControls` (with the camera lock), `tpsHud` (values and the lock marker) | `kit-tps/controls.ts`, `hud.ts` (`display-engine/kit-tps`) |
| The third-person rig's lock: `RigInput.lock`, `CameraDirector.lockOn` and `locked`, `third-person-camera lock-ease`; the `.de-lock-marker` style | `render/rigs/`, `scene/cameras.ts`, `ui/dom.ts` |
| `player-died` in `kit-common`, raised by both kits | `kit-common/sim/components.ts` |
| Angle maths that gives the same bits in every engine: `sameSin`, `sameCos`, `sameAtan2`, `wrapAngle`, `setYaw`; used by kit-tps, the arena, nav's facing, ai's sight cone and the character body's slope limit | `core/same-maths.ts` (`display-engine/core`) |
| The arena: one octagonal pit, four pillars, four gates, three waves (`wave` records), grunts and a brute, all drawing image_tools' warden model as fixture art; eight cues with captions, music, menus, a HUD and English text; a page with `?bot=1` and `?menus=` that checks the camera's clearance every frame | `examples/arena/` |
| Node checks: 5 for kit-tps, 1 for the rig's lock, 3 for the same maths, and the arena's play-through (the bot wins all three waves, is hurt and survives; same hash twice; a replayed recording and a save restored halfway end in the same hash) | `kit-tps/sim/kit-tps.test.ts`, `render/rigs/rigs.test.ts`, `core/same-maths.test.ts`, `examples/arena/src/play.test.ts` |
| The browser check: the bot wins in the page with the camera clear on every frame (over 1,000 frames), its recording replays to the same hash in the page and in Node, labels, the HUD and the lock marker follow, "Fight again" restarts; Q locks on and the camera turns to the target and ignores sideways mouse, a swing lands; a full orbit against the south wall and against a pillar never puts the camera in or behind a solid; Escape pauses; the picture `arena-start.png` | `tests/accept/arena.spec.ts` (`npm run accept:arena`) |

All of section 5 passes, and all 20 checks are green.

## 8. Where it differs from the design

- **Node and Chromium disagree on `Math.sin`, `Math.cos`, `Math.atan2`, `Math.acos` and `Math.exp`.** On 20,000 random
  arguments, Node 22 and Chromium 158 gave different last bits for 3 to 17 per cent of them (`sqrt` and `hypot`
  agreed). The arena's first page recording replayed in Node to a different hash: the player's facing, from
  `Math.atan2`, differed in its last bit on tick 583. The fix is new: `core/same-maths.ts`, built from fdlibm's
  polynomials and only exact operations, and kit-tps, the arena, nav's facing, ai's sight cone and the character
  body's slope limit now use it. With it, a whole page play-through (2,800 ticks) replays tick for tick in Node.
- **The window is two fields,** `hit-from` and `hit-to`, since a KDL property holds one value. `lunge` was left out.
- **Reach is measured to the target's edge:** its character body's radius is taken off the distance.
- **A staggered enemy rests a quarter of `rest`,** not all of it, so a hit buys the player time without ending the
  enemy's attack for long. The `melee` system also keeps the `idle` and `walk` clips while a fighter does not swing.
- **The scripted player reacts 0.15 s into a swing** (`react`), as a person would. Reacting on the swing's first tick,
  it was never hit, which proved nothing about the threat. Its few lock commands are expected: a dead target's lock
  passes to the next nearest by itself.
- **The arena's walls are closed;** the gates are dark arches, and enemies appear a metre inside them. The wave state
  resets on `level-loaded`, since resources outlive a level load.
- **The camera check is the page's own client part,** not an engine hook: it repeats the rig's pivot from the rig's
  state and casts a thin ball to the drawn camera, and tests a small sphere at the camera for solids.

## 9. What was not done

- **Other simulation code still calls `Math.sin`, `Math.cos` and `Math.atan2`:** kit-fps (facing, enemy aim, its bot),
  kit-common's weapon spread, the procgen generators (scatter, dungeon, plan), the slices' and the sandbox's game
  rules, and three.js's `setFromAxisAngle` and `setFromEuler`. The crypt's and depths' browser replays still match,
  but by the luck of their arguments. A boundary-lint rule against these functions in simulation folders, and moving
  those uses to `same-maths`, belongs with replays in E15.
- Combos, dodge rolls, blocking and ranged attacks for the player; switching the lock between targets without letting
  go; root motion.
- Camera collision on the very first frame (E6 findings): still open. The page's check starts at tick 1.
- The fighters all draw the warden, told apart by size and labels; no models of their own.
- No gamepad check in the browser. A shared wave or encounter module.

## 10. Kit gaps closed, 2026-12-10

From the kit review (gap report in E14 note section 12), in a second pull request:

- **Dodge.** `tps-dodge {x, z}` (no direction: straight back from the facing) moves the player at `dodge-speed` for
  `dodge-time` seconds, takes no damage for `dodge-guard` seconds, and cannot be repeated for `dodge-rest` after. Not
  while swinging, staggered or in the air. The guard is kit-common's new `health guard` (seconds; `guard(world, e, s)`),
  which any kit can use. It raises `dodged` for sounds and animation (`sound-on` takes one event per entity, so the
  arena plays none yet).
- **Moving the lock.** `tps-lock step=1` or `-1` while locked moves the lock to the next hostile right or left of the
  held one as the camera sees it, wrapping round; with nothing held it locks as before. `tpsControls` reads `dodge`,
  `lock-next` and `lock-last`.
- **Waves moved to kit-common.** The arena's waves are now `waves.ts` in kit-common: `wave` records gain `set`, the
  gates are `wave-gate "<name>" inset=`, and an entity with `waves` (the prefab library's `waves`) runs a set, holding
  its state, so a fresh level starts over and saves keep it. Events: `wave-started` (`waves`, `wave`, `of`),
  `wave-cleared`, `waves-done`; phases `rest`, `fight`, `done`, `stopped` (a player died). The arena's own sim code is
  gone. This breaks the rule that a feature moves to a shared module only when a second kit needs it: Robert asked for
  it, since waves fit first-person and strategy games as well.
- **The kit's content layer.** `KIT_TPS_CONTENT` holds the `play` and `menu` contexts, every action and axis
  `tpsControls` and the `follow` rig read by default, the menu actions and the `follow` rig itself. The arena lists it and
  keeps no input or camera records of its own.
