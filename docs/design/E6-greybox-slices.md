# E6: three greybox slices

- **Purpose:** Build phase E6: three tiny greybox games that use only what E1 to E5 built, a browser check that plays
  each to its goal, a findings note, and the engine changes the findings call for.
- **For:** The session that builds E6, and the kit phases (E11, E13, E14) that grow out of these slices.
- **Version:** 1, 2026-12-06. Status: built 2026-12-07 (sections 4 to 6).
- **Read first:** [the plan](../PLAN.md) section 5 and phase E6, [the E4 design](E4-input-and-cameras.md) section 1
  and [the E5 design](E5-physics-and-character.md) sections 1 to 4. The plan marks E6 as a Sonnet phase, so this is the
  short note that 11.1 asks for. It changes no earlier note.

## 1. Summary

Each slice is an example game in `examples/`, built the way the sandbox is: rules as systems in `src/sim/`, the page
and its controls outside it, every number, asset name and player-facing string in KDL. A slice reaches its goal only
through commands, so a Node test can play it with the same commands the page sends and check the state hash repeats.

| Slice | Folder | Plays | Goal |
|---|---|---|---|
| First-person | `examples/fps-slice` | Walk with `move`, look with the mouse through the `first-person-camera` rig, `fire` a ray | Every target is hit: the sim raises `cleared` |
| Third-person | `examples/tps-slice` | Run with `move` relative to the orbit camera (`third-person-camera`), turn it with the mouse, jump | Every checkpoint is crossed in order, round the obstacles: the sim raises `finished` |
| Strategy | `examples/rts-slice` | Pan the `strategy-camera` with `move`, drag a box with `select`, `order` with the other button | All 20 units stand round the ordered point: the sim raises `arrived` |

Three decisions shape the rest:

1. **Aim and selection are commands.** The rig's yaw and pitch are client state (E4 decision 4), so the first-person
   `fire` command carries them; the sim casts from the player's eye, never from the camera. Strategy selection is a
   `select` command naming entities, which the sim turns into a `selected` component, so orders and replays need no
   client state.
2. **Goals are events, reactions are level rules.** Systems keep the count (targets left, next checkpoint, units
   arrived) and raise one event when the goal is met. What the level does about it (show a beacon, open a door) is an
   `on` rule in KDL, which tests the rules system from E2 in a game.
3. **No kit code yet.** Walking from a command, camera-relative movement and the test hook appear in more than one
   slice. They stay copied, as PLAN.md 11.3 asks, and the findings note lists them for the kits.

## 2. Files

Each slice has the sandbox's files (`package.json`, `index.html`, `vite.config.ts`, `tsconfig.json`,
`content.config.ts`, `src/main.ts`, `src/controls.ts`, `src/sim/game.ts`, `content/`) plus `src/play.test.ts`, the
Node play-through. Browser checks are `tests/accept/fps-slice.spec.ts`, `tps-slice.spec.ts` and `rts-slice.spec.ts`,
each with an `accept:<name>` script. The findings note is `docs/findings/E6.md`.

## 3. Tests that define done

1. In Node, for each slice: the command script plays to the goal event, and two runs end with the same state hash.
2. In Chromium, for each slice: Playwright plays to the goal with keys and the mouse only (the hook steps ticks and
   reports state; it never sends commands itself), and a stored picture of the start matches.
3. `npm run lint:boundaries` and `content:check` pass, and no slice's TypeScript holds a tuning number or asset name.
4. Every check from E0 to E5 still passes, and their pictures do not change.

## 4. What was built

| Part | Where |
|---|---|
| The first-person slice: walk, mouse look through `first-person-camera`, `fire` along the aim, targets that go down, `cleared` | `examples/fps-slice/` |
| The third-person slice: run relative to the orbit camera, jump, four sensor pads in order round a wall, pillars, a long wall and a hurdle, `finished` | `examples/tps-slice/` |
| The strategy slice: pan the strategy rig, box-select with a drawn box, a ring view under selected units, `move-order` to formation slots, `arrived` | `examples/rts-slice/` |
| Node play-throughs that reach each goal from commands and repeat the state hash | `examples/*-slice/src/play.test.ts` |
| Browser checks that play each slice to its goal with keys and the mouse, with a stored picture of each start | `tests/accept/{fps,tps,rts}-slice.spec.ts` (`npm run accept:<slice>`) |
| The findings note | `docs/findings/E6.md` |
| Engine changes the findings called for: spawn grids (`columns`, `spacing`), `input.pointer`, `engine.pointerRay`, `engine.screenPoint`, `engine.size`, `engine.loadLevel()` with no id, English plurals for the generated id lists | `content/level.ts`, `input/`, `render/engine.ts`, `content/compile.ts` |
| `stepHook` and `mouseLook` for browser checks | `tests/accept/fixtures.ts` |

All of section 3 passes. E3 to E5's pictures did not change, and their checks pass.

## 5. Where it differs from the design

- **The strategy slice has no physics.** Its units walk on flat ground and never collide, so it lists neither the
  physics plugin nor `physicsContent`, and it picks the ground with a plane at y = 0.
- **Browser checks turn cameras with synthetic mouse-move events** (`mouseLook`), not Playwright's cursor, which jumps
  on its first move and stops at the window's edge. Clicks, drags and pointer positions use Playwright's mouse. The
  findings note says why.
- **The first-person check clicks at the middle of the canvas**, where the crosshair is; that first move turns the
  camera, and the check turns it back before it walks.
- **Section 1's decision 3 held, with one exception:** the browser checks share `stepHook` and `mouseLook`, since
  those are test tools, not kit code.

## 6. What was not done

- No HUD, sound or menus: those are E8 and E9. Shots, hits, pads and orders are reported only to the test hook.
- No shared walking component or controls part: they stay copied in the sandbox and two slices (findings section 4).
- Mouse look still counts before pointer lock; camera collision still misses the first frame before any tick. Both
  are in the findings note for E11 and E5's owner.
- No separation, paths or formations that keep their shape for the strategy units (E10, E14).
