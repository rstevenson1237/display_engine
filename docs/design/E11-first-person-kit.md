# E11: the first-person kit and the crypt

- **Purpose:** Build phase E11: `kit-common` (health and damage, teams, weapons, projectiles, pickups, triggers,
  spawners, doors and labels over characters), `kit-fps` (first-person movement and look, a weapon view drawn over the
  scene, instant-hit and projectile weapons, enemy behaviour and a HUD), and a small crypt game built on them.
- **For:** The session that builds E11, and the phases that reuse its parts: E12 (levels from maps, which opens doors
  from triggers and needs the E11 scripted player), E13 and E14 (the other kits, which share `kit-common`) and E15
  (replays, which grow from this phase's replay check).
- **Version:** 1, 2026-12-09. Status: built 2026-12-09 (sections 8 to 10).
- **Read first:** [the plan](../PLAN.md) sections 5.1, 5.4, 6 and phase E11, [the E6 findings](../findings/E6.md)
  section 4, and [the E10 design](E10-navigation-and-ai.md) sections 2.6 and 3. It changes no earlier note.

## 1. Summary

The kits are the first code above the client layer. Each has a simulation half in `<kit>/sim/`, which follows the
simulation rules and runs in Node, and a view half beside it, which reads the world and draws, plays sound or fills
the 2D layer. Six decisions shape the rest:

1. **Two entry points per kit.** `display-engine/kit-common/sim` and `display-engine/kit-fps/sim` hold the plugins,
   components, events, commands and functions; game `sim/` folders import only these. `display-engine/kit-common` and
   `display-engine/kit-fps` add the view half and re-export the sim half, for pages.
2. **Weapons are a table, firing is one function.** A `weapon` record holds every number (damage, range, cooldown,
   ammo, spread, pellets, the projectile prefab and its speed, how loud it is, its sound). `fireWeapon(world, shooter,
   from, dir)` is the one way anything fires: the player's `fps-fire` command and an enemy's attack state both call it.
   An instant-hit weapon casts a physics ray per pellet; a projectile weapon spawns its prefab, which a system moves
   and sweeps with a ray each tick, so a fast bolt never passes through a wall.
3. **Damage is a function and two events.** `damage(world, target, amount, source)` lowers `health`, raises `damaged`,
   and on the last point marks the entity dead and raises `died`. Teams stop friendly fire. What follows a death (a
   door that opens, a sound, a score) is a level rule or a listener; the kit only removes a dead entity after its
   `linger` seconds, if it has one.
4. **Eye height has one home: the camera rig.** `fps-player camera="eyes"` names the `first-person-camera` record; the
   sim reads its `eye-height` to fire and use from the eye, and the page's rig draws from the same number (E6 findings
   section 4).
5. **Enemy behaviour is one state machine with its numbers in KDL.** `fps-enemy` is a `defineMachine` machine (E10):
   `idle`, `chase`, `attack` and `dead`, driven by sight, hearing and damage, moving with a nav agent and attacking with
   `fireWeapon`. A game lists the kit's machine system; its enemies differ only in their prefabs and weapons.
6. **The scripted player is a command source like the page.** The crypt's bot reads the world and sends the same
   commands the controls send. Node tests run it; the browser check runs it as a client part, then replays the page's
   own recording of commands in Node and in the page, and both reach the same state hash.

## 2. `kit-common`

### 2.1. Components

```kdl
prefab "ghoul" {
    health hp=60 max=60 linger=1.5
    team "crypt"
    armed weapon="claws"
    world-label text="name-ghoul" height=2 bar=#true range=14
}
prefab "ember" {
    projectile life=3 radius=0.1
}
prefab "flask" {
    collider "sphere" sensor=#true { size 0.8 0.8 0.8 }
    pickup heal=40 item=""
}
prefab "vault-door" {
    rigid-body "kinematic"
    collider
    door locked-by="crypt-key" lift=2.6 time=1.2
}
prefab "exit-zone" {
    collider "box" sensor=#true { size 3 2 3 }
    zone "exit" team="player" once=#true
}
prefab "grave" {
    spawner prefab="ghoul" count=2 every=3 active=#false
}
```

| Component | Fields |
|---|---|
| `health` | `hp`, `max` num; `linger` s (-1: never removed after death); state `dead` bool, `left` s |
| `team` | `name` text (argument). Weapons do not hurt their own team |
| `armed` | `weapon` ref; `eye` m (1.5: the muzzle height for non-player shooters); state `ammo` int (-1 until first set from the weapon), `wait` s, `shots` int |
| `projectile` | `life` s (3); `radius` m (0: a ray); state `owner` entity, `weapon` text, `velocity` vec3, `left` s |
| `collector` | state `items` list of text. Needed to take pickups and to unlock doors |
| `pickup` | `heal` num, `ammo` int, `item` text. Taken when a collector's body enters its sensor; a heal-only pickup stays while its taker is at full health |
| `zone` | `name` text (argument); `team` text (empty: anyone with a `team`); `once` bool; state `fired` bool |
| `door` | `locked-by` text (an item; empty: unlocked); `lift` m; `time` s; `swing` degrees and `hinge` m (E12 note 13: turn on a hinge instead of rising); state `open` bool, `amount` 0–1, `base` vec3, `base-rotation`, `side` |
| `spawner` | `prefab` ref, `count` int, `every` s, `active` bool, `spread` m; state `made` int, `wait` s |
| `world-label` | `text` text id; `height` m above the origin; `bar` bool (a health bar); `range` m (hidden beyond it) |

`weapon` records (a content kind, the weapons table):

```kdl
weapon "wand" mode="hitscan" damage=34 range=30 cooldown=0.35 ammo=-1 spread=0.5 pellets=1 loudness=18 sound="wand-fire"
weapon "ember" mode="projectile" projectile="ember" speed=9 damage=15 range=14 cooldown=1.6 loudness=8 sound="ember-cast"
weapon "claws" mode="hitscan" damage=12 range=1.7 cooldown=0.9 sound="claw"
```

| Field | Meaning |
|---|---|
| `mode` | `hitscan` or `projectile` |
| `damage` | per pellet or projectile |
| `range` | metres: a ray's length; for enemies also how near they come before attacking |
| `cooldown` | seconds between shots |
| `ammo` | shots it starts with; -1 unlimited |
| `spread` | degrees: each pellet turns by up to half of it, from the world's seeded random numbers |
| `pellets` | rays per shot |
| `projectile`, `speed` | the prefab spawned and its speed |
| `loudness` | metres it is heard at (the kit-fps noise system reads it; 0 silent) |
| `sound` | a cue the view half plays on each shot (optional) |

### 2.2. Systems, functions and events

| System | Stage | Does |
|---|---|---|
| `weapons` | `before` | counts down every `armed` wait |
| `projectiles` | `step` | sweeps each projectile `velocity × dt` with a ray (or sphere cast), damages and removes it on a hit, removes it when its life ends |
| `pickups` | `after` | reads `trigger` events: a collector entering a pickup takes it (`picked-up`) and the pickup goes |
| `zones` | `after` | reads `trigger` events: an entity of the right team entering raises `zone-entered` |
| `doors` | `step` | moves an opening door's kinematic body from `base` up by `lift × amount` over `time`, or turns it `swing × amount` about its hinge, away from its opener; removes its `nav-obstacle` once open |
| `spawners` | `before` | an active spawner makes its prefab every `every` seconds, up to `count` |
| `corpses` | `after` | removes dead entities whose `linger` has run out |

Functions: `damage(world, target, amount, source)`, `fireWeapon(world, shooter, from, dir)` (returns false while
cooling down or out of ammo), `openDoor(world, door, by)` (returns `opened`, `locked` or `open`), `giveItem`,
`hasItem`, `hostile(world, a, b)`.

Events: `damaged { entity, source, amount, hp }`, `died { entity, source }`, `shot { shooter, weapon, target, point }`,
`picked-up { entity, by, item }`, `zone-entered { zone, entity }`, `door-opened { door, by }`, `door-locked { door, by,
item }`, `spawned { spawner, entity }`. Actions: `open-door "<door>"` and `damage "<entity>" amount=`.

### 2.3. The view half: labels over characters

`worldLabels({ ui })` is a client plugin (E8 and E10 left world labels open). Each frame it reads every entity with a
`world-label` and places one element in the ui's `world` layer at `engine.screenPoint` of the entity's position plus
`height`, with the text in the current language and, with `bar`, a bar of `hp / max`. Labels behind the camera, past
`range` or on dead entities are hidden; an element is removed when its entity goes. It never writes the world.

## 3. `kit-fps`

### 3.1. The sim half

| Part | What |
|---|---|
| `fps-player` | `camera` ref (a `first-person-camera`), `speed` m/s, `reach` m (how far `use` reaches), `player` int; state the walking direction |
| `fps-enemy` | `attack-range` m (default: the weapon's range), `give-up` s, `repath` s, `aim-error` degrees, `alert` m (enemies within it join a chase); state `target` entity, `unseen` s, `retarget` s, `last-hp` |
| Commands | `fps-move { x z }` (a world-space direction, length up to 1), `fps-jump`, `fps-fire { yaw pitch }`, `fps-use { yaw pitch }` |
| Systems | `fps-move` and `fps-actions` (stage `step`): walking through the character body, jumping, firing and using along the command's aim from the eye; `fps-noise` (`after`): each shot of a weapon with `loudness` makes noise at the shooter for the ai module's hearing |
| Machine | `machine:fps-enemy`: see 3.2 |
| Events | `player-died { entity }` |

The player is turned to face the yaw of each fire or use command, as in E6. Damage to a dead player does nothing.

### 3.2. Enemy behaviour

| State | Each tick | Leaves for |
|---|---|---|
| `idle` | stands | `chase` when it sees a hostile, hears a noise, or loses health (its target is then the source) |
| `chase` | sets a nav goal at its target every `repath` s; counts `unseen` while sight has lost the target | `attack` when within `attack-range` with a clear line; `idle` after `give-up` s unseen or when the target is dead |
| `attack` | stops, turns to the target, fires along the line to the target's eye, turned by up to `aim-error` from the seeded random numbers | `chase` when the target is beyond `attack-range × 1.25` or out of sight; `idle` when the target is dead |
| `dead` | nothing: its nav agent stops and its brain stays here | — |

On entering `chase`, enemies of the same team within `alert` metres that are idle join it with the same target.

### 3.3. The view half

- **`fpsControls(input, options)`**: puts the rig in the player's eyes; each frame turns `move` into `fps-move`
  relative to the rig's yaw, `jump` into `fps-jump`, and `fire` (held) and `use` (pressed) into commands carrying the
  rig's yaw and pitch. Action names are options with defaults.
- **The weapon view**: `weaponView()` draws the held weapon's `weapon-view` record (greybox parts, an offset from the
  eye, a recoil kick and a walking bob) in its own scene after the main one, depth cleared, so it never sinks into a
  wall. It kicks on the player's `shot` events. This needs one render change: `ClientPart.overlay(frame)`, run after the
  scene is drawn.
- **The HUD**: `fpsHud(ui)` sets `health` (0–1), `health-text`, `ammo`, `items` and `enemies` values in `frameEnd`,
  and flashes the HUD layer when the player is damaged. The HUD layout is the game's `hud` record. The crosshair is a
  label at the new `center` anchor.
- **Weapon sounds**: with `audio` passed in, a `shot` plays its weapon's `sound` at the shooter.

```kdl
weapon-view "wand" kick=0.06 bob=0.02 {
    offset 0.22 -0.2 -0.45
    part "cylinder" color="#6b4a2a" size=0.035 0.035 0.5 at=0 0 0 turn=90 0 0
    part "sphere" color="#9fe0ff" size=0.07 0.07 0.07 at=0 0 -0.27 glow=#true
}
```

## 4. Changes to earlier modules

- `render`: `ClientPart.overlay(frame)`, after the scene is drawn and before the ui stage, skipped while the context is
  lost.
- `ui`: the `center` anchor, and `do="restart"`, which reloads the current level and plays (the end screens' "Again").
- `package.json` (engine): entry points `./kit-common`, `./kit-common/sim`, `./kit-fps`, `./kit-fps/sim`.

## 5. The crypt

`examples/crypt`, greybox, one level. The player starts in an entry hall, walks a corridor into a pillared chamber
where two ghouls (claws) and a caster (embers) wait, takes the iron key from the altar, opens the vault door with
`use`, and walks down to the exit, which raises `escaped`. A flask on a ledge heals. Torches light it; fog closes it in.

- Content: `game.kdl`, `input.kdl` (play and menu contexts, `move`, `look`, `fire`, `use`, `jump`, `pause` and the menu
  actions), `cameras.kdl`, `weapons.kdl` (weapons and weapon views), `audio.kdl`, `prefabs/`, `levels/crypt.kdl`,
  `ui/` (theme, flow, main, pause, settings, controls, escaped, died, HUD), `text/en.kdl`.
- Rules in the level: `on "zone-entered" zone="exit"` emits `escaped`; `on "door-opened"` plays the door sound and
  shows a caption; `on "door-locked"` shows "It is locked"; `on "died" entity="player"` nothing more than the
  kit's `player-died`, which the page turns into the died screen.
- The crypt's own plugin is small: the `escaped` event and the count of enemies left, which the HUD shows.
- The bot (`src/bot.ts`): walks a list of waypoints; in the chamber, aims at the nearest living enemy in sight and
  fires; then takes the key, uses the door and walks to the exit. It reads the world and returns commands.

## 6. Checks

- **Node, kit-common** (`kit-common/sim/*.test.ts`): damage, death, linger and teams; an instant-hit weapon hits the
  first solid, honours cooldown, ammo and pellets, and spread repeats with the seed; a projectile hits a wall and a
  target and dies at the end of its life; pickups heal, give ammo and items, and a full-health taker leaves a flask;
  zones raise once per team; a locked door needs its item and rises over `time`; spawners make `count` every `every`.
- **Node, kit-fps** (`kit-fps/sim/*.test.ts`): movement from commands; firing and using from the rig's eye height; the
  enemy machine goes idle → chase → attack → idle on a dead target, joins on alert, chases on hearing and on damage.
- **Node, the acceptance** (`examples/crypt/src/play.test.ts`): the bot clears the chamber's three enemies, takes the
  key, opens the door and reaches the exit (`escaped`); two runs give the same hash; a fresh sim replaying the first
  run's recording reaches the same hash; a run saved halfway and restored ends with the same hash.
- **Browser** (`tests/accept/crypt.spec.ts`): the bot plays the crypt in the page to `escaped`; the page replays its
  own recording in a second sim to the same hash, and Node replays it too; with keys and the mouse, a player walks,
  turns and fires a shot that hits; labels show over enemies and follow them; the HUD shows health and the key; the
  weapon view is drawn; the menus reach play; and a picture of the start matches.

## 7. Not in this phase

- Levels from artgen dungeon maps and moving between levels (E12); saving to slots and the replay tool (E15).
- Weapon switching and several weapons per player: `armed` holds one weapon, which a pickup can replace.
- Models for enemies and the weapon from artgen recipes: the crypt is greybox, as the slices are.

## 8. What was built

| Part | Where |
|---|---|
| `kit-common`'s sim half: `health`, `team`, `armed`, `projectile`, `collector`, `pickup`, `zone`, `door`, `spawner`, `world-label`, the `weapon` table, the eight events, `damage`, `heal`, `fireWeapon`, `openDoor`, the `open-door` and `damage` actions, and the `weapons`, `spawners`, `projectiles`, `doors`, `pickups`, `zones` and `corpses` systems | `packages/engine/src/kit-common/sim/` (`display-engine/kit-common/sim`) |
| `kit-common`'s view half: labels over characters (`worldLabels`), weapon sounds (`weaponSounds`) | `kit-common/labels.ts`, `kit-common/sounds.ts` (`display-engine/kit-common`) |
| `kit-fps`'s sim half: `fps-player`, `fps-enemy`, the four commands, `player-died`, the `weapon-view` kind, the `fps-move`, `fps-actions`, `fps-noise`, `fps-deaths` and `fps-enemy-alarm` systems and the `fps-enemy` machine | `packages/engine/src/kit-fps/sim/` (`display-engine/kit-fps/sim`) |
| `kit-fps`'s view half: `fpsControls`, `weaponView`, `fpsHud` | `kit-fps/controls.ts`, `weapon-view.ts`, `hud.ts` (`display-engine/kit-fps`) |
| `ClientPart.overlay(frame)`; the ui's `center` anchor, `do="restart"` and `ui.restart()`, world-label and HUD-flash styles | `render/engine.ts`, `ui/kinds.ts`, `ui/plugin.ts`, `ui/dom.ts` |
| The crypt: one greybox level, three keepers, the wand, embers, the key, a flask, the vault door, the exit, music, nine cues with captions, menus, a HUD and English text; the scripted player; a page with `?bot=1` and `?menus=` | `examples/crypt/` |
| Node checks: 8 for kit-common, 5 for kit-fps, and the crypt's play-through (the bot escapes; same hash twice; a replayed recording and a save restored halfway end in the same hash) | `kit-common/sim/kit-common.test.ts`, `kit-fps/sim/kit-fps.test.ts`, `examples/crypt/src/play.test.ts` |
| The browser check: the bot plays the crypt to the exit in the page, its recording replays to the same hash in the page and in Node, labels and the HUD follow, "Try again" restarts; keys and the mouse walk, turn and fire a hit; Escape pauses; the picture `crypt-start.png` | `tests/accept/crypt.spec.ts` (`npm run accept:crypt`) |

All of section 6 passes. A recording made in Chromium replays in Node to the same state hash, so the browser and Node
runs of the same commands match bit for bit, physics, navigation and AI included.

## 9. Where it differs from the design

- **`zone-entered` names the zone entity and who entered** (`{ zone, entity, by }`), so a rule can act on either.
- **Hurt enemies are told by a system, `fps-enemy-alarm`,** which reads `damaged` events before the machine runs and
  marks the enemy `provoked` with the source as its target. A machine's state runs once per entity and cannot read
  events itself without taking them from the others.
- **`openDoor` takes `force`.** The `open-door` rule action opens a locked door, since the level decided; the player's
  `use` needs the item.
- **Weapon sounds live in `kit-common`'s view half** (`weaponSounds(audio)`), since weapons are kit-common's and every
  shooter's shot makes one, not only the player's.
- **Labels hide behind walls.** A label whose entity a solid hides from the camera is hidden, with a physics ray from
  the label toward the camera (`occlude`, on by default). The design said only range and the screen's edges.
- **`armed.ammo` starts at -1** and is read from the weapon on the first shot; a weapon with ammo -1 stays unlimited.
- **Waits shorter than a billionth of a second are over.** Sums of tick lengths drift, so a cooldown of 30 ticks
  otherwise lasted 31.
- **The scripted player fights from the corridor.** It shoots any keeper it can see within 12 m, so the keepers, which
  hear the first shot, come to it; it then walks into the chamber for the key. The chamber is still cleared of all
  three before the key is taken, which the Node check asserts.
- **The page's HUD flash is an element over the HUD layer,** hidden under reduced motion.

## 10. What was not done

- Weapon switching and more than one weapon per player; a pickup can replace the held weapon.
- A kit content layer (default input, HUD and camera for first-person games): a later layer replaces a whole
  `language` record, so kit text would be lost under a game's, and each game writes its own for now.
- Look input only while the pointer is locked, and camera collision on the first frame (E6 findings): still open.
- Models from artgen recipes for the keepers and the wand: the crypt is greybox.
- The crypt uses no spawner; spawners are checked in Node only.
- Labels keep one size at every distance, and there is no gamepad check in the browser.

## 11. Kit gaps closed, 2026-12-10

From the kit review (gap report in E14 note section 12), in a second pull request:

- **Carrying and switching weapons.** `arsenal "<weapon>"...` lists weapons carried beside the one `armed` holds.
  `switchWeapon`, `nextWeapon`, `giveWeapon` and `carriedWeapons` (kit-common) keep each weapon's shots while it is
  put away; a weapon pickup adds to the arsenal instead of replacing the weapon in hand (without an arsenal it still
  replaces). A switched-to weapon fires after its `ready` seconds; `weapon text=` names it for the HUD, which gains
  `weapon` and `weapons`. `fps-switch {slot, step}` and `fpsControls` read `weapon-1`..`weapon-4`, `weapon-next` and
  `weapon-last`; `weapon-switched` is raised. The depths' player carries an ember staff (2 or Q).
- **The kit's content layer.** `KIT_FPS_CONTENT` holds the `play` and `menu` contexts, every action and axis
  `fpsControls` reads by default, the menu actions and an `eyes` rig. The depths lists it and keeps only its own rigs.
- Waves, written for the arena, are now in kit-common for any kit (E13 note section 10).
