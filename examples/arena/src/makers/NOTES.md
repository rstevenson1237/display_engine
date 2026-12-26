# Notes from making the arena's art

What the four asset contracts were like to work from, for whoever keeps them. Everything here was made from the contracts, their types and
their checks, plus the engine's source where a contract was silent.

**One thing to know about this trial:** the builder's tools showed it a short project note about the contracts, unasked. It said that made
models use vertex colours only, which the model contract says too. No taken-out example, design note or pull request was seen.

## What was made

| Asset | How | Rounds of looking | About how long |
|---|---|---|---|
| `raider` | Bodies drawn through rings of corners, 17 bones, poses given as places of hands and feet | 8 | 6 minutes |
| `hound` | A skeleton of round pieces, posed once and drawn from three sides, then cut to five shades and lined | 6 | 3 minutes |
| `champion`, `pit-master` | Smooth shapes in flat planes, 96 by 96 | 3 | 2 minutes |
| `strike`, `dodge`, `lock` | The same painter, 24 by 24 | 3 | 1 minute |

The times are rough, from an AI's working session of about 20 minutes that includes reading the contracts.

## Where a contract was wrong, unclear or silent

**All four**

- **`config.plugins` lacks the makers' kinds.** The contracts say that `makers` in `content.config.ts` "registers their kinds". Only the content
  commands and the Vite plugin do that. A test that compiles content with `config.plugins`, as `src/theme.test.ts` does, broke with the first
  record. It now adds `makersPlugin(config.makers)` from `display-engine/makers`. The contracts should name that function.
- **A kind's name may be taken.** `action` belongs to the `input` module. The message is good, but a list of taken names would save a round,
  above all for icons, where `action`, `item` and `effect` come to mind first.
- **R1 also overwrites what a maker gave.** A maker that returns a list or an object from module level, such as `anchor: ANCHOR`, fails
  R1, and then six or more other checks fail with odd messages ("-1.25 m high"). The rule "keeps nothing from one asset to the next" is
  right, but nobody reads it that way. Add to section 7: "Return a new list each time, also for a constant."
- **`t.list` takes its default as `{ value: [...] }`.** The contracts show only `t.num`, `t.int` and `t.oneOf`.

**Model**

- **When a blow lands is not said.** Section 4 says that a swing lasts as long as the `attack` clip, but not that `hit-from` and `hit-to` of the
  `melee-attack` record say when it hits. The poses must agree with them: the arena's are 0.3 to 0.6, 0.5 to 0.75 and 0.6 to 0.8. The raider's blade
  crosses in front at 0.56 (`strike-at`), which suits `club`. The brief could hold this number, and a check could then compare the two.
- **How fast it walks is not said.** Feet slide unless the game's speed fits the clip. The raider covers about 2.2 m/s (`stride` 0.62 m, twice in
  0.56 s). A walk's metres a second belongs in the record or the brief.
- **`height` with a weapon.** M2 measures everything, the weapon included. A raised spear at rest would make a man "2.4 m high". The raider's blade is held low, so
  the question did not arise. The contract should say whether the weapon counts.
- **What the socket is for when the weapon is part of the model.** The brief asked for both. Here `hand` is where the grip is.
- **Metal.** Nothing says that there is no picture of the surroundings to reflect, so that full metal looks nearly black. The blade has
  `metal` 0.35.
- **Skinning advice.** Cloth over a leg was half of the work. One line would help: make a limb thinner where cloth hides it.

**Sprite**

- **What `pixels` means is not the same everywhere.** The brief says how tall the sprite is in the game. The review page takes it as the
  height of the whole frame: "At its size in the game" draws the 60-pixel frame 110 pixels tall, so the dog is about 70 pixels tall instead
  of 110. Each of its pixels is then 1.83 screen pixels wide, which is uneven. The page should scale by the resting height, as S2 does.
- **How to choose `pixels-per-metre` is not said.** Portraits and icons have a rule about whole pixels (P2, I2). A sprite has none. 48 was
  chosen: about 40 pixels of dog at 110 on the screen.
- **From how high the camera looks is not said.** The drawing needs it, so that the far feet stand higher than the near ones. 0.2 radians was chosen.
- **S2 looks at the first facing only.** Seen from behind, the hound is 44 pixels tall, against 37 from the front.
- **The front of an animal** has a weak silhouette by nature. V3 could say that one facing must carry it.

**Portrait**

- **P5 disagrees with itself.** The rule says that less than half may change. The check fails above 40%.
- **The 20 ms in section 6** is easy to miss. The first version took 640 ms for each view and passed every check. It is now about 20 ms on this
  machine. A printed warning would do.
- **V "as a silhouette"** says little about a face. Hair, beard and collar carry it.

**Icon**

- **The line round an icon** is counted by I3 and I4, but it cannot be seen on a dark panel. An icon may be smaller to the eye than the check says.
- **Whether icons and portraits share a size of pixel** is not said. Both are drawn at two screen pixels here.

## Checks that let something bad through, or stopped something good

- **Let through:** the raider's thigh showed through its tunic in the attack and in the hurt (V5) while all 57 checks passed.
- **Let through:** a boot that stood still for "dodge".
- **Would have let through,** as far as the code of the checks shows, though they were not run on these early versions: shoulder plates that came apart, a hound
  whose head could not be told from its chest from the front (S4 counts any pixels that differ), and a laughing mouth for "hurt".
- **Caught something real:** R1 found the shared lists named above.
- **Stopped something good:** nothing.

## What is still open

- `tests/accept/review.spec.ts` counts the arena's assets (10 before, 17 now), so it needs new numbers. It was left alone and not run, because it
  is outside the arena.
- The review page cuts off a blade that is raised above 1.35 times the model's height.
- Nobody has approved anything.
