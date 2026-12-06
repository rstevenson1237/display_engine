# E6: three greybox slices

- **Purpose:** Build phase E6: three tiny greybox games that use only what E1 to E5 built, a browser check that plays
  each to its goal, a findings note, and the engine changes the findings call for.
- **For:** The session that builds E6, and the kit phases (E11, E13, E14) that grow out of these slices.
- **Version:** 1, 2026-12-06. Status: in progress.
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
