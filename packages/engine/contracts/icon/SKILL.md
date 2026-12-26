---
name: icon-contract
description: What the code that paints a game's icons for display-engine must do, so you can write it for a game. Use when a game needs small pictures for its items, spells, orders or resources, painted in code from a record and the theme.
---

# Contract: painting an icon

- **Version:** 1 (`ICON_CONTRACT`).
- **What you write:** functions that paint the small pictures of a game's interface, such as items and orders, from their records and the game's theme.
- **What is fixed:** the shape of what a maker gives, the rules below and the tests. **What is yours:** everything else, such as the style, the
  fields of the record, and how you paint. If you see a better way than any you have met, take it.
- **You are done when** every check passes, the review page shows nothing that breaks a V rule, and a person has approved the result there.

## 1. What is already there

Import these. Do not write your own versions.

| From | You get |
|---|---|
| `display-engine/contracts/icon` | The types `IconMakers`, `MadePicture` and `Pixels`, and `definePictureMaker` |
| `display-engine/contracts/icon/checks` | `iconChecks`, the tests |
| `display-engine/theme` | `themeColor()` for a record's colour fields, the `Look` type, and `shades(look, name)`: five shades of a colour, darkest first |
| `display-engine/core` | `defineKind` and `t` for the record, and `Random`, the seeded random numbers |

The reference pages for each are in the engine's `docs/reference/`.

## 2. What you hand over

**`icons`**, a list of makers. Each has a kind of record, a version, and one function: `make(record, look)`.

```ts
const ItemKind = defineKind('item', { shape: t.oneOf('flask', 'coin', 'sword'), main: themeColor('accent') });

export const icons: IconMakers = [
  definePictureMaker({ kind: ItemKind, version: 1, make: (record, look) => ({ views: { default: { width, height, data } } }) }),
];
```

- **The record** is written in KDL, one for each icon. It holds what makes one icon differ from another. Numbers for tuning belong there, not in code.
- **The look** holds the colours that the record names, the `line` colour and the shading of the game's theme. It is all that a maker may
  know of the theme.
- **The version** goes up when the same record and look give another result.

`make` gives a `MadePicture`: `views`, with one view called `default`, or one for each style. A view is `{ width, height, data }`: red, green, blue and alpha for each
pixel, row by row from the top left.

List the makers in `content.config.ts` as `makers: icons`, or `makers: [...icons, ...others]`. That registers their kinds, and adds them to the config's `plugins` for a test that compiles content. Each is one picture on the review page. The game calls the same maker where it draws its interface, and puts the pixels on a canvas or a texture.

Each icon needs a brief in KDL:

```kdl
brief "potion" of="picture" asset="item/potion" pixels=48 reads="A flask with something in it"
```

Run the checks in the game's own `npm test`. They try every record that the game has:

```ts
import { describe, it } from 'vitest';
import { iconChecks } from 'display-engine/contracts/icon/checks';
import { content } from './content.gen.ts';
import { icons } from './icon.ts'; // your IconMakers

describe('the icons', () => {
  for (const c of iconChecks) it(`${c.rule} ${c.name}`, () => c.run({ makers: icons, content }), 60_000);
});
```

Run `npm run content:build` first when a record, a brief or the theme changed.

## 3. What it must do

Each rule has a check with the same number.

### Whole

- **N1** There is at least one icon, and each is whole: every number is finite, the sizes agree, and what a name points to is there.
- **N2** Each icon has a brief that says how tall it is on a screen 1,080 pixels high (`pixels`), and what it must show at a glance (`reads`).

### The same every time

- **R1** The same record and look give the same icon. A maker changes neither of them, and keeps nothing from one icon to the next.
- **R2** Nothing depends on the clock, on `Math.random` or on the last digits of `Math.sin` and its like. Those functions may be used where a last digit
  cannot change a pixel.
- **R3** A maker gives plain data: numbers, texts, lists and plain objects. It has no texture and no canvas, so nothing needs freeing.

### Colours

- **C1** Every colour comes from the look: a colour of the record, a shade of it from `shades`, the `line`, or a blend of these. In a look where all of
  them are one colour, the whole icon is that colour.
- **C2** Every colour field of the record changes something in at least one of the game's icons.

### The picture

- **I1** Every icon is square, and all the icons of a game have one size.
- **I2** The brief's `pixels` is a whole multiple of the icon's height, so that its pixels are shown whole and even.
- **I3** It fills its square: its longer side takes at least 70% of it, and it sits in the middle. An outline counts, though a player may not see it on a dark panel.
- **I4** Its outermost pixels are clear, so that it never looks cut off.

### Telling it apart

- **I5** Any two icons differ in shape or brightness, not only in colour. About one man in twelve cannot tell some colours apart.
- **I6** At least 30% of it stands out from the theme's `panel` colour, with a contrast of 3 to 1.

### For the person who looks

No check can judge these. Look at the review page yourself, at the size of the game and as a silhouette, before you ask a person to.

- **V1** A player who has never seen it names what it is, or what the brief's `reads` says, at the brief's `pixels`.
- **V2** Its silhouette alone says most of that.
- **V3** The icons of a game look like one set: one light, one line, one amount of detail.
- **V4** Icons of one sort share something, such as all spells or all orders, and the odd one out is odd on purpose.

## 4. How it fits with the rest

- **The interface** has no element for pictures. The game puts the pixels on a canvas or a texture of its own, and frees that itself.
- **The review page** lists it as `<kind>/<record>`, and shows all icons of a kind on one sheet.
- **A state such as "not enough gold"** is the interface's to show, by dimming the icon or marking it. Paint no icon for it.

## 5. What it must never do

- Hold a colour, or a number that a designer may want to change, in code.
- Use a canvas, WebGL, a file or the network. The same function runs in Node and in the page.
- Look like a known character, a brand or a real person.
- Write an approval. Only a person approves.

## 6. Limits

- A game's portraits and icons look best when a pixel is the same size on the screen in both.
- Painting one icon should take under 5 ms, because a page may paint hundreds when it starts. No check measures this, so time it.

## 7. Facts that have cost time

These are facts about the engine and the web, not advice on how to paint.

- A default for a `themeColor` field must be a menu colour, such as `accent` or `text`, because every theme has those. A record may also write `#rrggbb`.
- `shades(look, record.cloth)` takes the name that the record gives, not the value.
- `t.oneOf` has its first value as the default. A list's default is written `t.list(item, { value: [...] })`.
- A maker that gives the same list twice, such as a constant of its module, fails R1, because whoever gets the asset may change it. Give a new list each time.
- Kinds are shared with the engine, which already has `action`, `effect`, `sound`, `model`, `sprite` and others. The content check says when a name is taken.
- I5 compares the first view of each icon, pixel by pixel. Two that show the same thing at different places still look alike to a player, and only a person sees that.
- The theme's `line` colour is often close to its panel, so an outline alone does not make an icon stand out.
