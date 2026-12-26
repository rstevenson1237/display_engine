# E25: one theme record for a game's look and sound

- **Purpose:** Keep a game's colours, shading, light, menus and sound in one KDL record, and hand it to code that draws an asset as plain data.
- **For:** The session that builds E25, and E26 (the review page) and E27 (the asset contracts), which use what it adds.
- **Version:** 1, 2026-12-25. Status: built 2026-12-25 (sections 6 to 8).
- **Read first:** [the plan](../PLAN.md) phase E25, [the E8 design](E8-ui-and-flow.md) section 2.5 for the menu theme, and
  [the E19 design](E19-generated-sound.md) section 2 for the sound style.

## 1. Summary

The CRPG has four `style` records. Each holds named colours, two colours that shadows and highlights lean to, the light and the menu colours, and
everything it paints follows them. This phase gives every game that, in the record it already has: `theme`. Seven decisions shape it:

1. **`theme` grows; there is no second record.** The menu fields stay where they are. Named colours, shading, a line colour, light and sound
   are added, and each may be left out. A theme written before this phase means what it meant.
2. **The game names its theme:** `game theme="lanternfall"`. Without it, the record `default` holds, as before.
3. **An asset's record names colours, not values.** A field made with `themeColor()` takes the name of a theme colour, a menu colour or
   `#rrggbb`. A name that some theme lacks is an error in `content:check`, at its line, so any theme can be put in place of another.
4. **An asset is drawn from its record and its *look*:** only the colours its record names, the shading and the line. It never sees
   the rest of the theme.
5. **An asset's key is made from the same two things.** So a change to a theme changes the key of the assets it reaches, and of no other.
   An approval against that key stays true for exactly as long as the picture does.
6. **What is written closer wins.** A level's `environment` wins over the theme's light, part by part. A `sound-style` wins over the
   theme's sound.
7. **The kind belongs to the content module,** because menus, light and sound all read it and none of them may need another.

## 2. Content

```kdl
theme "default" background="#0c0a0e" panel="#1d1820" text="#efe8e0" muted="#bdb2a6" accent="#e0a040" accent-text="#1a1208" \
    focus="#8fd0ff" font="Georgia, serif" size=16 radius=4 line="#14100e" {
    color "cloth" "#8c2f28"
    color "metal" "#b08a48"
    shade shadow="#1c1430" highlight="#ffe8b8" shadow-pull=0.35 highlight-pull=0.25 contrast=1 saturation=1
    light background="#0c0a0e" {
        ambient "#8a8098" intensity=1.1
        sun "#ffe2c0" intensity=0.9
    }
    sound key="D" scale="minor"
}
game title="Arena" theme="default"
```

| Part | Fields | Read by |
|---|---|---|
| Menu colours, font, size, radius | As in E8 | The menus and the HUD. Assets too, by the names `background`, `panel`, `text`, `muted`, `accent`, `accent-text` and `focus` |
| `color` | A name and a value. A name appears once, and is not a menu colour's | Assets |
| `line` | The colour of outlines | Assets |
| `shade` | `shadow`, `highlight`, `shadow-pull`, `highlight-pull`, `contrast`, `saturation` | Assets, through `shades` |
| `light` | Every field of a level's `environment` | Every level, for the parts that its own `environment` leaves out |
| `sound` | Every field of `sound-style` | Sounds and tunes that name no style, in a game with no `sound-style "default"` |

**Light in a level.** `environment theme=#false` takes nothing from the theme, for a cave in a sunny game. A theme with no `light` changes no level.

**Sound.** The order is: the style that the record names, `sound-style "default"`, the theme's `sound`, the library's defaults.

**Contrast.** `content:check` warns about each menu pair below its ratio, in every theme of the game. It is a warning, so a game that built before
still builds. A game's own test can still demand none with `themeProblems`.

## 3. Code: `display-engine/theme`

It is simulation-safe and draws nothing, so an asset can be made in a worker, in Node or in the page.

```ts
const BannerKind = defineKind('banner', { cloth: themeColor('accent'), trim: themeColor('text'), width: t.num(1.2) });

const look = lookFor(BannerKind.schema, record, themeOf(content)); // { colors, line, shade }: plain JSON
shades(look, record.cloth);                                         // five 0xRRGGBB values, darkest first
assetKey(BannerKind, record, look, 1);                              // changes when the record, the look or the maker's version does
```

- `lookFor` finds the colours by walking the record's `themeColor` fields, through lists and structs. Nobody lists them by hand.
- `shades` is the CRPG's five-step ramp, to the bit, so its painter could move to this record without a picture changing.
- A colour that no theme has draws as magenta. It can only happen when the check was skipped.
- A maker takes the record and the look, never the theme. So it cannot use something that its key leaves out.

## 4. Checks

In Node: the old themes compile to the same menu colours, and the arena's sound keys and approvals do not change when its sound style moves into
the theme; the mistakes in section 2 are errors at their line; the look holds only named colours; one change to the arena's theme changes
the menu, the banner and the tune; a second theme that nothing uses changes no key; light and sound follow the order in section 2.

In the browser: with the development server, saving the arena's theme changes its open menu and its banners without a reload,
and the review page says that the tune's style changed. The arena's picture shows the banners.

## 5. Left out

- **What the CRPG does to the whole picture** (haze over the screen, vignette, dither, levels, motes), **its panel frame and its title font.** One game has
  them. By [contracts.md](../contracts.md) section 4 they stay in that game until a second wants them.
- **Changing the theme during play.** Nobody has asked, and generated sounds would have to be made again.
- **Line width.** A pixel sprite and a model do not mean the same by it. E27 decides for each kind of asset.

## 6. What was built

| Part | Where |
|---|---|
| The record, `themeColor`, the shared light and sound fields | `packages/engine/src/theme/kind.ts` |
| `themeOf`, `lookFor`, `shades`, `assetKey`, `lightFor` | `theme/look.ts` |
| The kind for every game, `game theme=`, and the check of colour names | `content/kinds.ts`, `content/compile.ts` |
| Menus, light and sound from the theme | `ui/plugin.ts`, `render/lights.ts`, `audio/generated.ts` (`styleIn`) |
| The review page's sounds and level lights follow the theme | `content/dev/review.ts` |
| Contrast warnings | `content/dev/commands.ts` |
| The example: theme, painted banners and their drawing | `examples/arena`: `content/theme.kdl`, `src/sim/banner.ts`, `src/banner-view.ts` |
| Node tests | `theme/theme.test.ts`, `audio/theme.test.ts`, `examples/arena/src/theme.test.ts` |
| Browser check (`npm run accept:theme`) | `tests/accept/theme.spec.ts` |

The arena's light and its sound style moved into its theme. Every sound approval still holds, and the only change in its picture is the banners.

`shades` was compared with the CRPG's `Palette.ramp` in the shading of three of its four styles, for 4,096 colours each. All 12,288 ramps were the same.
One of them is kept as a test.

## 7. Where it differs from the design

- Saving the theme repaints the banners in the running page. The design expected a reload.
- The game starter's theme file always said that `content:check` reports poor contrast. It did not until now.

## 8. What was not done

- Section 5.
- Only the arena uses more of its theme than the menu colours. The other examples keep their records as they were.
- `shape`, `light`, particles and palettes still take colours as values, not by name.
- The CRPG still has its own `style` record. Moving it is its own change, after the release.
- A sound made again after the theme is saved in development is made when it is next played, as with a `sound-style` before.
