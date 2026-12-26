# E27: contracts for making models, sprites, portraits and icons

- **Purpose:** Let a session write the code that makes a game's assets from a contract alone, and let a machine check everything about the
  result that a machine can judge.
- **For:** The session that builds E27, and later sessions that change an asset contract.
- **Version:** 1, 2026-12-26. Status: built and tried. Robert approved the trial's art on 2026-12-26.
- **Read first:** [the rules for contracts](../contracts.md), [the E25 design](E25-theme-record.md) section 3 for records and looks, and
  [the E26 design](E26-review-page.md) sections 2 to 5 for briefs and review.

## 1. Summary

Eight decisions shape the phase:

1. **A maker is a plain function:** `make(record, look)` gives plain data. It draws nothing on the graphics card, so it has nothing to free, and the
   same function runs in Node, in a worker and in the page.
2. **The engine turns that data into files that the game already knows.** A model becomes a `.glb` and a `model` record, and a sprite becomes a
   pack and a `sprite` record. `art-model`, `art-sprite`, `animator`, stand-ins, batches and the review page work on them unchanged. A picture stays
   pixels, because each game draws its interface in its own way.
3. **`content.config.ts` lists the makers.** That one line registers their kinds, writes their files and shows them on the review page.
4. **Four contracts, one core.** `model`, `sprite`, `portrait` and `icon` share the rules about names, sameness and colour (N, R and C),
   and each adds its own.
5. **The checks run on the game's own assets,** not on samples: every record of every maker, against its brief. So an asset contract keeps
   guarding a game each time a record is added.
6. **The brief says what is wanted.** It gains `triangles`, `sockets` and `facings`. The numbers that differ from game to game are there, not in the checks.
7. **Colours are checked by taking them away.** In a look where every colour is the same one, an asset that takes its colours from the theme is that colour all
   over. Anything else that shows is a colour written in code.
8. **What a machine cannot judge is a V rule,** which the person who reviews the asset holds it to.

## 2. A maker

```ts
export const DummyKind = defineKind('dummy', { sack: themeColor('muted'), wood: themeColor('accent'), height: t.num(1.7) });

export const models: ModelMaker[] = [
  defineModelMaker({ kind: DummyKind, version: 1, make: (record, look) => ({ bones, parts, clips, sockets }) }),
];
```

| Maker | Gives | Its asset's id |
|---|---|---|
| `defineModelMaker` | `MadeModel`: `parts` (positions, triangles, colours, the bone each follows), `surfaces`, `bones`, `clips`, `sockets` | The record's |
| `defineSpriteMaker`, with the `pack` it goes in | `MadeSprite`: `width`, `height`, `anchor`, `facings`, `states` with their frames | The record's |
| `definePictureMaker` | `MadePicture`: `views`, and named `points` such as the eyes | `<kind>/<record>` |

- Every model of a kind comes from its own record, and the maker's `version` rises when the same record and look give another result.
- **A model's colours are vertex colours,** and all parts with one surface are drawn at once. So a model costs one draw call for each surface,
  however many parts it has.
- **The writer rounds** positions to a hundredth of a millimetre and colours to 16 bits. So `Math.sin` in a maker, or a three.js geometry,
  gives the same file on every machine. The check runs the maker with maths that rounds differently and compares the files.

## 3. From maker to game

`npm run art:sync` makes everything and writes it. The development server does the same when it starts and when content changes.

| Written | Where |
|---|---|
| Models | `<assets>/models/made/<id>.glb` |
| Sprites | `<assets>/<pack>/pack.json` and its atlases |
| `model` and `sprite` records | `art.gen/made.kdl` |

`art check`, part of `content:check`, fails for a made file that is missing, out of date or left over. The files are committed like artgen's: the recipe
that makes them again is the maker.

**Records come before content.** A prefab names a model whose record the maker's run writes, so the makers cannot wait for the whole content to
compile. `compileContent` takes `only`, a set of kinds: the first pass reads the makers' kinds, themes, `game` and packs, and checks nothing else.

## 4. The rules

Shared, with the same number in all four contracts:

| Rule | What it says |
|---|---|
| N1 | There is an asset, and each is whole: sizes agree, names exist, every number is finite |
| N2 | Each asset has a brief that says what its contract needs |
| R1 | The same record and look give the same asset. The maker changes neither, and keeps nothing from one asset to the next |
| R2 | No clock, no unseeded random numbers, and no result that hangs on the last digit of a sine |
| R3 | It gives plain data, so there is nothing to free |
| C1 | Every colour comes from the look |
| C2 | Every colour field of the record can be seen in some asset |

| Contract | Its own rules |
|---|---|
| `model` | M1 stands on the ground at the origin, M2 height, M3 triangles, M4 faces turned outward, M5 surfaces, A1 states, A2 each moves, A3 loops close, A4 stays in place and above the ground, K1 sockets |
| `sprite` | S1 frames of one size with nothing cut off, S2 height, S3 feet on the anchor, S4 facings that differ, A1 states, A2 each moves, A3 holds its place |
| `portrait` | P1 one size for all, P2 whole pixels, P3 expressions, P4 the eyes, P5 one person, P6 nobody looks like another |
| `icon` | I1 square and one size for all, I2 whole pixels, I3 fills its square, I4 clear corners, I5 told apart without colour, I6 stands out from the panel |

## 5. Taking one into a game

`npm run contract -- add icon` works as for the other contracts. Its `contract.json` differs in two ways: `"assets": true` says that the checks
take the game's makers and its content, and that the types come from `display-engine/contracts/icon`; `example.content` names a file of
records and briefs, which goes to `content/icon.kdl` with the example. The command prints the line for `content.config.ts`.

## 6. Tests

- Every example passes its contract, and a broken asset for each rule fails that rule's check in its own words.
- A made model goes through three.js's own loader: bones, clips, sockets, triangles and colours come out as they went in.
- `art:sync` writes nothing the second time, `art check` names a changed, a missing and a left-over file.
- In the browser: the sandbox's `made` level draws a made model and a made sprite, and leaving the level frees them. The review page shows all
  four kinds.
- `accept:scaffold` takes every contract, asset contracts included, into a new game.

**The trial.** One real asset for each contract, made for the arena by a session that sees only the contracts. Robert judges them on the review page.

## 7. Left out

- **Textures, levels of detail and normal maps.** Vertex colours suit the low-poly look, `stand-in` covers distance, and nobody has asked for lit made sprites.
- **Variants from a seed.** A game writes a record for each asset. Crowds made from a seed can wait for a game that wants them.
- **Making assets while the game runs.** Nothing stops a page from calling a maker, but the engine adds no loader for it.
- **Tiles, effects and animated pictures.** Each would be a contract of its own.

## 8. What was built

Everything in sections 1 to 6. The makers are in `packages/engine/src/makers/`, the files are written by `content/dev/makers.ts`, the shared checks are
in `contracts/assets.ts`, and each contract's own are in its `checks/`. The sandbox makes two training dummies, a slime, two villagers and three items, and they
are the examples that a game copies.

Each broken asset was read for what its check says, not only for whether it fails.

## 9. Where it differs from the design

- **A picture's views count as its states** when the review holds it to its brief. Until then a brief that asked a portrait for `angry` was told that there was none.

- **A sprite is shown at its brief's height,** where the review page counted its whole frame. **A model's picture has room for its widest swing.**

### The trial

A session that saw the contracts and none of the examples made a raider, a hound, two portraits and three icons for the arena in about 20 minutes. All 57 checks
passed. They are in `examples/arena/src/makers/`, and its notes are beside them. What they changed, all in version 1, since no game had it yet:

| It found | What changed |
|---|---|
| A test that compiles content with `config.plugins` did not know the makers' kinds | `defineContentConfig` adds them |
| A list that a maker gives twice failed R1, and then six other checks with odd messages | R1 puts everything back, and says what to look for |
| P5 said half and checked 40% | It checks half |
| The model contract did not say when a blow lands, how fast a walk is, whether a weapon counts in the height, or that metal looks dark | It says so |
| The sprite contract did not speak of the size of a pixel or the camera's height | It says whose choice they are |
| A thigh showed through a tunic while every check passed | Nothing. That is rule V5, for the person who looks |

## 10. What was not done

- **No check compares an attack's poses with `hit-from` and `hit-to`.** A model does not know which attacks will use it.
- **The new art is not in the arena's fights.** It is on the review page, approved, and a level can use it as it is.
- **`content:check` does not hold assets to `triangles`, `sockets` and `facings`.** Only the contracts' checks do. artgen's models have budgets of their own.
- **The arena's banner** (E25) stays as it is. It is drawn while the game runs, which the makers leave to the game.
- `wargame` and `crpg` get the contracts with the release, in E31.
