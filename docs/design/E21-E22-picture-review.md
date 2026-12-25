# E21 and E22: review pictures, and photograph play

- **Purpose:** Design two phases. E21 builds a page where a person compares and approves a game's pictures. E22 builds a command that
  takes screenshots from saved moments of play. Both answer
  [issue 44](https://github.com/rstevenson1237/display_engine/issues/44).
- **For:** The sessions that build E21 and E22, and Robert, who decides whether to build them.
- **Version:** 1, 2026-12-25. Status: designed, not approved and not built.
- **Read first:** [the E20 design](E20-listening-page.md), whose answers and approvals E21 shares.

## 1. Summary

Today there are two review systems, and neither covers pictures that a game paints in its own code:

| What | Where a person reviews it | Where the approval is kept |
|---|---|---|
| Art made with artgen | artgen's Asset Review tool | The art project's `art/ledger.jsonl` |
| Generated sounds and tunes | The engine's `/listen/` page (E20) | The game's `audio-approvals.json` |
| Pictures painted in game code | Nowhere | Nowhere |

Seven decisions shape the design:

1. **The engine reviews what games paint, and artgen keeps reviewing what artgen makes.** The new page shows artgen's sprites too, but
   takes their status from the export. Nobody approves the same art twice. Section 2 gives the reasons.
2. **Sounds and pictures share one mechanic.** The states, the answer lines, the notes and the refusal of an out-of-date answer
   move out of the audio module into a new `review` module. Existing sound approvals stay valid.
3. **A game hands over pictures as pixels.** It names one module, which returns its pictures as plain arrays of colour values.
4. **Pictures are always painted in Node,** never in the page. An approval then does not depend on a reader's browser.
5. **One approval covers every style of a picture.** A game with four styles asks for one answer, not four.
6. **The approved version is kept as a small PNG file.** A sound can be made again from its record. A painted picture cannot,
   because the code that painted it has changed. This needs an exception to a project rule (section 3.4).
7. **Screenshots are compared, not approved.** They depend on the computer that draws them, so an approval would go out of date for
   no reason.

## 2. Why not use artgen's review for everything

artgen's review was considered first, because it exists and has more features. It does not fit pictures painted in game code:

- It reviews *recipes*: files that follow a locked art direction, with recorded versions, checks and scores. A game's own painter has
  none of these, and an approval is refused without a recorded version.
- A game would have to install artgen to review art that artgen did not make.
- It has no notion of sound, so a second mechanic would still be needed.

Its rules are worth keeping, and the shared module follows them: only a person approves, an approval names an exact version, and any
change to that version ends it.

## 3. E21: the picture page

### 3.1. What a game provides

`content.config.ts` names a module with `pictures: './src/pictures.ts'`:

```ts
import { definePictures } from 'display-engine/review';

export default definePictures((content) =>
  content.ids(LookKind).map((id) => ({
    id: `people/${id}`,
    views: Object.fromEntries(content.ids(StyleKind).map((style) => [style, paintPerson(content, id, style)])),
  })));
```

```ts
interface Picture {
  /** `<group>/<name>`, each of lower-case letters, digits and hyphens. */
  id: string;
  /** The same picture in each style, or one view called `default`. */
  views: Record<string, Pixels>;
}
/** Red, green, blue and alpha for each pixel, row by row from the top left. */
interface Pixels { width: number; height: number; data: Uint8ClampedArray }
```

- The function gets the loaded content, so it does not import the generated file.
- The module must load in Node, as `content.config.ts` does. A game that paints on a browser canvas cannot use it. That game can
  still compare screenshots (section 4).
- Two pictures with one id, a view with the wrong amount of data, or a painter that throws is an error that names the picture.

### 3.2. The page

`npm run dev` serves it at `/pictures/`. With `pictures` set, `listen: true` has a twin, `showPictures: true`, which also builds the
page into the published site.

- **The list** is in groups, with the pictures that need an answer first. Each shows its state: approved, changed or not approved.
- **A sheet** shows every picture of a group at once, in one style or all of them. This replaces the hand-made contact sheet.
- **The chosen picture** shows each view as it is now, with the approved one beside it. The controls are whole-number zoom, a
  light, dark or chequered background, a switch that flips between the two versions in place, and a view of only the pixels that
  differ, with their number.
- **The answer** is approve, withdraw or a note, as on the listening page. A sheet also has "Approve these N", because one change to a
  palette changes every picture.
- **artgen's sprites** are a group of their own, one row for each state and facing. The page says "approved in artgen", "draft"
  or "placeholder", from the lists in `pack.json`. They have no answer buttons.

Saving a file that the painter uses, or a KDL file, paints again and refreshes the page.

### 3.3. States and answers

Each view has a hash of its size and pixels. Colours under fully transparent pixels count as zero, since nobody can see them. The
picture's key is a hash of its view names and their hashes, so the page can say which styles changed.

```text
picture review: crpg
approve picture people/maud pic-1f0c… 2026-12-25
note picture props/well pic-90de… 2026-12-25 the rope is too thin
```

- `display-engine review <file>` saves the lines from a published page. The first line says whether they are about sounds or pictures.
  `display-engine audio review` keeps working.
- As in E20, an approval of a version that has since changed is refused, and a note about one is kept and marked.
- `content:check` warns about pictures that are not approved, have changed or have a note, and does not fail for them. It fails for
  an approvals file it cannot read and for a painter that throws.

### 3.4. What is stored

`picture-approvals.json` lies beside `audio-approvals.json` and holds, for each picture, the approved key, the date, the hash of each
view, and the note. Each approved view is `picture-approvals/<hash>.png`. Naming files by hash means that equal pictures share a
file and that two branches do not conflict over one. Saving a review deletes the files that no approval names.

**This needs an exception to a rule.** The rule says that no binary asset is committed without a recipe that regenerates it. These files
are a record of what a person approved: the game never loads them, and they are not built into its site. E21 adds the
exception to `CLAUDE.md`, the plan and the starter's `CLAUDE.md`.

### 3.5. Measured on the game that asked

`crpg` was measured on 2026-12-25 with everything its painter makes, in all four styles:

| Measure | Result |
|---|---|
| Views painted | 560 |
| Time to paint them all | 4.1 s |
| Time to write them as PNG files | 0.3 s |
| Size of the PNG files | 0.9 MB |
| Two runs compared | The same pixels |

So a full repaint adds about 0.9 MB to the repository's history each time all of it is approved. `content:check` gets about 4 seconds
slower in that game, and does not change in a game without `pictures`. `crpg` already commits 1.1 MB of contact sheets, which the
page replaces.

**A risk.** That painter uses `Math.sin` and similar functions, whose last digits differ between JavaScript engines. A new Node version could
therefore move a pixel and mark a picture as changed. The page shows how many pixels differ, so this is quick to recognise.

### 3.6. Files, tests and acceptance

| Part | Where |
|---|---|
| States, answers, lines and files' text, shared | `review/`: a new client module, entry point `display-engine/review` |
| What is particular to sounds | `audio/approvals.ts`, which uses `review/` |
| The page | `pictures/`: a new client module, entry point `display-engine/pictures` |
| Painting, hashing, PNG files, serving and building | `content/dev/pictures.ts`, `content/dev/vite.ts` |
| Warnings and the `review` command | `content/dev/commands.ts`, `cli.ts`, `bin.ts` |
| An example | A small painter in the sandbox, which already has artgen sprites |

- **In Node:** the tests of E20 pass unchanged on the shared module. One changed pixel, size or view name ends an approval, and the view is
  named; a colour under a transparent pixel does not. Lines round-trip. A stale approval is refused. Files that nothing names are
  deleted. The arena's `audio-approvals.json` still counts as approved.
- **In the browser:** the page shows both versions, counts a known number of changed pixels, saves an answer, and follows an edit to
  the painter. The published page hands over its lines. artgen's sprites have no answer buttons.
- **In a scaffolded game:** the page says that the game hands over no pictures, and how to.

## 4. E22: screenshots from moments of play

### 4.1. What a game provides

`content.config.ts` names a module with `shots: './src/shots.ts'`. Its `play` runs the game in Node and keeps the moments it wants:

```ts
import { defineShots } from 'display-engine/review';

export default defineShots({
  views: ['lanternfall', 'ashen-codex'],
  size: [960, 540], scale: 2,
  address: (view) => `?loop=manual&style=${view}`,
  async play(keep) {
    const sim = await headlessGame();
    sim.tick(600);
    keep('town', sim.snapshot());
  },
});
```

The game's page calls `acceptShots(engine, { begin })` from `display-engine/debug`. `begin` is optional and gets the page past
its title screen. For each moment the command restores the snapshot, pauses the game, and calls `engine.advance` for a few frames. A
paused game runs no ticks, but the camera and the menus still move and settle.

### 4.2. The command

| Command | What it does |
|---|---|
| `display-engine shots` | Writes `shots/<view>/<moment>.png` for every view and moment |
| `display-engine shots --only town,shop --view lanternfall` | Takes some of them |
| `display-engine shots --before` | Takes them into `shots/before/` instead, to compare later ones with |

- `shots/` is ignored by git. The way to compare is: run with `--before`, change the art, run again, then open `/pictures/`. On the
  development server its **Moments** part shows both sets with the controls of section 3.2.
- **The browser is Playwright's,** which the engine does not install. The command looks for `playwright`, `@playwright/test` or
  `playwright-core` in the game, and otherwise prints the lines that install it.
- A page error, a warning about a missing asset, or a moment named with `--only` that the play never reached makes the command exit with 1.

### 4.3. Files, tests and acceptance

| Part | Where |
|---|---|
| `defineShots` | `review/` |
| `acceptShots` | `debug/` |
| The command | `content/dev/shots.ts`, `bin.ts` |
| The Moments part | `pictures/` |
| Examples | The arena, and the starter game |

- **Accept:** the arena's bot keeps three moments, and the command pictures each. Two runs on one computer give the same files.
  In a scaffolded game the command works with Playwright present, and says what to install without it.

## 5. Order and size

E21 is size M and E22 is size S to M. Each is useful without the other, so each can have its own release. E21 comes first, because
E22's Moments part is added to its page.

After E22, `crpg` can drop `tools/contact.ts`, `tools/shoot.ts` and its contact sheets. That is work for that game's own repository.

## 6. Left out

- **3D models.** The page shows flat pictures. A model is reviewed in artgen, or seen in a screenshot.
- **Playing an animation.** Frames are shown side by side.
- **Marking a region of a picture.** A note is one line of text.
- **Sending notes to artgen.** Feedback on artgen's art is given in Asset Review.
- **Approving screenshots,** for the reason in section 1.
