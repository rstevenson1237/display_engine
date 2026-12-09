# artgen-v0.15.0: the A1–A6 release, imported and audited

- **Purpose:** What image_tools' single A1–A6 release delivers against the handoff, where it differs, what is missing,
  and what the engine took from it.
- **For:** Robert, and the sessions that build E7's artgen part, E12 (levels from maps and kits) and E14 (strategy kit).
- **Version:** 1, 2026-12-09. The release is
  [`artgen-v0.15.0`](https://github.com/rstevenson1237/image_tools/releases/tag/artgen-v0.15.0) (image_tools commit
  `a32fa50`): `artgen-generate` 0.15.0, `artgen-runtime` 1.6.0, `artgen-mapgen` 0.14.1. The spec is
  [the handoff](../handoff/image_tools-artgen-A1-A6.md) and [the A4–A6 design](../design/A4-A6-artgen-3d-breadth.md).
  image_tools' own build notes are its `docs/GENERATE.md` sections 9 to 11 and `docs/BREADTH3D.md` sections 9 to 14.

## 1. Summary

The release delivers all six packages, as one release, at `GENERATION` 1, with every item of the handoff's release
checklist (E3) built and its accept lists recorded in image_tools' notes. Robert's four decisions are kept: articulated
models were built before kits, A5 game data goes into the recipe bundle for the content build, the release changes
command-line model output once (decimation and the new contouring solve), and leaves are solid geometry. Checked
here in Node with the installed package: keys worked out from bundle data alone match generation, bytes repeat,
`arraysToGlb(generateModelArrays(r))` equals `generateModel(r).glb`, A5 game data in the bundle equals what generation
gives, unapproved variants are refused, and the bundle is under its size budget (264 KB, 234 KB for the model-only
entry, against 500 KB and 350 KB) with no imports.

Nothing blocks the engine. Two contract changes need the engine to follow them (section 2), and the release notes
leave out three things the checklist asked them to state (section 3).

## 2. Where the release differs from the handoff

| Item | Handoff | Release | Effect on the engine |
|---|---|---|---|
| Socket nodes (D2, C5.5) | `socket:<name>` | `socket_<name>` | Find sockets by `socket_` or with the runtime's `modelSocket`. Reason: three.js's `GLTFLoader` strips `:` from node names, so the handoff's name could not be found. A good change, but D2 said "never" |
| Kit variant and leaf names (D2, C4.7.3) | `wall.2`, `door.leaf` | `wall_2`, `door_leaf`, `door-double_l`, `portcullis_gate` | Same reason (`.` is stripped). E12's level builder uses the underscore names |
| `RecipeEntry.model` grid sizes (D2, C6.4 step 3) | Recorded, for a search near variant 0's grid | Not recorded; the search was not built | None now. Variants pay the full grid search. image_tools' reason: a near search could pick another grid and change bytes by how a model was asked for |
| Prop speed (C6.7) | 20 ms in a worker | 22 ms; target moved to 25 ms | None that matters at load time |
| `scene(ctx)` (C6.4) | Every recipe skips drawing its sprite | Only scenes with a real size (`unit`); the tank and animals still draw | Those recipes cost more at load time |
| Kits' levels of detail | Several levels | The bench crypt kit has one (its 0.2 m slabs are thinner than a coarser grid) | Kit rooms draw at full detail at any distance |
| `ModelOptions` | Six fields | Adds `form`, `cell`, `scale`, `unreviewed` | Additive. The engine sets `unreviewed` only in development builds (D4) |
| `ModelResult.ms` | `scene`, `build`, `encode` | Adds step timings | Additive |
| `sourceHash` | Module and finish | Also the brief, sorted | A changed brief gets a new key. Good |
| Release scope | A1–A6 | Also the size gate, layered sprites, form primitives, reference sheets and token spend tools | None for the engine; sprite templates changed art for new assets |

## 3. What is missing or stale

1. **The release notes do not say that existing command-line model output changed.** The checklist (E3 step 10)
   required it. Every `artgen mesh` and `artgen rig` file changes bytes (decimation, the eigen-solve in contouring,
   static models now export three levels). A game that commits models should re-export them.
2. **The walk cycle changed sprite output too.** To plant feet, A5 made a planted foot move back at a constant speed.
   4-frame walks draw as before; walks with other frame counts change slightly. Decision 3 covered model output only,
   and the release notes do not mention it.
3. **The socket rename is not called out as a contract change** in the release notes; it only appears in a feature line.
4. **Stale labels.** The example bundles' `generator` line says `artgen 0.14.0` (exported before the version was
   raised). The status lines at the top of image_tools' `docs/GENERATE.md` ("A2 and A3 are not built yet") and
   `docs/BREADTH3D.md` ("A4b to A4d, A5 and A6 are not built yet") were not updated; the closing sections are current.
5. **An approved example model fails a check.** iso-dungeon's `pillar` model fails `texel-density` when generated from
   its bundle. The other four props pass every check.
6. **Not done, as image_tools' notes say:** a runtime helper for placing kit pieces or instancing parts; a building door
   that opens; playing the new creatures, vehicles, buildings and plants in an example game; a browser test that loads a
   `.parts.glb` through `GLTFLoader` (the kit test does load a `.kit.glb`); tank tracks; why the rigged hero's bytes
   differ between Node and Chromium (allowed by B4.5).

## 4. What the engine took

- `artgen-runtime` 1.5.0 → 1.6.0 (adds `articulatedModel`, `staticModel`, `modelSocket`) in the engine and the smoke
  example, `artgen-mapgen` 0.14.0 → 0.14.1, and `artgen-generate` 0.15.0, installed for E7's artgen part.
- The dungeon generator's version now includes mapgen's patch number (`10000 + minor × 100 + patch`, so 11401), so a
  patch release regenerates dungeons too. 0.14.0 was 1014 under the old rule.
- `packages/engine/src/artgen/generate.test.ts` checks the pinned release against the handoff's Part D with one recipe
  from iso-dungeon (`fixtures/recipes/`): `VERSION`, `GENERATION`, the calls, a stored key table, bytes that repeat,
  the array round trip, the A5 data and a refusal. A future artgen update that moves a key fails it.
- The committed art fixtures (`examples/smoke`, `examples/sandbox`) are unchanged. They are from earlier image_tools
  commits and still load; re-exporting them would change stored pictures and is left for when a phase needs the new
  output.

## 5. Engine work this release unblocks

- E7 section 9: the `recipe` worker job, `bake="load"` requests keyed by `requestKey`, arrays transferred from the
  worker (C7.4).
- E2/content build: read `RecipeEntry.model.game` for variant 0 into collider, speed and event defaults (C7.3).
- E3/E14: articulated and static models with levels in the model view, and sockets.
- E12: levels built from kit pieces and mapgen dungeons.
