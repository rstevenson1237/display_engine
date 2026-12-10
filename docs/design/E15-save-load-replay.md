# E15: save, load and replay

- **Purpose:** Design and build phase E15: save slots in browser storage, versions and migration for saves and content,
  recording and playing back replays in the debug tools, the reproduction bundle, and a replay check for each example.
  It also finishes the same-in-every-engine maths that E13 started: all simulation code moves off `Math.sin`, `cos`,
  `atan2`, `exp` and the rest, and the boundary lint keeps it off.
- **For:** The session that builds E15, and the phases after it: E16 (the debug overlay grows from this phase's debug
  panel) and E17 (the game scaffold wires saves the way the examples do).
- **Version:** 1, 2026-12-10. Status: designed and built 2026-12-10 (sections 9 to 11).
- **Read first:** [the plan](../PLAN.md) sections 6.4, 9.1 and phase E15; [the data contract](E1-E2-data-contract.md)
  sections 4.6 (commands and recordings), 4.9 (snapshots), 4.10 (the sim) and 5.8 (reload); [the E13 design](E13-third-person-kit.md)
  section 8 (why Node and Chromium disagree on `Math.sin`).

## 1. Summary

Everything this phase needs already falls out of the fixed-tick design: `sim.snapshot()` holds the whole game,
`sim.recording()` holds every command, and a fresh sim given the same start and commands reaches the same hash. E15
puts files, versions and tools around them. Seven decisions shape it:

1. **Two files, both plain JSON.** A *save* (`display-engine-save`) is a snapshot with a label, the level and the tick.
   A *replay bundle* (`display-engine-replay`) is a start snapshot, the commands recorded after it, the end tick and
   hash, and hashes at checkpoints on the way. The bundle is the plan's reproduction bundle: seed, content version,
   commands and a save in one file.
2. **A replay starts from a snapshot, not from tick 0.** Pages load levels between ticks (`engine.loadLevel`), which
   no command records, so a recording from tick 0 does not say how the game reached its level. The engine therefore
   takes a snapshot whenever a level is loaded from the page or a save is loaded, and a bundle replays from the latest
   one. A rule's `load-level` happens inside a tick and needs no mark.
3. **Saves survive content changes; replays do not.** A save made with other content loads with a report: live
   entities keep the values they were saved with, entities made afterwards take today's prefabs, the level's rule
   flags are fitted to today's rules, and components no plugin defines any more are dropped. A replay bundle restores only into the exact content it was made with, as `sim.restore` does today,
   because one changed number changes the run.
4. **Schemas carry a version and migration steps.** A component, resource, command or plugin save may declare
   `version` (default 1) and `migrate`, one function per old version that turns its saved data into the next version's.
   Snapshots record the versions above 1. Added fields need no step: loading already fills defaults. This is the plan's
   "migration when a schema changes" (section 6.4).
5. **Slots live in `localStorage`, behind an interface.** `saveSlots` keeps one JSON entry per slot under a key from
   the game id. Tests pass an in-memory store. Browser storage is a client concern, so the module is in the client
   layer and the sim never sees it.
6. **The debug panel is a client plugin shown with `?debug=1`.** It shows the recording's length, downloads a bundle,
   plays one back in the page (live input is shut out while it plays) and says whether the end hash matched. It opens
   from the address, not a key, because the engine's rule is that keys go through input actions.
7. **Every game example has a headless entry.** `examples/<game>/src/headless.ts` exports `HEADLESS: HeadlessGame`
   (the example's id, its seed and `create()`, a sim with the page's simulation plugins and no level loaded). Node
   tests, the page's own replay check and `npm run session -- replay <bundle>` all build sims from it.

The same-maths cleanup is section 6.

## 2. Versions and migration (core)

### 2.1. Declaring a version

```ts
export const Health = defineComponent('Health', { hp: t.num(100), max: t.num(100) }, {
  version: 2,
  migrate: { 1: (old) => ({ ...old, max: old.hitPoints, hp: old.hitPoints }) },
});
```

- `ComponentOptions`, and new `ResourceOptions` and `CommandOptions` (the third argument of `defineResource` and
  `defineCommand`), gain `version?: number` (a whole number from 1) and `migrate?: Record<number, Migration>`, where
  `Migration = (data: SaveObject) => SaveObject` works on saved JSON, not memory values.
- `Plugin` gains `saveVersion?: number` and `migrateSave?: Record<number, (data: unknown) => unknown>` for what its
  `save` returns.
- A definition with `version: n` must have a step for every version from 1 to n - 1. `defineComponent` and the others
  throw at once otherwise, naming the missing step.

### 2.2. The snapshot

`SNAPSHOT_FORMAT` becomes 2. The snapshot gains `versions: Record<string, number>`, keyed `component:<name>`,
`resource:<name>`, `command:<name>` and `plugin:<name>`, holding only versions above 1. A format 1 snapshot reads as
format 2 with no versions.

`migrateSnapshot(snapshot, registry, { unknown })` (in `core/migrate.ts`) returns a new snapshot in today's format and
versions, and a list of what it did:

- Each saved row, resource, pending command and plugin save whose recorded version is below today's runs its steps in
  order. A recorded version above today's throws: the save comes from a newer build.
- A component, resource, command or plugin save that no plugin defines throws when `unknown` is `'error'`, and is
  dropped with a note when it is `'drop'`. Dropping a component drops its rows only; the entity stays.

### 2.3. Restoring

```ts
sim.restore(snapshot);                                 // as today: same content only, unknown names throw
const report = sim.restore(snapshot, { content: 'changed' });
// report: { contentChanged: boolean, migrated: string[], dropped: string[] }
```

- `RestoreOptions.content` is `'same'` (default) or `'changed'`. With `'changed'`, a different content hash is allowed
  and unknown names are dropped.
- `restore` always migrates first. It returns the `RestoreReport`.
- `Plugin.restored(sim, report)` gains the report. The content plugin uses it: when `contentChanged`, it fits the
  level state's rule lists to the level's rules today, keeping the flags of the rules that remain (`fitLevelState`).
  It does not rewrite live entities' config fields from today's prefabs, as reload does: code that spawns an entity
  may set config fields (a unit's team), and no content records that.

## 3. Save files and replay bundles (core)

### 3.1. Saves (`core/save.ts`)

```ts
export interface SaveFile {
  kind: 'display-engine-save';
  format: 1;
  engine: string;        // ENGINE_VERSION
  game: string;          // the game's id, such as "crypt"
  label: string;         // what the slot list shows
  level: string;
  tick: number;
  snapshot: Snapshot;
}
makeSave(sim, { game, label? }): SaveFile
readSave(json: unknown, game?: string): SaveFile   // checks kind, format, and game when given; throws a clear message
loadSave(sim, save): RestoreReport                 // sim.restore(save.snapshot, { content: 'changed' })
```

### 3.2. Replay bundles (`core/replay.ts`)

```ts
export interface ReplayBundle {
  kind: 'display-engine-replay';
  format: 1;
  engine: string;
  game: string;
  seed: number;
  tickRate: number;
  content: string;                       // the content hash
  note: string;
  start: Snapshot;
  commands: CommandRecord[];             // delivered after start.tick
  checkpoints: [tick: number, hash: string][];
  end: { tick: number; hash: string };
}

class Recorder {
  constructor(sim: Sim, options?: { every?: number });   // checkpoint spacing in ticks, default 0: none
  mark(): void;          // start again from here: a snapshot and the recording's length
  afterTicks(): void;    // between ticks: adds a checkpoint once `every` ticks have passed since the last
  readonly startTick: number;
  bundle(game: string, note?: string): ReplayBundle;
}
playBundle(sim, bundle, options?: { onTick?(tick: number): void }): ReplayResult
// { tick, hash, matches, firstMismatch: number | null }  firstMismatch: the first checkpoint tick that differed
readBundle(json: unknown): ReplayBundle
```

- `mark` keeps the commands still pending in the snapshot (they are in `snapshot.commands`), and later commands come
  from `sim.recording()` past the marked length, so no command is sent twice.
- `playBundle` restores `start` with the same-content rule, queues `commands` with `sim.replay`, runs to each
  checkpoint and compares, then runs to `end.tick`. A seed or tick-rate mismatch with the sim throws before anything
  runs.
- `Sim` gains `liveInput: boolean` (default true). While false, `send` drops the command and counts it in
  `sim.dropped`; `replay` still queues. Playback in the page turns it off so the keyboard cannot change a replay.

### 3.3. Headless games

```ts
export interface HeadlessGame {
  readonly id: string;           // the example folder's name, written into saves and bundles
  readonly seed: number;
  create(): Promise<Sim>;        // the page's simulation plugins, no level loaded
}
```

Exported as `HEADLESS` from each game example's `src/headless.ts`. The four that exist (crypt, depths, arena,
skirmish) keep their current functions and add `HEADLESS`; the three slices gain the file.

## 4. The browser side

### 4.1. Engine changes (`render/engine.ts`)

- `engine.restore(snapshot, options?)`: async. Reads the level from the snapshot's `LevelState`, runs each part's
  `prepareLevel` and preloads the level's assets, then `sim.restore`, frees every view (`ViewSet.clear()`), clears the
  blender, swaps the level's asset group, preloads per-entity assets and calls each part's new `restored?()`. Returns
  the `RestoreReport`.
- `ClientPart` gains `levelLoaded?(id)`, called at the end of `engine.loadLevel`, and `restored?()`.
- `engine.recorder`: a `Recorder` with checkpoints every `tickRate * 2` ticks. `loadLevel` and `restore` call `mark`;
  every frame with ticks calls `afterTicks`.

### 4.2. Save slots (`save/`, client layer)

```ts
const saves = saveSlots({ game: 'crypt', storage? });  // a ClientPlugin; storage defaults to localStorage
saves.list(): SlotInfo[]                 // { slot, label, level, tick, content, sameContent }
saves.saveGame(slot, label?): SlotInfo   // between ticks; not `save`, which plugins use for outside state
saves.loadGame(slot): Promise<RestoreReport> // via engine.restore; throws on an empty slot
saves.has(slot), saves.remove(slot), saves.read(slot): SaveFile | undefined
```

- Keys are `display-engine:<game>:slot:<slot>`. A slot that does not parse is listed as damaged, with a warning, and
  never stops the game.
- A full storage (`QuotaExceededError`) throws from `save` with a message that says so; the ui shows it as a caption.

### 4.3. Menus

The ui plugin takes `saves` in its options. Two new item actions: `do="save" target="<slot>"` saves and closes the
menu back to play with the caption text `saved`, and `do="load" target="<slot>"` loads and resumes play; a load button
for an empty slot is disabled. Captions use the text ids `save-done`, `save-failed` and `load-failed`; a game that shows
save buttons defines them in its `content/text/`. The crypt, depths, arena and skirmish
pause screens get "Save game" and "Load game" for slot `quick`.

### 4.4. The debug panel (`debug/`, client layer)

`replayPanel({ saves?, game })`: a client plugin that adds a small fixed panel when the page address has `debug=1`:

- the ticks recorded since the mark, and the commands;
- **Download replay**: the bundle as `<game>-<tick>.replay.json`;
- **Play replay…**: a file picker; the bundle is restored with `engine.restore`, `liveInput` is turned off, its
  commands queued, and the page plays it at normal speed; at the end it pauses and shows "matched" or "differs from
  tick N";
- **Stop**: turns live input back on.

`panel.play(bundle)` and `panel.state` are there for checks.

### 4.5. The session tool

`npm run session -- replay <bundle.json> [--example <name>]` loads `examples/<game>/src/headless.ts`, plays the bundle
and prints one JSON line `{ game, ticks, hash, expected, matches, firstMismatch }`. Exit code 0 when it matches, 1 when
not.

## 5. Checks

- **Node, core:** migration (a two-step component migration, a resource and a plugin save, format 1 snapshots, a newer
  version throws, unknown names dropped or thrown), restore with changed content (the crypt with a retuned ghoul: live
  ghouls keep their saved values, a new one takes the new speed),
  `Recorder` and `playBundle` (pending commands at the mark are not doubled; a changed command is found at its
  checkpoint), `liveInput`, `readSave` and `readBundle` errors.
- **Node, every game example:** `tools/session/replay.test.ts` plays each of the seven games with a short script of
  commands (its bot where it has one), marks halfway, writes the bundle through `JSON.stringify` and back, and replays
  it in a fresh headless sim to the same hash; and saves through `makeSave`/`readSave`/`loadSave` into a fresh sim and
  continues to the same hash.
- **Browser** (`tests/accept/saves.spec.ts`, `npm run accept:saves`), for each of the seven games: play, save to a slot,
  play on to tick T and note the hash and the commands after the save; reload the page, load the slot, replay those
  commands, and reach the same hash at T. For the crypt: the debug panel downloads a bundle, the session tool replays
  it from the command line to the same hash, and the panel plays it back in the page to "matched". The crypt's pause
  menu saves and loads.
- **Lint:** the boundary lint fails on the new banned calls in a fixture.

## 6. Same maths everywhere in the simulation

- `core/same-maths.ts` gains `sameTan`, `sameHypot(x, y, z?)` (`Math.sqrt` of the sum of squares), `setAxisAngle(q,
  axis, angle)`, `rotateAxisAngle(v, axis, angle)` and `setEulerYXZ(q, x, y, z)`.
- Every simulation use moves to them: kit-fps (player facing, enemy aim, bot), kit-common (weapon spread, world
  things), kit-tps and kit-rts (hypot, tan), nav, ai, physics' character body, procgen's generators and plan, content's
  rotation decoding and `t.rot`, and the slices', sandbox's and arena's game rules. `x ** 2` becomes `x * x`.
- The boundary lint's `BANNED_MATH` grows to every inexact `Math` function: `sin`, `cos`, `tan`, `asin`, `acos`,
  `atan`, `atan2`, `sinh`, `cosh`, `tanh`, `asinh`, `acosh`, `atanh`, `exp`, `expm1`, `log`, `log1p`, `log2`, `log10`,
  `pow`, `cbrt`, `hypot`. A new rule `sim-maths` bans the `**` operator and calls of three.js methods that use them
  inside: `setFromAxisAngle`, `setFromEuler`, `applyAxisAngle`, `applyEuler`, `makeRotationX`, `makeRotationY`,
  `makeRotationZ`, `makeRotationAxis`, `makeRotationFromEuler`, `setFromQuaternion`, `angleTo`, `slerp`,
  `slerpQuaternions`, `rotateTowards`, `setFromSphericalCoords`, `setFromCylindricalCoords`, `setFromSpherical`,
  `setFromCylindrical` and `rotateAround`. The lint has no types, so the method name is enough.
  `core/same-maths.ts` itself is exempt.

## 7. Not in this phase

- Cloud saves, save thumbnails, autosave on a timer (a game can call `saves.saveGame('auto')` when an event arrives).
- Replays that seek backwards or play faster than real time in the page (the command line plays at full speed).
- Migrating KDL content files when a kind's schema changes: content is compiled from source, so a schema change is
  fixed in the source and caught by `content:check`.

## 8. Order of work

1. Same maths and the lint rule (section 6). Checks green, commit.
2. Versions, migration, restore with changed content, saves, bundles, `liveInput` (sections 2 and 3). Commit.
3. Headless entries and the Node replay check for every game. Commit.
4. Engine restore, save slots, menus, the debug panel, the session tool (section 4). Commit.
5. The browser check, closing notes, the skill's section.

## 9. What was built

| Part | Files |
|---|---|
| Same maths: `sameTan`, `sameHypot`, `setAxisAngle`, `rotateAxisAngle`, `setEulerYXZ`; every simulation use moved to them (kits, nav, ai, physics, procgen, content's rotations and `t.rot`, the slices', sandbox's and arena's rules); the lint rule `sim-maths` | `core/same-maths.ts`, `tools/boundaries/config.ts` and `lint.ts` |
| Versions and migration: `version` and `migrate` on components, resources and commands, `saveVersion` and `migrateSave` on plugins, snapshot format 2 with `versions`, `migrateSnapshot` | `core/schema.ts`, `core/plugin.ts`, `core/migrate.ts`, `core/snapshot.ts` |
| `sim.restore(snapshot, { content })` returning a report, `liveInput` and `dropped`, replayed commands held until their tick | `core/sim.ts`, `core/commands.ts` |
| Save files and replay bundles: `makeSave`, `readSave`, `loadSave`, `Recorder`, `playBundle`, `readBundle`, `HeadlessGame` | `core/save.ts`, `core/replay.ts` |
| After a restore with other content, the level's rule flags fitted to today's rules | `content/reload.ts` (`fitLevelState`), `content/plugin.ts` |
| `engine.restore`, `engine.recorder` (marked at every page level load and restore, checkpoints every two seconds of ticks), `engine.stopAt`, `ClientPart.levelLoaded` and `restored` | `render/engine.ts` |
| Save slots in `localStorage` | `save/index.ts` (`display-engine/save`) |
| Menu buttons `do="save"` and `do="load"`, captions `save-done`, `save-failed`, `load-failed` | `ui/kinds.ts`, `ui/plugin.ts` |
| The replay panel (`?debug=1`) and `saveCheckHooks` for browser checks | `debug/index.ts` (`display-engine/debug`) |
| `npm run session -- replay <bundle.json>` | `tools/session/args.ts`, `cli.ts` |
| `HEADLESS` in all seven games; every game page has slots, the panel and the check hooks; the four menu games have Save and Load on the pause screen | `examples/*/src/headless.ts`, `main.ts`, `content/ui/screens.kdl` |
| The strategy controls forget the selection and groups after a restore | `kit-rts/controls.ts` |
| Nav bakes after a restore exactly when the unbroken run would | `nav/plugin.ts` (`NavVersions.baked`) |

Checks:

| Check | File |
|---|---|
| 8 core checks: definitions refuse missing steps; component, resource, command and plugin migrations from a format 1 snapshot, and the game runs on the same; newer versions and unknown names; content changes; save files; the recorder and bundles (no doubled pending commands, a changed command found at its checkpoint, seed, rate and content refused); live input | `core/save.test.ts` |
| Same maths against three.js, and the lint rule | `core/same-maths.test.ts`, `tools/boundaries/lint.test.ts` |
| Save slots: save, list, load, remove, damaged and full storage, other content | `save/save.test.ts` |
| Every game (crypt, depths, arena, skirmish and the three slices): a bundle marked part way replays through JSON to the same hash at every checkpoint and the end; a save through JSON loads into a fresh sim and continues to the same state. The crypt with a retuned ghoul loads an old save | `tools/session/replay.test.ts` |
| Browser, every game: play, save to a slot, play on; reload, load, send the same commands, same hash. The crypt: a bundle made in the page replays from the command line and in the panel to "matched" while keys are held; the pause menu saves and loads, and Load is disabled with nothing saved | `tests/accept/saves.spec.ts` (`npm run accept:saves`) |

## 10. Where it differs from the design

- **Saves made with other content keep their live values.** The design wrote today's config fields over live
  entities, as reload does. Building it showed two problems: a config field may be set by the code that spawned the
  entity (a unit's team, a projectile's damage), which no content records; and kit-common's `Health.hp` is config
  that changes in play, so a loaded ghoul came back healed. Live entities now keep what was saved; entities made
  afterwards take today's prefabs; only the level's rule flags are fitted.
- **`sim.replay` holds commands until their tick.** It used to queue them all at once, so a replaying sim's snapshot
  held commands the original had not been sent yet, and every checkpoint hash differed although the end matched.
  Commands now wait outside the snapshot and are sent as their tick starts, in record order, with the same sequence
  numbers.
- **A snapshot taken as a level loads restored differently.** Nav bakes on the first tick after a load; a restore baked
  at once, so the grid's obstacle versions differed from tick 1 and a page replay from a level-load mark failed at its
  first checkpoint. `NavVersions` now keeps the hash of what the last bake depended on, and a restore bakes at once
  only when the world still matches it.
- **The slot methods are `saveGame` and `loadGame`.** `save` and `load` are the plugin hooks for state kept outside the
  world, and the slots object is a plugin: the sim would have called `save(sim)` on it.
- **`engine.stopAt` is new.** The page's playback stops on each checkpoint tick to compare hashes; the host runs no tick
  past it.
- **The browser check serves its own examples.** The shared fixture serves one example per file, and this file checks
  seven. The slices are driven by keys and the mouse, the bots drive the crypt, depths and arena, and the skirmish
  gets two queued orders while its computer opponent plays.
- **The lint rule is named `sim-maths`** and covers `Math.<inexact>`, `**` and the three.js methods. Content's rotation
  decoding moved to `setEulerYXZ`, so seven generated content files changed in their last digits.
- The slices' pages take their seed from `HEADLESS`, and the tools' TypeScript settings gained `DOM.Iterable`, since
  the replay check type-checks engine code through the examples.

## 11. What was not done

- Rewriting live entities' tuning from changed content (section 10); migrating KDL source files.
- Autosave, thumbnails, cloud saves; seeking or fast playback in the page (the command line plays at full speed).
- Saves and the panel in the sandbox, smoke and content-demo examples, which are demos rather than games.
- A key to open the debug panel: it opens from the address, as keys go through input actions.
- `Health.hp` and other kit fields that change in play are still config, so a content reload in development resets
  them. Marking them `.state()` is a small follow-up.
