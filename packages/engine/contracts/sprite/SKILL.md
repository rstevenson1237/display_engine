---
name: sprite-contract
description: What the code that makes a game's animated sprites for display-engine must do and how the sprites fit with the rest of the engine, so you can write it for a game. Use when a game needs pixel art of a character, a creature or a prop that stands in the world, made in code from a record and the theme.
---

# Contract: making a sprite

- **Version:** 1 (`SPRITE_CONTRACT`).
- **What you write:** functions that each make one sort of sprite, such as a villager or a slime, from its record and the game's theme.
- **What is fixed:** the shape of what a maker gives, the rules below and the tests. **What is yours:** everything else, such as the style, the
  fields of the record, and how you paint. If you see a better way than any you have met, take it.
- **You are done when** every check passes, the review page shows nothing that breaks a V rule, and a person has approved the result there.

## 1. What is already there

Import these. Do not write your own versions.

| From | You get |
|---|---|
| `display-engine/contracts/sprite` | The types `SpriteMakers`, `MadeSprite` and `SpriteState`, and `defineSpriteMaker` |
| `display-engine/contracts/sprite/checks` | `spriteChecks`, the tests |
| `display-engine/theme` | `themeColor()` for a record's colour fields, the `Look` type, and `shades(look, name)`: five shades of a colour, darkest first |
| `display-engine/core` | `defineKind` and `t` for the record, and `Random`, the seeded random numbers |

The reference pages for each are in the engine's `docs/reference/`.

## 2. What you hand over

**`sprites`**, a list of makers. Each has a kind of record, a version, and one function: `make(record, look)`.

```ts
const SlimeKind = defineKind('slime', { body: themeColor('accent'), eyes: themeColor('text'), width: t.int(22) });

export const sprites: SpriteMakers = [
  defineSpriteMaker({ kind: SlimeKind, version: 1, pack: 'people', make: (record, look) => ({ width, height, anchor, facings, states }) }),
];
```

`pack` names the `pack` record that the sprites go in. A pack of artgen's cannot also hold made sprites.

- **The record** is written in KDL, one for each sprite. It holds what makes one sprite differ from another. Numbers for tuning belong there, not in code.
- **The look** holds the colours that the record names, the `line` colour and the shading of the game's theme. It is all that a maker may
  know of the theme.
- **The version** goes up when the same record and look give another result.

`make` gives a `MadeSprite`: the `width` and `height` of every frame, the `anchor`, the `facings`, and the `states`. Each state has the milliseconds of each frame
(`durations`), whether it loops, and its `frames`: for each facing, for each duration, the red, green, blue and alpha of every pixel, row by row from the top left.

List the makers in `content.config.ts` as `makers: sprites`, or `makers: [...sprites, ...others]`. That registers their kinds, and adds them to the config's `plugins` for a test that compiles content. `npm run art:sync` turns each into a pack and a `sprite` record, so a prefab draws it with `art-sprite "<id>"` and `animator` plays its states.

Each sprite needs a brief in KDL:

```kdl
pack "people" pixels-per-metre=24
brief "slime" of="sprite" height=0.75 facings=4 pixels=110 reads="A soft blob that slides: which way it looks is clear from its eyes" {
    states "idle" "walk" "hurt"
}
```

Run the checks in the game's own `npm test`. They try every record that the game has:

```ts
import { describe, it } from 'vitest';
import { spriteChecks } from 'display-engine/contracts/sprite/checks';
import { content } from './content.gen.ts';
import { sprites } from './sprite.ts'; // your SpriteMakers

describe('the sprites', () => {
  for (const c of spriteChecks) it(`${c.rule} ${c.name}`, () => c.run({ makers: sprites, content }), 60_000);
});
```

Run `npm run content:build` first when a record, a brief or the theme changed.

## 3. What it must do

Each rule has a check with the same number.

### Whole

- **N1** There is at least one sprite, and each is whole: every number is finite, the sizes agree, and what a name points to is there.
- **N2** Each sprite has a brief that says how high it is (`height`, in metres), from how many sides it is drawn (`facings`), which `states` it has, and what it
  must show at a glance (`reads`).

### The same every time

- **R1** The same record and look give the same sprite. A maker changes neither of them, and keeps nothing from one sprite to the next.
- **R2** Nothing depends on the clock, on `Math.random` or on the last digits of `Math.sin` and its like. Those functions may be used where a last digit
  cannot change a pixel.
- **R3** A maker gives plain data: numbers, texts, lists and plain objects. It has no texture, so nothing needs freeing.

### Colours

- **C1** Every colour comes from the look: a colour of the record, a shade of it from `shades`, the `line`, or a blend of these. In a look where all of
  them are one colour, the whole sprite is that colour.
- **C2** Every colour field of the record changes something in at least one of the game's sprites.

### The frames

- **S1** No frame is empty. Nothing touches the left, right or top edge of a frame, where it would look cut off.
- **S2** Its first resting frame is as high as its brief says, within a tenth, at the `pixels-per-metre` of its pack. The resting state is `idle`, or the first one.
- **S3** At rest it stands on its anchor: its lowest pixel is in the row above `anchor` y, give or take one, and `anchor` x is between its sides.
- **S4** It is seen from as many sides as its brief says, and any two of them can be told apart at rest. A side that is missing is shown as the mirror of the
  other, and counts: `s`, `e` and `n` make four.

### The states

- **A1** It has each state in its brief. `idle`, `walk` and `run` loop. `attack` and `hurt` play once and hold their end.
- **A2** The frames of a state differ, from every side. Only `idle` may be one frame.
- **A3** It stays at its place in every frame, and nothing goes below the ground. The game moves the entity.

### For the person who looks

No check can judge these. Look at the review page yourself, at the size of the game and as a silhouette, before you ask a person to.

- **V1** `s` shows its front, `n` its back, and `e` its right-hand side on the screen.
- **V2** What the brief's `reads` says is clear at the brief's `pixels`.
- **V3** Its silhouette alone says what it is, in one facing at least. An animal seen from the front seldom does.
- **V4** Each state is clear when it plays. An attack shows that it is coming before it lands.
- **V5** Its feet do not slide or jitter from one frame to the next.
- **V6** It belongs with the game's other sprites: the same size of pixel, the same line, the same light from the same side.

## 4. How it fits with the rest

- **Drawing.** The engine packs the frames, loads them, shares them between entities and frees them. A sprite stands upright and turns to the camera, and the entity's
  heading picks the facing.
- **The simulation** sees none of this. A sprite's clip lengths are not in its record, so a swing takes its length from the attack's `duration`.
- **Pixels.** In a game with a pixel display, one pixel of the sprite is one pixel of the screen only when the pack's `pixels-per-metre` and
  the camera agree.
- **How many pixels a metre.** That is the game's choice, in its `pack` record, and all its sprites share it. The brief's `pixels` divided by its height in pixels says how
  large each pixel is on the screen, and a whole number looks even.
- **The camera** may look from the side or from above. A contract cannot know which: look at the game's camera, and draw far feet higher than near ones when it looks down.
- **Light.** A made sprite has no normal map. `lit=#true` lights it as if it were flat.

## 5. What it must never do

- Hold a colour, or a number that a designer may want to change, in code.
- Use a canvas, WebGL, a file or the network. The same function runs in Node and in the page.
- Look like a known character, a brand or a real person.
- Write an approval. Only a person approves.

## 6. Limits

- All the frames of a pack are in the page's memory at once. A 32-pixel sprite with 8 facings and 20 frames takes 0.6 MB there.
- There are no colour variants in version 1. Write a record for each, or use `recolor`.

## 7. Facts that have cost time

These are facts about the engine and the web, not advice on how to paint.

- A default for a `themeColor` field must be a menu colour, such as `accent` or `text`, because every theme has those. A record may also write `#rrggbb`.
- `shades(look, record.cloth)` takes the name that the record gives, not the value.
- `t.oneOf` has its first value as the default. A list's default is written `t.list(item, { value: [...] })`.
- A maker that gives the same list twice, such as a constant of its module, fails R1, because whoever gets the asset may change it. Give a new list each time.
- Kinds are shared with the engine, which already has `action`, `effect`, `sound`, `model`, `sprite` and others. The content check says when a name is taken.
- The anchor counts from the top left corner of the frame, and may lie between two pixels: x 16 is the middle of a frame 32 wide.
- Alpha between 0 and 255 is drawn as it is, but a sprite behind it may be missing there. Alpha 0 or 255 has no such trouble.
- When a state starts, its first frame shows at once. There is no blend.
