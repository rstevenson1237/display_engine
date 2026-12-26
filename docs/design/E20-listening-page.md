# E20: the listening page

- **Purpose:** Build phase E20: a page that plays every generated sound and tune of a game, shows what can be measured about
  it, and records which versions a person has approved.
- **For:** The session that builds E20, and Robert, whose ear is the only test of whether a sound is good.
- **Version:** 1, 2026-12-23. Status: built 2026-12-23 (sections 6 to 8). Since
  E26 the page covers every type of asset and is at `/review/`: see [the E26 design](E26-review-page.md).
- **Read first:** [the plan](../PLAN.md) phase E20, and [the E19 design](E19-generated-sound.md), whose records and keys this
  phase reads.

## 1. Summary

A session can check that a sound is not silent, clipped or too loud. It cannot hear it. So the page has one job: let a
person listen quickly, say yes or no, and have that answer reach the repository. Six decisions shape it:

1. **The content plugin serves the page.** `npm run dev` in any game has it at `/listen/`, with no file to add. A game that
   sets `listen: true` in `content.config.ts` also gets it in its built site.
2. **It covers `sound` and `tune` records.** Cues made of `synth` layers are not listed: they are older, and warning about
   every starter cue in every game would bury the warnings that matter.
3. **Approvals live in `audio-approvals.json`,** beside `content.config.ts`. They are not content: putting them in KDL
   would change the content hash, and so break replays, each time somebody approved a sound.
4. **An approval holds the key and the recipe.** The key says whether it still holds. The recipe (the sound's fields
   and its style's) lets the page make the approved version again, so nobody stores audio.
5. **Every answer takes the same path.** An answer is one line of text, such as `approve sound whoosh <key> 2026-12-23`. The
   development server applies it at once. A published page cannot write to the repository, so it collects the lines to
   copy, and `npm run audio:review` applies them. An approval of a version that has since changed is refused.
6. **`content:check` warns and never fails** for a sound nobody approved. It fails only for an approvals file it cannot read,
   which would otherwise look like every approval being withdrawn.

## 2. When an approval is out of date

The approval's key is the bank's key for variant 0, at the game's sample rate. The library's key covers the fields, the
number of variants, the style, the seed (from the id) and the generator's `GENERATION`. A change to any of them gives
another key. The page and the check say which of them changed.

**One exception.** A style's `key`, `scale` and `echo` shape tunes only, but the library's key for a sound includes them.
Without care, moving a game's music from D to E would mark every sound effect as changed. A sound's approval therefore uses
a style without those three fields. A test proves that they leave a sound's samples alone.

**When the generator changes,** the approved samples cannot be made again. The page says so instead of playing something else.

## 3. The file and the lines

```json
{
  "format": 1,
  "sound": {
    "whoosh": {
      "approved": { "key": "sound-…", "date": "2026-12-23", "rate": 44100, "spec": { }, "style": { } },
      "note": { "text": "a little harsh", "key": "sound-…", "date": "2026-12-23" }
    }
  },
  "tune": { }
}
```

```text
listening review: arena
approve sound whoosh sound-1f0c… 2026-12-23
withdraw sound punch sound-77ab… 2026-12-23
note tune last-stand tune-90de… 2026-12-23 the drums are too loud
```

A `note` with no text removes the note. `npm run audio:review -- <file>` reads the lines from a file, or from standard
input with `-`. The first line names the game by its content title.

## 4. The page

- **The list:** every sound and tune with its state: approved, changed, or not approved.
- **The chosen sound:** a button for each variant and one that plays them in turn; for a tune, a tick box for each layer and
  a button for each intensity. Under them the waveform and the frequency picture, with a line that follows the sound.
- **The checks** of `checkSound` and `checkTune`, made in a worker.
- **The approved version,** when it differs, under the new one with controls and pictures of its own. Both share one time
  scale, so a sound that became longer looks longer.
- **The answer:** approve, withdraw, and a note.

Saving KDL while the page is open refreshes it, so a sound can be tuned and heard at once.

A sound plays at its own level. The cues that play it are listed with their volumes, which are not applied.

## 5. Files and tests

| Part | Where |
|---|---|
| Items, states, the file, the lines | `audio/approvals.ts` |
| The page | `listen/`: a new client module, entry point `display-engine/listen` |
| Serving, building, reading and writing | `content/dev/listen.ts`, `content/dev/vite.ts` |
| The warning and `audio review` | `content/dev/commands.ts` |

In Node: each cause makes an approval out of date and is named; `key`, `scale` and `echo` do not for a sound; lines round-trip,
and a stale or misspelled one is refused; the check's exit code is 0 with unapproved sounds and 1 with a broken file;
a pure tone's frequency picture peaks at its pitch. In the browser: the built arena page plays, compares and hands over its
lines; the development page writes the file and follows a KDL edit.

## 6. What was built

| Part | Where |
|---|---|
| Items, states, answers, the file and the check's warnings | `packages/engine/src/audio/approvals.ts` |
| `checkRequest`, and the worker's `sound-check` job | `audio/render.ts`, `procgen/pool.ts`, `procgen/serve.ts` |
| The page, its player, its pictures | `packages/engine/src/listen/` |
| The page served and built, the file read and written | `content/dev/listen.ts`, added by `contentPlugin` |
| `listen: true` in `content.config.ts` | `content/dev/node.ts`; the arena sets it |
| `npm run audio:review`, `display-engine audio review` | `content/dev/commands.ts`, `cli.ts`, `bin.ts` |
| A link to it on the examples' landing page | `tools/pages/build.ts` |
| Node tests | `audio/approvals.test.ts`, `listen/picture.test.ts` |
| Browser checks (`npm run accept:listening`), and one on a scaffolded game | `tests/accept/listening.spec.ts`, `scaffold.spec.ts` |

## 7. Where it differs from the design

Nothing in kind. Two details were settled while building:

- An approval of a changed sound is refused, but a note about one is kept and marked "about an earlier version". It still says
  what the listener heard.
- An answer that restores what the repository already has leaves no line to copy.

## 8. What was not done

Robert approved the arena's eight sounds and its tune on 2026-12-23, after the phase was merged. Still not done:

- Cues made of `synth` layers and echoes are not on the page.
- A sound plays without its cue's volume, distance or echo. How loud it is among the others is judged in the game.
- There are no keyboard shortcuts beyond moving between buttons.
- The comparison is by ear and eye. The page does not measure how far apart two versions are.
