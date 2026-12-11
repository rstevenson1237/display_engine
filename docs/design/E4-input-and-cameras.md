# E4: reading input and moving cameras

- **Purpose:** Build phase E4: the `input` module (devices, actions and bindings from `input.kdl`, contexts, rebinding,
  pointer lock) and the camera rigs with shake and blending between rigs.
- **For:** The session that builds E4, and the kits that read input and drive cameras (E5 camera collision, E11, E13,
  E14).
- **Version:** 1, 2026-12-05. Status: built 2026-12-05 (sections 7 to 9).
- **Read first:** [the plan](../PLAN.md) sections 5.2, 5.4 and phase E4, and [the E3 design](E3-render-and-art.md)
  sections 3, 5 and 6. The plan marks E4 as a Sonnet phase, so this is the short note that 11.1 asks for. It changes
  neither earlier note.

## 1. Summary

Input is client state. Devices write into a plain device state; once a frame, before the frame's ticks, a binding map
turns that state into named actions and axes. Game code turns actions into commands, which reach the sim in its next
tick. Nothing from a device ever reaches the world any other way, so replays and tests stay exact.

Camera rigs are pure functions of rig state, rig settings from KDL, the frame's input and the followed entity's blended
pose. A director in the browser host runs the active rig, blends from the last rig when the rig changes, adds shake,
and copies the result into the camera that is drawn.

Four decisions shape the rest:

1. **Clients join the frame through a `client` hook.** A `ClientPlugin` may return a part with `frameStart(dt)`, run
   before the frame's ticks, and `dispose()`. The input plugin reads devices there; a game's controls plugin, listed
   after it, sends commands there. `createEngine` stays the only frame loop.
2. **Rig data lives in `scene`, rig maths in `render`.** The rig kinds are content that prefabs and levels never name,
   but `scene` already holds the data side of drawing, so content checks them in Node. The maths is in
   `render/rigs/`, tested in Node with three.js's maths classes.
3. **Rigs read input by name, through an interface.** `render` defines `ControlSource` (`axis`, `axis2`, `pressed`);
   the input plugin provides it to the host. `render` never imports `input`, and a game without the input module
   can still use a rig that reads nothing.
4. **Look direction is rig state, not game state.** A rig keeps its own yaw and pitch. A game that needs them in the
   sim (aiming, camera-relative movement) puts them in its commands, read from `engine.cameras.yaw`.

## 2. The input module

`display-engine/input`, layer client, no simulation rules. Its pure parts (`devices.ts`, `bindings.ts`, `store.ts`)
touch no browser object and are tested in Node; `browser.ts` attaches them to the page and is covered by the browser
checks.

### 2.1. Content: `input.kdl`

```kdl
input-context "play" active=#true pointer-lock=#true
input-context "menu" blocks=#true

action "jump" context="play" {
    keys "Space"
    pad "A"
}
axis "zoom" context="play" mouse="wheel" scale=0.01 {
    keys "Minus" "Equal"
}
axis2 "move" context="play" {
    keys "KeyW" "KeyS" "KeyA" "KeyD"
    pad "LeftStick"
}
axis2 "look" context="play" mouse="move" scale=1 {
    pad "RightStick"
}
```

| Kind | Fields |
|---|---|
| `input-context` | `active` bool (false): on the stack at start; `blocks` bool (false): contexts below it get nothing while it is on the stack; `pointerLock` bool (false): clicking the canvas locks the pointer while this is the top context |
| `action` | `context` ref `input-context` (`play`); `keys` list of text (keyboard and mouse controls); `pad` list of text (gamepad buttons) |
| `axis` | `context`; `keys` list of two (negative, positive); `pad` list (stick halves such as `LeftStickX`, or triggers); `mouse` one of `none`, `wheel`, `x`, `y`; `scale` num (1) for the mouse; `deadzone` num (0.15) |
| `axis2` | `context`; `keys` list of four (up, down, left, right); `pad` list (`LeftStick`, `RightStick`, `DPad`); `mouse` one of `none`, `move`; `scale` num (1); `deadzone` num (0.15) |

**Control names.** Keyboard keys use `KeyboardEvent.code` (`KeyW`, `Space`, `ArrowUp`). Mouse buttons are `Mouse0`,
`Mouse1`, `Mouse2`. Gamepad controls follow the standard mapping: `A`, `B`, `X`, `Y`, `LeftBumper`, `RightBumper`,
`LeftTrigger`, `RightTrigger`, `Select`, `Start`, `LeftStickPress`, `RightStickPress`, `DPadUp`, `DPadDown`,
`DPadLeft`, `DPadRight`, `Home`; sticks `LeftStick`, `RightStick` and their halves `LeftStickX` and so on. Content
check rejects an unknown name, so a typo is caught before the game runs.

### 2.2. What a frame reads

```ts
const input = inputPlugin();                  // a ClientPlugin; list it before the plugins that read it
createEngine({ plugins: [scenePlugin, input, game, controls], … });
input.pressed('jump')                          // held now
input.justPressed('jump')                      // went down since last frame, even if it also came up
input.justReleased('jump')
input.axis('zoom')                             // { value, delta }
input.axis2('move')                            // { x, y, dx, dy }
input.push('menu'); input.pop('menu');         // the context stack
input.contexts                                 // names on the stack, bottom first
input.fired                                    // actions that went down this frame, for checks and debug
```

- `value` and `x`, `y` are rates from keys and pads, each in −1 to 1 (`y` is up and forward). Keys give 1; a stick
  gives its value past the deadzone, rescaled to start at 0. Two axes add and clamp.
- `delta`, `dx`, `dy` are mouse movement since last frame, in pixels times `scale` (`dy` positive is up). Rigs add
  `delta` straight to angles and multiply rates by their turn speed and the frame time.
- An action or axis whose context is not live reads as released and zero. A context is live when it is on the stack
  and no context above it `blocks`.
- When the page loses focus every control is released, so a key held while switching tabs does not stick.

### 2.3. Rebinding

```ts
input.bindings('jump')                         // { keys: ['Space'], pad: ['A'] }
input.rebind('jump', 'keys', 0, 'KeyJ')        // replaces slot 0; slot = length appends
input.capture()                                // resolves with the next control pressed: 'KeyJ', 'Mouse1', 'B'
input.resetBindings()                          // back to the content's bindings
```

Changes are saved to `localStorage` under `display-engine:<game title>:bindings` as only the actions that differ from
content, and read back when the plugin starts. A saved binding for an action the content no longer has is dropped with
a warning. The store is passed in, so Node tests use a map. A settings screen to drive this is E8.

### 2.4. Pointer lock

While the top live context has `pointerLock`, a click on the canvas asks for pointer lock. Pushing a context without it
releases the lock. While such a context is on top, a real mouse move counts only while the canvas holds the lock, and
the first move after the lock is taken is dropped, because a browser can report it as the whole way from where the
cursor was (kit review, low-priority gaps). Moves sent by a script always count, so browser checks turn with
`mouseLook`. A context without `pointerLock` counts every move.

## 3. Camera rigs

### 3.1. Content

Rig kinds go in `scene` (`scene/cameras.ts`). Angles are degrees in KDL. Input names are optional refs: a rig with no
`look` does not turn. A `view-height` above 0 makes the rig orthographic, `view-height` metres tall.

| Kind | Follows | Fields beyond the shared ones |
|---|---|---|
| `first-person-camera` | the target's position plus `eye-height` (1.6) | `pitch-min` (−85), `pitch-max` (85) |
| `third-person-camera` | a pivot `height` (1.5) above the target, `distance` (4) behind it | `min-distance` (1.5), `max-distance` (8), `shoulder` (0), `pitch` (15), `pitch-min` (−30), `pitch-max` (70), `lag` (0 s) |
| `strategy-camera` | a ground point, starting at the target or 0 0 0 | `distance` (20), `min-distance` (8), `max-distance` (50), `pitch` (55), `pan-speed` (1, per metre of distance), `bounds-min`, `bounds-max` (vec2, both 0 = none) |
| `top-down-camera` | the target, or a ground point | `height` (15) |
| `isometric-camera` | the target, or a ground point | `distance` (30), `yaw` (45), `pitch` (35.264) |
| `free-camera` | nothing: it flies | `speed` (6 m/s), `start` vec3, `pitch-min`, `pitch-max` |

Shared fields: `fov` (70), `near` (0.05), `view-height` (0), `yaw` (0), `look` ref `axis2`, `move` ref `axis2`, `zoom`
ref `axis`, `turn` ref `axis`, `look-speed` (0.2 degrees a pixel), `turn-rate` (120 degrees a second), `zoom-step`
(1 metre of distance or view height per unit). `move` pans the strategy, top-down and isometric rigs and flies the free
one. `turn` turns the strategy and isometric rigs about their ground point.

`camera-settings "default"` holds `blend` (0.5 s, the default time to blend between rigs) and the shake: `shake-angle`
(4 degrees at full trauma), `shake-offset` (0.08 m), `shake-frequency` (12 Hz) and `shake-decay` (1.5 trauma a
second). `camera-shake "<id>" trauma=0.4` names a shake that game code starts by id. Both ship in the engine content
layer (`packages/engine/content/camera.kdl`); a game record of the same id replaces them.

### 3.2. The maths

```ts
interface CameraPose { position: Vector3; rotation: Quaternion; fov: number; viewHeight: number; near: number }
interface RigInput { look: [x, y]; lookRate: [x, y]; move: [x, y]; zoom: number; turn: number }
type RigKind = 'first-person' | 'third-person' | 'strategy' | 'top-down' | 'isometric' | 'free';
// render/rigs/rigs.ts
startRig(kind, settings, target?): RigState                   // yaw, pitch, distance, focus, position
stepRig(kind, state, settings, input, target, dt, out: CameraPose, probe?): void
blendPose(from, to, t, out)                                    // eased; projection switches at t = 0.5
// render/rigs/shake.ts
class Shake { add(trauma); step(dt); apply(pose, settings) }    // noise from summed sines of accumulated time
```

- Every rig's forward at yaw 0 looks along −z, as three.js cameras do, and yaw turns counter-clockwise seen from above.
  `engine.cameras.yaw` is that yaw, so camera-relative movement is `move` turned by it.
- The third-person rig asks an optional `probe(from, to)` for the clear distance, so E5's camera collision is one
  function. With none, the arm keeps its length.
- `lag` and blending use the frame time passed in, never a clock. In manual mode that is ticks times the tick length,
  so a fixed number of steps gives a fixed picture. Shake time is accumulated frame time, so it repeats too.

### 3.3. The director

```ts
engine.cameras.use('follow', { target: e, blend: 0.3 })   // blend omitted: camera-settings.blend; 0 cuts
engine.cameras.use(null)                                  // manual: the game moves engine.camera itself
engine.cameras.shake('hit')                               // or shake(0.3) for a trauma amount
engine.cameras.active, .yaw, .pitch, .blending, .state     // for game code, checks and debug
engine.cameras.probe = (from, to) => clearDistance        // E5
engine.cameras.shakeScale = 1                              // 0 for reduced motion (E8 settings)
```

- The host has a perspective and an orthographic camera. `engine.camera` stays the perspective one; `engine.view` is the
  one drawn this frame. Resizing updates both.
- The director runs in the frame after the `input` and `update` stages and before views are matched, so billboards face
  the camera that is drawn. It places the target by the tick blend, exactly as the target's view is placed.
- Changing rig keeps each rig's state, so going back to a rig continues where it was. A target that despawns leaves the
  rig at its last pose.
- Until a game calls `use`, the camera is manual, so E3's pictures do not move.

## 4. The sandbox

A new level `cameras` (the `sandbox` level and its pictures stay as they are): the floor, the greybox shapes and a
player pill that walks with `move`, camera-relative. `src/sim/` gains a `Walk` component, a `walk` command and a
system; a client-side controls plugin turns `move` and the camera's yaw into the command each frame. `KeyC` (action
`next-camera`) steps through six rigs listed in KDL: third-person following the player, first-person, strategy,
isometric, top-down and free. `KeyV` shakes. The hook reports the active rig, the camera pose, the actions fired,
the context stack and the player's position, and offers `push(context)` and `pop(context)`.

## 5. Files

```text
packages/engine/content/camera.kdl         camera-settings and a default shake
packages/engine/src/input/
  controls.ts     control names, the standard gamepad mapping
  kinds.ts        input-context, action, axis, axis2, inputContent (the content-only plugin)
  devices.ts      device state: keys, buttons, mouse movement, wheel, pads; press counts per frame
  bindings.ts     the binding map: contexts, actions and axes from device state, rebinding
  store.ts        saving bindings
  browser.ts      listeners, pad polling, pointer lock, capture
  plugin.ts       inputPlugin
  index.ts
packages/engine/src/scene/cameras.ts       the rig kinds, camera-settings, camera-shake
packages/engine/src/render/rigs/
  rigs.ts         rig state, the six rigs, blendPose
  shake.ts        trauma shake
  director.ts     engine.cameras
examples/sandbox/content/input.kdl, cameras.kdl, levels/cameras.kdl
tests/accept/cameras.spec.ts
```

## 6. Tests that define done

In Node:

1. The input kinds and rig kinds decode, and an unknown control name fails the content check with a suggestion.
2. Devices and bindings: a key gives its action; a press and release inside one frame still gives `justPressed`; two
   bindings to one action; `axis2` from keys is (0, 1) for up and clamps diagonals to length 1; stick deadzone
   rescaling; mouse delta resets each frame; a blocking context silences the one below and popping it restores it;
   losing focus releases everything.
3. Rebinding: a rebind changes what fires, is saved as a difference, is read back by a new map, and reset clears it;
   a saved action that no longer exists is dropped with one warning.
4. Rigs: first-person sits at eye height and clamps pitch; third-person sits `distance` behind and `height` above, the
   probe shortens the arm and zoom clamps; strategy pans in the camera's frame and stays in bounds; top-down looks
   straight down; isometric keeps its angles; free flies along its look. Yaw 0 looks along −z for every rig.
5. Blending: t = 0 and 1 give the two poses, the middle is between them, and the projection switches at 0.5.
6. Shake: zero trauma changes nothing, trauma decays to zero, and two runs with the same steps give the same offsets.

In the browser (`npm run accept:cameras`):

1. **Actions.** Pressing and releasing `KeyW` reports `move` up and the player walks forward from the camera; a mouse
   button reports its action; pushing `menu` blocks `play` actions and popping restores them.
2. **Mouse look.** Mouse movement turns the third-person rig's yaw.
3. **Switching.** `KeyC` steps through all six rigs in order, each pose differs from the last, and the blend finishes
   after `blend` seconds of steps. A stored picture of the isometric rig.
4. **Rebinding.** Rebinding `next-camera` to `KeyX` makes `KeyX` switch rig and `KeyC` not, and survives a page reload.

## 7. What was built

| Part | Where |
|---|---|
| Control names: keyboard codes, mouse buttons, the standard gamepad mapping | `packages/engine/src/input/controls.ts` |
| The input kinds (`input-context`, `action`, `axis`, `axis2`) and `inputContent` for content configs | `input/kinds.ts` |
| Device state with per-frame press counts, mouse and wheel movement, pads, release on focus loss | `input/devices.ts` |
| The binding map: contexts with blocking, held, pressed and released actions, axes with deadzones, rebinding | `input/bindings.ts` |
| Saving rebinding as differences, in `localStorage` or memory | `input/store.ts` |
| Browser listeners, pad polling, pointer lock, `capture` | `input/browser.ts` |
| `inputPlugin()`, which game code reads input from | `input/plugin.ts` |
| The rig kinds, `camera-settings` and `camera-shake` | `packages/engine/src/scene/cameras.ts`, `packages/engine/content/camera.kdl` |
| The six rigs, `blendPose` | `render/rigs/rigs.ts` |
| Trauma shake | `render/rigs/shake.ts` |
| `engine.cameras`, the orthographic camera, `engine.view`, the client hook (`client`, `frameStart`, `controls`) | `render/rigs/director.ts`, `render/engine.ts` |
| The sandbox's `cameras` level: a player that walks by command, six rigs on `KeyC`, shake on `KeyV` | `examples/sandbox/` |
| Six browser checks | `tests/accept/cameras.spec.ts` (`npm run accept:cameras`) |

All of section 6 passes. In Node: tests 1 to 3 in `input/input.test.ts`, 4 to 6 and the director in
`render/rigs/rigs.test.ts`, and the walk command's repeatable hash in `examples/sandbox/src/game.test.ts`. In headless
Chromium: actions from keys and a mouse button with the player walking forward from the camera, contexts, mouse
look, all six rigs in order with their blends and a stored isometric picture, shake, and rebinding that survives a
reload. E3's sandbox pictures did not change.

## 8. Where it differs from the design

- **Zoom has one direction.** A positive zoom moves the camera farther out, so the wheel turned toward the player
  zooms out, and a key pair is written in, out (`keys "Equal" "Minus"`). `zoom-step` is metres per unit of mouse
  delta and per second at a full key or trigger.
- **The top-down and isometric rigs have `pan-speed`**, as the strategy rig does, for when they have no target. The
  free rig has a starting `pitch`. A first-person rig always starts level.
- **The rig runs just before the `camera` frame stage**, not after it, so frame systems in that stage see the pose
  that will be drawn.
- **The content reference lists every control name** in the `keys` rows, because the list is a `oneOf`. It is long,
  but it is what lets the content check catch a misspelt key with a suggestion.
- **The engine-wide content reference now includes the input kinds**, beside the scene kinds.
- **The sandbox's controls skip walking under the free and strategy rigs**, which use `move` themselves.

## 9. What was not done

- Camera collision: E5 sets `engine.cameras.probe`. Until then the third-person arm keeps its length.
- Player settings for input: sensitivity, inverted look, hold or toggle for held actions, and a screen for
  rebinding. They belong with the settings store in E8; `rebind`, `capture` and `shakeScale` are ready for it.
- Gamepads and pointer lock are not exercised in the browser checks: headless Chromium has no pad, and pointer lock
  needs a real user gesture. The pad maths is covered in Node; pointer lock was written to the browser's API.
- Touch controls, which the plan leaves for a later device module.
- Turning the isometric rig in 90 degree steps. Its `turn` axis turns it smoothly.
- The E2 gap stays: content reload does not touch a prefab's child entities. It is content work, not E4's.
- The ideas from the Pelagos review fall outside E4: a shader warm-up behind a progress screen belongs with level
  loading (E3's `loadLevel` progress) and the 2D layer (E8), seeded worlds with E7 and E12, and a performance
  overlay with the debug module (the host already reports `timings`).
