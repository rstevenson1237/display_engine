# Feedback between game repos, the engine and artgen

PLAN.md section 9.1. Problems travel to the project that can fix them, as files a session can write and a person can
file. Nobody edits a dependency in place.

## From a game repo to the engine

A game made with `create-display-game` has the command `npm run feedback -- "<short title>"`. It writes
`feedback/<date>-<slug>.md` in the game repo with the engine version, the game and Node's version, under headings that
match the engine's issue form, and prints a link like:

```text
https://github.com/rstevenson1237/display_engine/issues/new?template=game-feedback.yml&title=…&version=<version>&game=…
```

The game's session fills in the report (what happened, what was expected, how to see it, where the cause is, the
work-around) and gives the person the link. The best "how to see it" is a replay bundle: open the game with `?debug=1`,
download from the replay panel, and commit the bundle beside the report. In the engine repo,
`npm run session -- replay <file>` plays it in Node to the same state hash.

Send a report when the cause is in the engine: a bug, a feature the game had to work round, or a document that was
wrong.

For a report on a contract, add `--contract <name>` and, if one rule is meant, `--rule <rule>`. It gets headings and an issue form of its own
(`contract-feedback.yml`), with the contract's name in the title and its version filled in. [contracts.md](contracts.md) section 3 says what to
report.

A report stays in the game's `feedback/` folder until an engine release fixes it; then the game drops the
work-around and the file.

## In the engine repo

An issue from either form is labelled `game-feedback`. The phase or fix that answers it names the issue in its pull
request and its CHANGELOG.md entry, so a game updating its engine can see which reports are fixed.

## From the engine to artgen

The engine raises what it finds in artgen's art, maps or libraries as an issue on
[image_tools](https://github.com/rstevenson1237/image_tools/issues): the artgen version, the asset, kit or map, what the
engine saw (with numbers or a picture), and what the engine does about it meanwhile. Open findings are listed in
[findings/artgen-upstream.md](findings/artgen-upstream.md); a finding leaves the list when an artgen release fixes it
and the engine's work-around is gone. artgen's own route for edits to its installed skills is `artgen upstream`, which
writes a patch for the artgen repo.
