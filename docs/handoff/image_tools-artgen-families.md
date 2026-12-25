# artgen families: handoff for image_tools packages F1 to F3, and the pilot

- **Purpose:** Give everything needed to let one artgen recipe draw a whole cast from a table of named records, and to
  test the result on a real game.
- **For:** The sessions that build F1 to F3 in `image_tools`, and the session that runs the pilot in `crpg`.
- **Version:** 1, 2026-12-25. Written against `image_tools` at commit `0b94d68` (release `artgen-v0.17.0`) and `crpg` at
  commit `1c00dfe`.
- **Source:** The engine repo, `rstevenson1237/display_engine`. Its plan (`docs/PLAN.md`, section 7.3) says where this fits.
- **Status:** Design. The repo owner chose to start with this pilot on 2026-12-25. Nothing is built.

## Contents

- [Part S. Start here](#part-s-start-here)
- [Part A. F1: records and drawing](#part-a-f1-records-and-drawing)
- [Part B. F2: review and approval](#part-b-f2-review-and-approval)
- [Part C. F3: export](#part-c-f3-export)
- [Part D. The pilot: the people of crpg](#part-d-the-pilot-the-people-of-crpg)
- [Part E. The game-facing contract](#part-e-the-game-facing-contract)
- [Part F. Decisions, open points and the release checklist](#part-f-decisions-open-points-and-the-release-checklist)
- [Appendix. What was tested](#appendix-what-was-tested)

## Part S. Start here

### S.1. What you are building

Today artgen makes one asset at a time. Each has its own brief, recipe, review and approval. A game with 40 people needs
40 of each, so `crpg` wrote its own painter instead: one program that draws anyone from a few lines of KDL (the small
document language its content is written in).

A **family** gives artgen the same ability. It is one brief and one recipe, plus a table of named records. Each record
sets the recipe's parameters for one person. The whole family is reviewed on one sheet, and each record keeps its own
approval, so adding a person does not reopen the others.

| Package | Builds | Needs | Rough size |
|---|---|---|---|
| F1 | The brief's `family` block, the records file, shared drawing code, and drawing on several cores | Nothing | M |
| F2 | The family sheet, checks and approval for each record | F1 | M |
| F3 | Export by record name, a worked example, documentation and the skill | F1, F2 | S–M |
| Pilot | `crpg`'s people drawn by artgen, judged beside the present ones | F1 to F3, as an unreleased build | M |

S is about one session and M two or three. These are guesses.

### S.2. What artgen already has

Most of the parts exist. Build on these rather than beside them:

| Existing part | Where | Use here |
|---|---|---|
| Parameters: range, toggle, choice and swap | `artgen-scene/src/t2/params.ts` | A record is a set of overrides for `resolveParams` |
| `renderVersion(asset, version, { params })` | `artgen-cli/src/asset.ts` | Draws and checks one record |
| The variant sweep | `artgen-cli/src/sweep.ts` | The model for checking many results of one recipe |
| `contactSheet` | `artgen-core/src/qa/sheet.ts` | The base of the family sheet |
| Named variants in packs | `artgen-core/src/w2/pack.ts` | Records become variants with their own names |
| `pack.sprite(id, { variant: 'name' })` | `artgen-runtime/src/pack.ts` | Already accepts a name, so the runtime needs no change |
| `foldFinish`, which writes an imported file into the recipe | `artgen-cli/src/recipes.ts` | The model for shared drawing code |

### S.3. How to run the work

1. Copy this document into `image_tools` as `docs/FAMILIES.md`, and check its claims against the current commit.
2. Build F1, F2, then F3, each to its accept list. Keep the standing guards green: `npm run check`, `npm test`,
   `check:packages`, `test:packages`, the strict boundary lint, the bench hashes and the consumer fixtures.
3. **An asset without a `family` block must not change.** Its output, hashes and approvals stay as they are.
4. After each package, record what was built, where it differs and what was not done.
5. **Do not tag a release before the pilot is judged.** Run the pilot on a build from the branch (`npm run build:dist`).

### S.4. Words used here

| Word | Meaning |
|---|---|
| Record | One named member of a family, such as `ines`, with a value for some of the recipe's parameters |
| Records file | The JSON file that holds a family's records. The game writes it from its own content |
| Map | The list in the brief that says which record field sets which parameter |
| Shared code | A drawing file that several recipes import, such as one that draws hats |
| Fold | To write a shared file's code into the recipe, so that the exported recipe imports nothing |
| Output hash | A hash of every pixel of a record's finished frames, and its anchors |
| Direction | The project's approved art style: palette, light, scale and line |

## Part A. F1: records and drawing

### A.1. The brief

A family is an ordinary brief with a `family` block. Every kind that makes 2D sprites may have one.

```yaml
- id: people
  kind: character
  size: [48, 56]
  directions: 4
  states: [idle, walk, ready, attack, hurt]
  family:
    records: records/people.json     # under art/
    map:                             # parameter: record field
      cloth: color
      accentRamp: accent
      skinRamp: skin
    ignore: [eyes, manner, portrait] # fields this recipe does not draw
```

- A field with the same name as a parameter needs no line in `map`.
- `family` may not be combined with `variants`, `vary` or `swaps`. Each is another way to number results, and mixing them
  would make a name mean two things.
- 3D output (`mesh`, `rigged`, `kit`) with `family` is refused with a clear message. It is left for later.

### A.2. The records file

```json
{
  "format": 1,
  "source": "crpg games/*/*.kdl, by npm run art:records",
  "records": {
    "ninth-bell-ines": { "build": "slim", "skin": "skin-2", "color": "cloth-blue", "cape": "cloth-blue", "tall": 2 },
    "ninth-bell-pell": { "build": "slim", "skin": "skin-3", "color": "cloth-violet", "hat": "pointed", "tall": -3 }
  }
}
```

- **The game's content is the source.** The file is generated and committed, and nobody edits it by hand. artgen never
  reads KDL. A project with no engine may write the file itself.
- Record names follow the brief id rule: lower-case letters, digits, `-` and `_`, starting with a letter.
- Values are text, numbers and true or false. Order does not matter: artgen sorts records by name.

### A.3. From a record to parameters

For each record, artgen builds the overrides for `resolveParams` with variant 0. `resolveParams` accepts any override
today, so the checks below are new. Each failure names the record, the field, the value and what is allowed.

| Case | Result |
|---|---|
| A field is neither a parameter, mapped nor ignored | Error. A misspelling is never silent |
| A parameter is missing from the record | Its default |
| A range value is outside `min` to `max` | Error. It is not clamped |
| A choice or swap value is not in the options | Error |
| A swap names a colour ramp the direction lacks | Error |
| Two fields set one parameter | Error |

**Ramp names.** Ramp names in a direction are identifiers, such as `clothBlue`. Content usually writes `cloth-blue`. For
a swap parameter, artgen turns hyphenated names into that form before checking.

**No colour codes.** A record may name a ramp but not give a colour such as `#2e5c48`. This keeps artgen's rule that all
colour comes from the direction.

### A.4. Shared drawing code

One recipe that draws every hat, cape and weapon gets long. Recipes may therefore import shared files, for any asset and
not only for families. `megadungeon` already works this way, but `export --recipes` refuses its recipes.

- Shared files live in `art/lib/<name>.vN.js`. A recipe or a shared file may import them with
  `import { a, b as c } from '…'` or `import * as x from '…'`. Any other import is refused with its line, as now.
- A shared file may export declarations only, the rule `foldFinish` has for a replayed finish.
- **artgen folds before it loads.** Rendering, hashing, linting and export all use the one folded text. This also avoids a
  fault that a plain import would have: the loader's address holds a hash of the recipe file alone, so an edited shared
  file would be served from the old copy in a program that keeps running, such as the review page.
- The folded text is what is hashed. An edit to a shared file therefore marks every asset that imports it as changed. To
  change shared code without touching finished art, write the next version (`people.v2.js`).
- Extend `foldFinish` to do this. Do not add esbuild to what artgen installs. It is a large program for each platform, and
  the folding rule is about 20 lines.
- Two recipes that import nothing must fold to exactly their own text, so today's hashes hold.

### A.5. Drawing quickly

The target is a family of 37 people with 24 to 40 frames each, drawn from nothing in under 30 seconds on 4 cores.

- **Choose the raster mode in the recipe.** A 48 by 56 frame is over the 32-pixel limit for direct drawing, so artgen
  draws it 8 times larger and shrinks it. In the test, direct drawing took 0.35 s a person instead of 1.13 s and looked
  almost the same. Scenes already accept `mode: 'direct'`. The family template sets it, and nothing global changes.
- **Draw records in worker threads,** one less than the number of cores and at most 8. The result must be the same bytes
  for any number of workers.
- **Keep finished records in a cache** under `art/.cache/`, which git ignores. The key is the record key (B.2) and the
  artgen version. `--fresh` skips the cache.

### A.6. Commands

| Command | Does |
|---|---|
| `artgen family <id>` | Lists the records with their status |
| `artgen family <id> --check` | Checks the records file against the recipe and draws nothing |
| `artgen family <id> --sheet` | Draws the family sheet (B.3) |
| `--only a,b` | Limits any of these to some records |
| `--direction <file>` | Draws the sheet in another direction, to look at only. It records nothing in the ledger |

The MCP server gets the same operation from the registry, as every command does.

### A.7. Accept for F1

1. A test family of 12 records draws. Each record gives the same pixels as the recipe drawn with those parameters.
2. Every row of the table in A.3 has a test for its message.
3. One worker and four workers give the same bytes, and so do two runs.
4. A recipe that imports a shared file, and one with the same code written in, draw the same pixels. A loop of imports and
   a forbidden import are each refused with file and line.
5. Editing a shared file changes the drawing in a running review page with no restart.
6. The hash and output of every bench asset are unchanged.
7. Speed: 40 records of the family template draw in under 30 s with `--fresh` on 4 cores.

## Part B. F2: review and approval

### B.1. Making the recipe

The recipe goes through the usual steps: brief, base, scores, finish. Those steps look at **three to six records, not
one**, so that the recipe is not tuned to a single person. The brief may name them (`family.sample: [ines, oda, smith]`).
Without that line, artgen picks the records that together use the most different values.

A blind score is given to the sample sheet once, not to each record. This is the main saving. `megadungeon` measured about
45,000 tokens of fixed cost for each reviewing agent, before any work.

### B.2. When an approval holds

Each record has a **record key**: a hash of the folded recipe, the brief, the record's final parameters, and the
direction's id and version. Hashing the final parameters means that a change to an ignored field changes nothing.

The rule for each record, in order:

1. Its key matches its approval: **approved**. Nothing is drawn.
2. Its key differs, but its output hash is the one approved: **approved**. artgen adds a `carry` line to the ledger with
   the new key.
3. Its output hash differs: **changed**. It needs approval again.
4. It has no approval: **new**.
5. It fails a check: **failing**, whatever else is true.

Step 2 is what makes a family cheap to grow. Adding a new hat to the recipe changes the recipe, but not the pixels of
anyone who does not wear it, so nobody else is reopened.

`carry` is safe to write without a person because the person approved those exact pixels. It is the only approval-like
line that an agent may write. The brief is hashed without `family.records` and `family.sample`, because
neither affects a drawing.

### B.3. The family sheet

One picture, `art/sheets/family-<id>.png`:

- Order: failing, changed, new, then approved. Each has its name and status under it.
- A changed record shows the approved picture beside the new one.
- Each record shows its front, side and back standing, and its attack frame, on the direction's background at the game's
  scale. Small features vanish at that size, and the sheet has to show it.
- A second strip shows all records as black shapes, to find people who look alike.
- At most 24 records a page, so that each stays large enough to judge. The largest edge stays 1568 pixels.

The review page shows the same thing with a tick box for each record, and the frames playing.

### B.4. Checks

- Each record passes the same checks as a single asset (`renderVersion`'s report), including the frame-edge flag.
- **Look-alikes:** two records whose drawings are identical are reported with their names. It is a warning, because a
  game may want twins.
- **Unused parameter values** are listed, so that a hat nobody wears is noticed.

### B.5. Approving

- `artgen approve people` approves every record on the latest sheet that is new or changed and passes.
  `--only ines,pell` approves some. As now, only the user approves.
- It writes one ledger line of type `approve` for the family, with a `records` map from each name to its key and output
  hash. One line for 40 people keeps the ledger readable.
- Approval is refused if the sheet is older than the recipe, the records or the direction.
- `artgen feedback people --record ines "the cape hides the sword"` opens the next recipe version with the record named.
- After two feedback rounds on the same fault, the tool says to change the approach instead of polishing. That was the
  clearest lesson in `megadungeon`'s review.

### B.6. Accept for F2

1. In a family of 12 approved records, adding a 13th gives 12 approved and 1 new, and draws only the 13th.
2. Adding a hat to the recipe that nobody wears leaves all 12 approved, with 12 records carried in one ledger line.
3. Changing how one hat is drawn marks only its wearers as changed.
4. Changing the direction's palette marks the records whose pixels change, and only those.
5. A record that fails a check cannot be approved, and does not stop the others.
6. The sheet of 40 records is two pages, and every name can be read.

## Part C. F3: export

### C.1. Packs

- The family exports as one asset, `people`. Its `variants` list holds the record names in sorted order, in place of
  `base`, `v1` and so on. `buildPack` gains an optional list of names for its renders.
- **A game asks for a record by name, never by number.** Numbers move when a record is added.
- The pack entry gains `family: true`. Asking a family for a sprite with no name gives the first record today. The typed
  `assets.ts` therefore makes the name required for families.
- Only approved records are exported. `--include-drafts` adds the rest and lists them in the asset's new `draftRecords`, so a new
  person can be seen in the game before review.
- With `--placeholders`, a record that cannot be exported gets the placeholder under its name.
- The animation contract covers the family once. Removing or renaming a record is a breaking change, as removing a state
  is now, and needs `--break-contract people`.
- 40 people of 48 by 56 pixels with 30 stored frames need about 3.2 million pixels. That fits one 2048 by 2048 atlas.

### C.2. Recipe bundle

`export --recipes` writes the folded recipe, and the entry gains `family: { records: { <name>: <final parameters> } }`
with only approved records. `generateSprites` accepts `{ record: 'ines' }` and refuses any name not in the list. This lets
a game draw a family while it loads. The pilot does not need it, but the format has to have a place for it from the start.

`GENERATION` does not rise, because no existing request gives a different result.

### C.3. Template, example and documents

- A family starter for a top-down person, with shared code in `art/lib/`: bodies, hair, hats, capes, outfits and held
  things. It is a starting point, and need not match `crpg`.
- An example in `examples/` with 12 records and an approval, used by the consumer fixtures.
- `docs/FAMILIES.md`, a section in the README, and a section in the art skill that says when to use a family: three or
  more assets that differ by parts, build or colour and are drawn the same way.

### C.4. Accept for F3

1. A consumer fixture loads the example pack with the current runtime and shows a record by name.
2. Exporting twice gives the same bytes. Adding a record changes no other record's pixels.
3. A bundle with shared code loads in a browser with no import, and draws the same pixels as the pack.
4. Removing a record without `--break-contract` is refused with its name.
5. `megadungeon`'s recipes pass `export --recipes` without an import error, tested on a copy.

## Part D. The pilot: the people of crpg

### D.1. What is in it

`crpg` has 46 looks in four games. 37 are people or built like people (`person`, `drowned` and `skeleton`), and those are
the pilot. The other nine are creatures and keep their painter.

- **Drawn:** the map sheet: 48 by 56 pixels, 6 frames (stand, two steps, ready, attack, hurt), facing down, up and side.
- **Not drawn:** portraits. They need a new kind of asset, which is a later step of the plan. They stay as they are.
- **Style:** the direction is made from the default style, `crown-crystal`. The other three styles are drawn with
  `--direction` as a test that one recipe serves several palettes. Approving several styles at once is also a later step.

### D.2. Steps

1. Install the unreleased artgen build in `crpg` on a branch, and make the direction from the style's named colours and
   the 5-shade ramps its `Palette` computes.
2. Add `npm run art:records`: read every game's looks, keep the three human bodies, and write `art/records/people.json`.
   Names are `<game>-<look>`, because `smith` and `slime` each appear in two games.
3. Write the family recipe. Use the fields that show on the map: body, build, skin, hair and its style, beard, glasses,
   outfit, its colours, legs, hat, cape, weapon, shield, tall, shoulders, girth and stoop. Ignore those that only the
   portrait uses.
4. Review and approve with F2.
5. Add a small tool that lays the exported frames out as `crpg`'s sheets, and point each look's `sheet` field at its file.
   `Art.sheet` already uses such a file in place of the painter, so the game's drawing code does not change. Those files
   have one style, so the game is judged in `crown-crystal` only.
6. Make a comparison picture: each person as painted now and as drawn by artgen, side by side at the game's scale. Label
   the two sides A and B, and mix which is which.

### D.3. How it is judged

All three must hold:

| Test | Measured by |
|---|---|
| The family is at least as good as the present people | The repo owner, from the comparison picture and by walking through a game |
| A new person still takes only a few lines of KDL and no drawing | Add three people with parts that exist. Count the lines, and any recipe edits, which must be none |
| The whole family redraws in under 30 s in one style | `artgen family people --sheet --fresh` on 4 cores |

Also write down the tokens and sessions used, because the cost decides whether other games should move.

**If it passes,** release F1 to F3, move `crpg`'s people over, and go on to the next steps of the plan. **If it fails,**
`crpg` keeps its painter and the branch is dropped. The picture review page (engine phase E21) is then the fallback, and
F1 to F3 are released only if the repo owner finds them useful without the pilot.

**The main risk is the first test.** The probe's people were clearly plainer than `crpg`'s: no hats, capes, robes, beards or
faces. `crpg`'s human painter is several hundred lines of careful pixel work. If the recipe is not close after two rounds
of feedback, stop and report rather than polish.

## Part E. The game-facing contract

| Interface | May change only |
|---|---|
| The records file: format 1, names, plain values | With a new `format` number that the old reader refuses |
| The brief's `family` block | Adding an optional field is allowed |
| Record names as variant names in `pack.json` and `assets.ts` | Never |
| Same recipe, record and direction: same pixels | Never without raising `GENERATION` |
| `generateSprites` with `record` | With a minor version |

What the engine will add if the pilot passes. This gets its own phase and design note, and is not part of this work:

1. A command that writes a records file from one kind of KDL record, so that games do not each write `art:records`.
2. `art-sprite` accepts a record name. Its `variant` field is a whole number today.
3. `art sync` lists each family's records, so that a misspelt name fails the content check.

The pilot needs none of these, because `crpg` draws its people with its own code.

## Part F. Decisions, open points and the release checklist

### F.1. Decisions

| Decision | Chosen | By |
|---|---|---|
| Start with a pilot on `crpg`'s people | Yes. The picture review page waits for its result | The repo owner, 2026-12-25 |
| Where records live | In the game's own content. artgen reads a generated JSON file | This design |
| What an approval is tied to | The pixels a person saw, with the key as a quick test | This design |
| A new record made only of approved parts | Still needs a look. One command approves all of them | This design |
| Shared code | Allowed, versioned, and folded into the recipe | This design |
| Release | After the pilot is judged | This design |

### F.2. Open points

| Point | Where it is decided |
|---|---|
| Whether a record made only of parts already approved could skip review | The repo owner, after living with the pilot. The safe answer is the default |
| One approval for several palettes | The next step of the plan, themes |
| Portraits from the same records | With the portrait kind, later |
| Families of 3D models | When a 3D game needs one |
| Whether creatures form a second family | After the pilot |

### F.3. Release checklist

1. Every accept list passes, and each package's "Built" section is written.
2. The pilot is judged, and its result is written in Part D.
3. The changelog says that assets without a `family` block did not change, and that recipes may import shared code.
4. The engine repo is told, so that it can audit the release and plan its phase.

## Appendix. What was tested

These were throwaway tests on 2026-12-25, on a 4-core cloud machine. None of the code was kept.

| Question | Test | Result |
|---|---|---|
| Can one recipe draw many people? | The top-down walking starter with four ramp parameters, 13 people of The Ninth Bell, 4 directions made from `crpg`'s styles | 52 sheets, with no change to artgen's code |
| Is it fast enough? | One style, 13 people, 40 frames each of which 25 are drawn | 1.13 s a person as shipped, 0.35 s with direct drawing |
| Do more cores help? | Four copies of that run at once | 52 sheets in 6.2 s, against 4.5 s for 13 alone. Each slowed by about a quarter |
| Does direct drawing look worse? | The two modes side by side | Very close. Some outlines and hair shading differ by a pixel |
| Can shared code be folded? | A 20-line version of A.4 on every recipe in `megadungeon` with an import that resolves | 360 of 360 loaded with the same exports. Pixels were not compared. 17 more are moved copies whose imports lead nowhere |

So 37 people should take about 13 s on one core at the starter's level of detail. A richer recipe may cost two or three
times that, which is why A.5 asks for workers as well.

For comparison, `crpg`'s painter takes 16 ms a person. artgen will stay far slower, so its people are drawn when the game is
built and not while it runs.
