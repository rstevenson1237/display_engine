# E28: the first-person kit as a contract

- **Purpose:** Say what the first-person contract holds, how it differs from the third-person one, and how the two games move onto it.
- **For:** The session that builds E28, and later sessions that change the contract.
- **Version:** 1, 2026-12-25. Status: built, 2026-12-25 (sections 7 to 9). Since 2027-01-01 it is two
  contracts and a package: [the E33 design](E33-first-person-modules.md).
- **Read first:** [the plan](../PLAN.md) phase E28, [the E23 design](E23-contract-trial.md) for what a contract is and why, and
  [contracts.md](../contracts.md) for what belongs in one. The kit that the contract describes is in [the E11 design](E11-first-person-kit.md).

## 1. The parts

The same four as in E23, with the same decisions (E23 section 2).

| Part | Where |
|---|---|
| Rules | `packages/engine/contracts/first-person/SKILL.md`, and `contract.json`, which names the exports for the commands of phase E30 |
| Names | `display-engine/contracts/first-person` for pages, and `…/first-person/sim` for simulation code |
| Checks | `display-engine/contracts/first-person/checks` |
| Version | `FIRST_PERSON_CONTRACT` |

## 2. Where the line runs

`kit-common` owns weapons, shots, projectiles, ammunition, doors, pickups, health and teams, and stays code. So the contract does not say how a shot
works. It says when a module must ask for one, from where and along which line.

| The contract says | The module chooses |
|---|---|
| The player walks, jumps, fires, uses and switches weapons on commands | Whether walking has a run-up, and whether an early shot is kept |
| A shot leaves the eye of the player's camera rig, along the aim in the command | What else `fps-use` works on, besides doors |
| What makes an enemy start a hunt, when it may attack, when it gives up | How it searches, takes cover, moves while it fires, and how fast it turns |
| The held weapon is drawn over the scene from its `weapon-view` record | How it is drawn, and how it kicks and sways |
| The names of the HUD's values | How hurt is shown beyond the flash |

Two things follow from the genre:

1. **The page owns the aim.** The simulation cannot see the camera, so each `fps-fire` and `fps-use` carries its yaw and pitch.
2. **A module offers one function to other code,** `eyeHeight(world, player)`. Fights are seen through `kit-common`'s events and components, so there is no
   counterpart of `fighter()`. The checks judge an enemy by where it goes and what it shoots.

## 3. What the contracts now share

The third-person checks held parts that this contract and the strategy contract (E29) need as well. They move to two files in
`src/contracts/`:

- `checking.ts`: the type `ContractCheck<Module>`, `must`, `near`, `nearAngle`, and the run with `Math.sin` and its like rounding differently.
- `broken.testkit.ts`: makes the broken copies of a kit. It is left out of the packed engine.

Each contract keeps its own `stage.ts`, since the small worlds differ.

## 4. The scripted player

`FirstPersonBot` is the kit's `FpsBot`, moved into the contract. It walks along the nav grid to an anchor, shoots the enemies it sees and opens the
doors in its way. It sees a module only through the contract. `FpsBot` stays as the same player with the kit filled in.

## 5. The two games

The crypt and the depths each get `src/first-person.ts` and `src/first-person-view.ts`, one line each, which name the kit as their module. Everything else in
them imports only the contract. Each runs the checks in its own `contract.test.ts`, so that a game which changes its module finds out what it broke.

## 6. How we know it works

- `kit-fps` passes every check.
- A broken copy of the kit fails the check of each rule, in that check's own words. The whole-game check, W1, has none.
- The rule numbers in the text and in the checks are the same.
- **Both games play to the same state hash as before.** Recorded before the change, with their scripted players and seeds:

| Game | Tick | Hash |
|---|---|---|
| crypt | 500 | `0fa0ade39c360344` |
| crypt | 1000 | `59dbf9dbf4444028` |
| crypt | 2500 | `d1a4480758c4586d` |
| depths | 900 | `694bf78896bb3661` |
| depths | 3000 | `af156545848c6e61` |
| depths | 9000 | `d9c67bea1ea933e5` |

There is no fresh build. The first game that writes a module from the contract is its trial.

## 7. What was built

The contract as in sections 1 to 5, with 25 checked rules and eight for the page. `kit-fps` passes every check, and 24 broken copies fail, each in the
words of its own rule. The crypt and the depths reach every hash in section 6, unchanged. `kit-fps` takes its names from the contract and offers itself as
`kitFpsModule` and `kitFpsView`.

Writing the checks found two faults in the kit. Both are fixed:

- **An enemy could stop behind a wall and stay there.** An agent arrives by its straight-line distance, and the kit set that to 0.6 of the attack range. With
  a range of 18 m, an enemy hurt from behind a wall 6 m away never moved. Out of sight, it now keeps coming until it sees its target (E2).
- **A game saved while walking went on walking after it was loaded** with no key held, because the controls send a direction only when it changes. They now send it
  again after a load (V4), and `crypt.spec.ts` checks it.

## 8. Where it differs from the design

- **Contracts share more than planned:** `checking.ts` also holds the tick rate, and it leaves `Math.atan2` alone where the standard fixes its result, since the engine's
  `sameAtan2` relies on that.
- **`FirstPersonBot` keeps the option names of `FpsBot`,** so the type is still `FpsBotOptions`.

## 9. What was not done

- No fresh build. The first game that writes a module from this contract is its trial, and its questions will show where the text is silent.
- The page rules, V1 to V8, have no check that a game can run. The crypt's browser check covers walking, turning, firing, the kick, the HUD's values and V4.
- No limit on time per tick, since none was measured for this kit with many enemies.
- Taking `kit-fps` out of the engine's entry points. That is phase E31.
