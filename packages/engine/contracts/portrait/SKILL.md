---
name: portrait-contract
description: What the code that paints a game's portraits for display-engine must do, so you can write it for a game. Use when a game needs faces for its dialogue, its party screen or its unit cards, painted in code from a record and the theme.
---

# Contract: painting a portrait

- **Version:** 1 (`PORTRAIT_CONTRACT`).
- **What you write:** functions that paint the faces of a game's people, or creatures, from their records and the game's theme.
- **What is fixed:** the shape of what a maker gives, the rules below and the tests. **What is yours:** everything else, such as the style, the
  fields of the record, and how you paint. If you see a better way than any you have met, take it.
- **You are done when** every check passes, the review page shows nothing that breaks a V rule, and a person has approved the result there.

## 1. What is already there

Import these. Do not write your own versions.

| From | You get |
|---|---|
| `display-engine/contracts/portrait` | The types `PortraitMakers`, `MadePicture` and `Pixels`, and `definePictureMaker` |
| `display-engine/contracts/portrait/checks` | `portraitChecks`, the tests |
| `display-engine/theme` | `themeColor()` for a record's colour fields, the `Look` type, and `shades(look, name)`: five shades of a colour, darkest first |
| `display-engine/core` | `defineKind` and `t` for the record, and `Random`, the seeded random numbers |

The reference pages for each are in the engine's `docs/reference/`.

## 2. What you hand over

**`portraits`**, a list of makers. Each has a kind of record, a version, and one function: `make(record, look)`.

```ts
const VillagerKind = defineKind('villager', { skin: themeColor('text'), hair: themeColor('muted'), style: t.oneOf('short', 'long') });

export const portraits: PortraitMakers = [
  definePictureMaker({ kind: VillagerKind, version: 1, make: (record, look) => ({ views: { calm, angry }, points: { eyes: [24, 23] } }) }),
];
```

- **The record** is written in KDL, one for each portrait. It holds what makes one portrait differ from another. Numbers for tuning belong there, not in code.
- **The look** holds the colours that the record names, the `line` colour and the shading of the game's theme. It is all that a maker may
  know of the theme.
- **The version** goes up when the same record and look give another result.

`make` gives a `MadePicture`: `views`, one for each expression by name, and `points`, with `eyes`. A view is `{ width, height, data }`: red, green, blue and alpha for
each pixel, row by row from the top left.

List the makers in `content.config.ts` as `makers: portraits`, or `makers: [...portraits, ...others]`. That registers their kinds, and adds them to the config's `plugins` for a test that compiles content. Each is one picture on the review page. The game calls the same maker where it draws its interface, and puts the pixels on a canvas or a texture.

Each portrait needs a brief in KDL:

```kdl
brief "miller" of="picture" asset="villager/miller" pixels=192 reads="A broad man with a beard, whose mood is clear without words" {
    states "calm" "angry" "hurt"
}
```

Run the checks in the game's own `npm test`. They try every record that the game has:

```ts
import { describe, it } from 'vitest';
import { portraitChecks } from 'display-engine/contracts/portrait/checks';
import { content } from './content.gen.ts';
import { portraits } from './portrait.ts'; // your PortraitMakers

describe('the portraits', () => {
  for (const c of portraitChecks) it(`${c.rule} ${c.name}`, () => c.run({ makers: portraits, content }), 60_000);
});
```

Run `npm run content:build` first when a record, a brief or the theme changed.

## 3. What it must do

Each rule has a check with the same number.

### Whole

- **N1** There is at least one portrait, and each is whole: every number is finite, the sizes agree, and what a name points to is there.
- **N2** Each portrait has a brief that says how tall it is on a screen 1,080 pixels high (`pixels`), which expressions it has (`states`), and what it must show
  at a glance (`reads`).

### The same every time

- **R1** The same record and look give the same portrait. A maker changes neither of them, and keeps nothing from one portrait to the next.
- **R2** Nothing depends on the clock, on `Math.random` or on the last digits of `Math.sin` and its like. Those functions may be used where a last digit
  cannot change a pixel.
- **R3** A maker gives plain data: numbers, texts, lists and plain objects. It has no texture and no canvas, so nothing needs freeing.

### Colours

- **C1** Every colour comes from the look: a colour of the record, a shade of it from `shades`, the `line`, or a blend of these. In a look where all of
  them are one colour, the whole portrait is that colour.
- **C2** Every colour field of the record changes something in at least one of the game's portraits.

### The picture

- **P1** All the portraits of a game have one size, in every view.
- **P2** The brief's `pixels` is a whole multiple of the portrait's height, so that its pixels are shown whole and even.

### The face

- **P3** It has a view for each expression in its brief, and any two can be told apart. The first one in the brief is the face that a person is known by.
- **P4** The point `eyes` says where the middle between the eyes is, the same in every view. Something that looks like eyes is drawn there: a clear step in brightness.
  In all the game's portraits the eyes are at about the same height, so that faces do not jump when speakers change.
- **P5** Every expression is the same picture of the same person: less than half of it changes.
- **P6** No two people look alike.

### For the person who looks

No check can judge these. Look at the review page yourself, at the size of the game and as a silhouette, before you ask a person to.

- **V1** What the brief's `reads` says is clear at the brief's `pixels`.
- **V2** Each expression is clear without its name, also to someone who sees it for a second.
- **V3** The person looks like somebody: an age, a trade, a temper. It is no caricature of a people or a group.
- **V4** The light comes from the same side in every portrait, and each shape has a lit side and a dark one.
- **V5** The line, the size of the pixels and the framing belong together across the game's portraits.

## 4. How it fits with the rest

- **The interface** has no element for pictures. The game puts the pixels on a canvas or a texture of its own, and frees that itself.
- **The review page** lists it as `<kind>/<record>`, with its views side by side.
- **The same person** may also have a model or a sprite. Give their records the same colours.

## 5. What it must never do

- Hold a colour, or a number that a designer may want to change, in code.
- Use a canvas, WebGL, a file or the network. The same function runs in Node and in the page.
- Look like a known character, a brand or a real person.
- Write an approval. Only a person approves.

## 6. Limits

- A game's portraits and icons look best when a pixel is the same size on the screen in both.
- Painting one view should take under 20 ms, because a page may paint a whole cast when it starts. No check measures this, so time it.

## 7. Facts that have cost time

These are facts about the engine and the web, not advice on how to paint.

- A default for a `themeColor` field must be a menu colour, such as `accent` or `text`, because every theme has those. A record may also write `#rrggbb`.
- `shades(look, record.cloth)` takes the name that the record gives, not the value.
- `t.oneOf` has its first value as the default. A list's default is written `t.list(item, { value: [...] })`.
- A maker that gives the same list twice, such as a constant of its module, fails R1, because whoever gets the asset may change it. Give a new list each time.
- Kinds are shared with the engine, which already has `action`, `effect`, `sound`, `model`, `sprite` and others. The content check says when a name is taken.
- The background is part of the picture. Leave it clear (alpha 0) when the game puts portraits on panels of its own.
- A skin colour is best written in the record as `#rrggbb`, since few themes have one.
