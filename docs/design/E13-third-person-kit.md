# E13: the third-person kit and the arena

- **Purpose:** Build phase E13: `kit-tps` (camera-relative movement, the spring-arm camera with target lock, melee
  attacks timed from clip data, enemy behaviour and a HUD) and a small arena game with waves of enemies built on it.
- **For:** The session that builds E13, and the phases that reuse its parts: E14 (the strategy kit, which shares
  `kit-common`), E15 (replays, which grow from this phase's replay check) and E16 (effects on swings and hits).
- **Version:** 1, 2026-12-10. A short note: the plan marks E13 as a Sonnet phase with no Opus design step.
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
melee-attack "blade" damage=25 reach=1.9 arc=140 window=0.35 0.6 cooldown=0.15 duration=0.6
melee-attack "club" damage=14 reach=1.7 arc=100 window=0.55 0.75 cooldown=0.2 duration=0.9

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
| `melee-attack` record | `damage`; `reach` m from the attacker's centre to the target's; `arc` degrees across the facing; `height` m (where the hit is tested); `window` two fractions of the swing; `cooldown` s after it; `clip` (default `attack`); `duration` s (with no clip); `lunge` m/s forward during the window |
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
