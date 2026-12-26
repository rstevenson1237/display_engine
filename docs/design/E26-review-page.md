# E26: one review page for models, pictures and sound

- **Purpose:** Build phase E26: the listening page grown into one page where a person looks at or listens to every asset of a game, compares
  it with the version last approved, and approves it.
- **For:** The session that builds E26, the sessions that write the asset contracts (E27), and Robert, who gives the approvals.
- **Version:** 1, 2026-12-25. Status: built 2026-12-25 (sections 9 to 11).
- **Read first:** [the E20 design](E20-listening-page.md), whose answers and rules this phase extends to art. It replaces the E21 design in
  pull request 50 and answers the first half of [issue 44](https://github.com/rstevenson1237/display_engine/issues/44).

## 1. Summary

Eight decisions shape the page:

1. **One page and one mechanic for five types of asset:** `model`, `sprite`, `picture`, `sound` and `tune`. The states, the answer lines, the
   notes and the refusal of an out-of-date answer are the same for all.
2. **The engine keeps every approval, including those of art that artgen made.** Robert made the engine the single source of truth on
   2026-12-25. An approval in artgen is about a recipe in the art project. An approval here is about what the game holds.
3. **An approval names a version by what a player gets.** For art that is the pixels or the model file, never the time or the tool's version number.
4. **A game hands over the pictures that it paints in code as pixels,** painted in Node, so that no reader's browser can change them.
5. **The approved version of art is kept as a file beside the approvals.** Section 4 says what this costs.
6. **Sound approvals stay where they are.** `audio-approvals.json` keeps its format and its keys. Art gets `art-approvals.json` beside it.
7. **A `brief` record says what an asset must do.** The page shows the asset against it. The contracts of E27 will read the same record.
8. **`content:check` warns and never fails** for an asset that nobody approved. It fails for an approvals file that it cannot read and for a painter
   that throws.

## 2. What is reviewed, and what makes it another version

| Type | Which | Its key covers |
|---|---|---|
| `model` with a file | `model` records whose file exists | The bytes of the `.glb` |
| `model` from a recipe | `model` records with no file whose recipe is in the bundle | artgen's own request key (recipe, art direction, generator) and the approved variants |
| `sprite` | `sprite` records whose pack has them | Each state and facing: its size, its pixels, its timing; the normal map; the colour variants |
| `picture` | What the game's painter returns | Each view: its size and its pixels |
| `sound`, `tune` | As in E20 | As in E20 |

- Colours under fully transparent pixels count as zero, since nobody can see them. Moving a sprite inside its atlas changes nothing.
- When a version is out of date, the page and the check name what changed, such as `idle s` or `the art direction`.
- A `model` or `sprite` record with nothing behind it yet is listed as "nothing to review yet" and cannot be approved.

## 3. The brief

```kdl
brief "warden" of="model" height=1.7 pixels=180 level="ring" reads="A heavy guard with a long blade: the blade's side is clear from ten metres" {
    states "idle" "walk" "attack" "hurt"
}
```

| Field | Meaning |
|---|---|
| `of` | The type of asset |
| `asset` | The asset's id, when it differs from the record's own |
| `reads` | What a player must see or hear at a glance |
| `height` | Its height in metres |
| `pixels` | How tall the game usually draws it, on a screen 1,080 pixels high |
| `states` | The states that it must have |
| `level` | The level whose light the page starts with |

It is a kind of its own because `art:sync` writes the `model` and `sprite` records again at each export. It may be written before the asset exists. A brief
is not part of an asset's key: changing what is wanted does not change what was approved. An asset that lacks a state, or whose height is more than
10% off, gets a warning from the page and from `content:check`.

## 4. What is stored

`art-approvals.json` holds, for each asset, the approved key, the date, what it takes to show that version again, and the note. The files themselves are
in `approved-art/`, named by a hash of what they hold:

| Type | Kept |
|---|---|
| `model` with a file | The `.glb`. Git stores equal files once, so a copy of a committed model adds nothing to the repository's history |
| `model` from a recipe | The recipe's modules (text), and in the JSON its bundle entry and art direction. The page makes the model again |
| `sprite`, `picture` | One PNG for each view |

Saving a review writes the files that an approval names and deletes those that none names any more.

**This is an exception to a project rule.** The rule says that no binary asset is committed without a recipe. These files are a record of what a person
approved: the game never loads them. The E21 design measured `crpg`, the game that asked: 560 views are 0.9 MB, so a full repaint adds that
much to its history. Robert chose on 2026-12-25 to keep the copies in each game's repository.

## 5. Handing over painted pictures

`content.config.ts` names a module with `pictures: './src/pictures.ts'`:

```ts
import { definePictures } from 'display-engine/content/node';

export default definePictures((content) => content.ids(LookKind).map((id) => ({
  id: `people/${id}`,
  views: { day: paintPerson(content, id, 'day'), night: paintPerson(content, id, 'night') },
})));
```

A view is `{ width, height, data }`: red, green, blue and alpha for each pixel, row by row from the top left. An id is a group and a name. Two pictures
with one id, a view with the wrong amount of data, and a painter that throws are errors that name the picture. One approval covers every view.

## 6. The page

`npm run dev` serves it at `/review/`, and `/listen/` leads there. `review: true` in `content.config.ts` also builds it into the site. `listen: true` still
works and means the same.

- **The list:** every asset by type, with its state. A group of pictures, and the sprites, also have a **sheet** that shows all of them at once,
  with one button that approves those that are left.
- **A model:** as it is now beside the approved one, both turned and played together. Large, at the size the game draws it, and as a silhouette. The light is
  that of a chosen level, or a plain one. A game with a pixel display profile gets its small picture drawn in those pixels.
- **A sprite or picture:** each view large beside the approved one, at its own size, as a silhouette, and with the pixels that differ marked and counted.
  The background is light, dark, chequered or a level's.
- **A sound or tune:** as in E20.
- **The brief** and how the asset stands against it.
- **The answer:** approve, withdraw, and a note.

```text
asset review: arena
approve model warden model-1f0c… 2026-12-25
note picture people/maud picture-90de… 2026-12-25 the rope is too thin
```

`display-engine review <file>` saves the lines from a published page. `display-engine audio review` and lines that start with
`listening review:` still work.

## 7. Files and tests

| Part | Where |
|---|---|
| Answers, states, the files' text, warnings | `review/approvals.ts` |
| What is particular to art, and to sound | `review/art.ts`, `audio/approvals.ts` |
| The page | `review/`, entry point `display-engine/review`, which replaces `display-engine/listen` |
| Reading art, painting, PNG files | `content/dev/art.ts`, `content/dev/png.ts` |
| Serving, building, saving | `content/dev/review.ts`, `content/dev/vite.ts` |
| The `brief` kind | `scene/kinds.ts` |
| An example painter | The sandbox, which also has artgen's sprites and models |

- **In Node:** the E20 tests hold. One changed pixel, size, view name or model byte ends an approval and is named; a colour under a transparent pixel and a
  moved atlas do not. PNG files round-trip. A stale approval is refused. Files that no approval names are deleted. The arena's sounds are still
  approved.
- **In the browser:** a model is drawn, turns, and shows its approved version after a change. A picture's changed pixels are counted. The development page
  writes the files and follows an edit of the painter. The built page hands over its lines. A scaffolded game's page says what to do.

## 8. Left out

- **Screenshots from saved moments of play,** the second half of issue 44 (E22 in pull request 50). It is a command of its own and shares nothing with this
  page but the wish to compare.
- **Lamps on sprites.** A sprite that lamps light in the game is shown as it is painted.
- **Marking a region of a picture.** A note is one line of text.

## 9. What was built

| Part | Where |
|---|---|
| Answers, states, both files' text, the check's warnings | `packages/engine/src/review/approvals.ts` |
| Keys, what changed and what is kept, for art | `review/art.ts` |
| Briefs and what an asset lacks | `review/brief.ts`, `BriefKind` in `scene/kinds.ts` |
| The page and its parts | `review/page.ts`, `model-part.ts` with `stage.ts`, `picture-part.ts` with `pixels.ts`, `sound-part.ts` |
| Reading a game's art, and PNG files | `content/dev/art.ts`, `content/dev/png.ts` |
| Serving, building, saving, the approved copies | `content/dev/review.ts` |
| `review`, `pictures` and `definePictures` | `content/dev/node.ts` |
| `npm run review`, `display-engine review` | `content/dev/commands.ts`, `cli.ts`, `bin.ts` |
| Examples | The sandbox's painter `src/pictures.ts` and its briefs, and the arena's brief |
| Node tests | `review/approvals.test.ts` (E20's), `review/art.test.ts`, `content/dev/png.test.ts` |
| Browser checks (`npm run accept:review`), and one on a scaffolded game | `tests/accept/review.spec.ts`, `scaffold.spec.ts` |

## 10. Where it differs from the design

- **One lamp.** A level that has only lamps showed its models in the dark. The page now adds the level's first lamp, two metres from the model.
- **Variants before their approval.** artgen refuses to make variants of a recipe that changed until they are approved in artgen. The page makes them all the same,
  because a reviewer has to see them first. The game still refuses them.
- **Two approvals for variants.** So a recipe's variants still need artgen's approval as well as the one here. Only artgen can lift that.
- **`reads` is a property,** written `reads="…"`, as every single value in KDL is here.

## 11. What was not done

- Nobody has approved the examples' art yet, so `content:check` warns about it. That is for Robert, on the page.
- The nearest level of detail is the one shown. The game draws the farther ones at a distance.
- A picture's size in the game is its brief's `pixels`. The page does not work it out from the game's camera.
- Screenshots from saved moments of play, the second half of issue 44, still need a phase.
