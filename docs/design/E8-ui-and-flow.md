# E8: the 2D layer and the game-state flow

- **Purpose:** Build phase E8: the `ui` module (layers, a screen stack, widgets, keyboard and gamepad focus, a theme,
  text in more than one language, reactive values for a HUD, a settings store) and the flow from boot to loading,
  menu, play and pause. Give the sandbox a main menu, a pause menu, settings and a HUD.
- **For:** The session that builds E8, and the kits whose HUDs and menus build on it (E11, E13, E14) and the audio
  module, whose volume settings live in the store made here (E9).
- **Version:** 1, 2026-12-09. Status: built 2026-12-09 (sections 8 to 10).
- **Read first:** [the plan](../PLAN.md) sections 5.2, 5.4, 6.1, 9.1 and phase E8, and
  [the E4 design](E4-input-and-cameras.md) section 2. The plan marks E8 as a Sonnet phase, so this is the short note
  that 11.1 asks for. It changes no earlier note.

## 1. Summary

The 2D layer is HTML over the canvas. Menus in HTML already work with assistive tools, and text lays out and wraps for
free in any language; the plan's section 9.1 counts on that. The layer reads game state and the frame's input, and its
buttons call client code; it never changes the world. Everything it shows is a content record: screens, the HUD,
settings, the theme, the flow and every string.

Five decisions shape the rest:

1. **Menus are driven by named input, not by key listeners of their own.** The flow record names the actions that move
   focus, accept, adjust and go back (`ui-up`, `ui-accept`, `back` and so on), in a context that `blocks` the game's.
   The input module already reads keys and pads once a frame, honours contexts and saves rebinding; a second path for
   keys would see the same key press twice (the Escape that closes the pause menu would open it again on the next
   frame). Tab and Shift+Tab still move focus the browser's way, because no action binds them.
2. **Pausing is the host's.** `engine.paused` makes the host run no ticks: real time is dropped, not owed, and
   `advance(n)` runs none either. Frames still draw and client parts still run, so menus work over a still world.
3. **The 2D layer runs after drawing.** A client part gains `frameEnd(dt)`, called after the frame is drawn. The HUD
   reads values there. A client part never writes the world in either hook.
4. **Settings are a store of named values, with well-known effects.** A `setting` record has a type (toggle, range or
   choice), a default and optionally an `effect` the ui module applies: quality, language, interface scale, reduced
   motion, hold or toggle for actions, or a volume bus (read by E9). Other settings are for the game to read. Only
   values that differ from their default are saved, as E4 saves bindings.
5. **The flow is a small state machine in the ui module**, not a sim state: boot, loading, menu, play, pause. Which
   screens each state shows, which action pauses, and the level that Play loads are in the `flow` record.

## 2. The module

`display-engine/ui`, layer client, no simulation rules (already in `tools/boundaries/config.ts`). Pure parts touch no
browser object and are tested in Node: `kinds.ts`, `theme.ts` (colours and the contrast check), `settings.ts` (the
store), `flow.ts` (the state machine), `text.ts` (key names, filling values). `dom.ts`, `widgets.ts` and `plugin.ts`
build the page and are covered by the browser checks.

Content configs list `uiContent` (`display-engine/ui`); the page lists `uiPlugin({ input })` after `inputPlugin()`.

### 2.1. Content kinds

```kdl
theme "default" background="#0b0d14" panel="#161a26" text="#e8ecf4" muted="#aab3c5" accent="#f0b84a" \
    accent-text="#14110a" focus="#7fd1ff" font="system-ui, sans-serif" size=16 radius=6

setting "quality" type="choice" effect="quality" choice="medium" {
    option "low" text="quality-low"
    option "medium" text="quality-medium"
    option "high" text="quality-high"
}
setting "interface-scale" type="range" effect="interface-scale" value=1 min=0.75 max=1.5 step=0.25
setting "reduced-motion" type="toggle" effect="reduced-motion"
setting "fire-toggle" type="toggle" effect="hold-toggle" {
    actions "fire"
}
setting "volume-music" type="range" effect="volume" bus="music" value=0.8 min=0 max=1 step=0.1

screen "pause" layer="menu" title="pause-title" {
    item "button" text="pause-resume" do="resume"
    item "button" text="pause-settings" do="open" target="settings"
    item "button" text="pause-quit" do="menu"
}
screen "controls" layer="menu" title="controls-title" {
    item "binding" text="action-jump" target="jump"
    item "binding" text="axis-move" target="move"
    item "button" text="controls-reset" do="reset-bindings"
}
screen "loading" layer="menu" title="loading-title" {
    item "bar" value="progress"
}

hud "play" {
    item "label" text="hud-level" anchor="top-left"
    item "bar" value="health" anchor="bottom-left"
}

flow "default" menu="main" pause="pause" loading="loading" hud="play" context="menu" pause-action="pause" \
    back="back" up="ui-up" down="ui-down" left="ui-left" right="ui-right" accept="ui-accept"
```

| Kind | Fields |
|---|---|
| `theme` | `background`, `panel`, `text`, `muted`, `accent`, `accent-text`, `focus` colours; `font` text; `size` num (16, CSS pixels at interface scale 1); `radius` num (6). The flow uses `default`. |
| `setting` | `type` one of `toggle`, `range`, `choice`; `value` num (toggle 0 or 1, range); `min`, `max`, `step` num; `choice` text, and `option "<id>" text=` children for a choice; `effect` one of `none`, `quality`, `language`, `interface-scale`, `reduced-motion`, `hold-toggle`, `volume`; `actions` list of action ids (hold-toggle); `bus` text (volume) |
| `screen` | `layer` one of `menu`, `dialog`; `title` text id; `item` children |
| `hud` | `item` children, each with an `anchor`: `top-left`, `top`, `top-right`, `bottom-left`, `bottom`, `bottom-right` |
| `flow` | `menu`, `pause`, `loading` screen ids; `hud` hud id; `context` input context pushed while a menu shows; `pause-action` action that opens the pause menu in play; `back`, `up`, `down`, `left`, `right`, `accept` actions in that context; `play` level id that Play loads (default: the game's start level) |

A screen or HUD `item`: `type` one of `button`, `setting`, `binding`, `heading`, `label`, `bar`; `text` text id;
`target` (screen for `open`, setting for `setting`, action or axis for `binding`, level for `play`); `do` one of
`open`, `back`, `resume`, `play`, `menu`, `reset-bindings`, `reset-settings`, `event`; `value` (the reactive value a
`bar` shows, 0 to 1, or that a `label` fills); `anchor` (HUD only).

A choice with the `language` effect lists language ids as its options; one with the `quality` effect lists `quality`
record ids. Text `{name}` placeholders are filled from the reactive values.

### 2.2. What the page uses

```ts
const input = inputPlugin();
const ui = uiPlugin({ input });               // after input: it reads actions in its own frameStart
createEngine({ plugins: [scenePlugin, …, input, ui, controls], … });
await ui.boot();                               // loading screen, the start level, then the main menu
ui.state                                       // 'boot' | 'loading' | 'menu' | 'play' | 'pause'
ui.values.set('health', 0.6)                   // reactive values the HUD and {placeholders} read
ui.settings.get('volume-music')                // a number, or a choice's id for a choice
ui.settings.set('reduced-motion', 1)
ui.settings.onChange((id, value) => { … })
ui.on('event-name', () => { … })               // a button with do="event" target="event-name"
ui.text('hud-level', { level: 'room' })       // the text in the current language
ui.open('controls'); ui.back(); ui.resume(); ui.pause(); ui.play(level?)
ui.root                                        // the overlay element: layers world, hud, menu, dialog, debug
```

### 2.3. Focus and keys

While a screen shows, the flow's `context` is on the input stack, so the game's actions read as released. Each frame,
after the input plugin reads devices, the ui part reads `up`/`down` (move focus among the screen's focusable items,
wrapping), `left`/`right` (step the focused setting), `accept` (press the focused item) and `back` (close the top
screen; from the pause menu, resume). In play it reads `pause-action`. Focus is the browser's `document.activeElement`
with a visible ring in the theme's `focus` colour, so Tab and a mouse also work.

A `binding` row shows one button per key slot (four for an axis2: up, down, left, right). Pressing one waits for the
next control (`input.capture()`); a key bound to `back` cancels. The new key is saved by the input module, so it
survives a reload. The frame after a capture ignores the menu actions, so the captured key does nothing else.

### 2.4. Clicks

The overlay covers the canvas only where it draws: the HUD layer has `pointer-events: none` except on items, and a
menu layer covers the whole canvas while a screen shows. The canvas, not the window, hears mouse buttons (E4), so a
click on the 2D layer never reaches the game.

### 2.5. The theme and the contrast check

The theme becomes CSS variables on the overlay. `themeProblems(theme)` lists every pair below the WCAG 2.2 ratio:
text, muted on background and on panel at 4.5; accent-text on accent at 4.5; focus against panel at 3. A Node test
runs it on every game's themes, and the browser check measures the computed colours.

## 3. Changes to earlier modules

- `render`: `engine.paused` (get and set); `ClientPart.frameEnd(dt)`, run after the frame is drawn.
- `input`: `input.setToggle(action, on)`: a toggled action latches on one press and lets go on the next. `capture()`
  stays as it is.
- `content/dev/cli.ts`: the engine-wide content reference includes the ui kinds.

## 4. The flow

| State | Shows | Engine | Input context |
|---|---|---|---|
| boot | nothing | paused | game's |
| loading | the loading screen, its bar at the load's progress | paused | flow's |
| menu | the main menu over the loaded level | paused | flow's |
| play | the HUD | running | game's |
| pause | the pause menu over the level | paused | flow's |

`boot()` goes to loading, loads the start level, then goes to menu. `play(level?)` loads that level if it is not the
one loaded (through loading), then goes to play. Hiding the tab while in play pauses. Screens opened from a menu
(settings, controls) stack on top; `back` returns to the screen under them.

## 5. The sandbox

`?ui=1` turns the flow on; the sandbox turns it on itself when not in manual mode, so the published page starts at its
main menu. Older checks pass no `ui` and see the sandbox as before, with its pictures unchanged.

- Content: `ui/theme.kdl`, `ui/screens.kdl`, `ui/hud.kdl`, `ui/settings.kdl`, `text/en.kdl` and `text/fr.kdl`, and new
  actions in `input.kdl`: `pause` (Escape, Start) in `play`, and `ui-up`, `ui-down`, `ui-left`, `ui-right`,
  `ui-accept` in `menu`.
- Main menu: Play, Levels (one button per sandbox level), Settings, Controls. Pause: Resume, Settings, Controls, Main
  menu. Settings: display (quality, interface scale), sound (three volume buses), accessibility (reduced motion, fire
  as a toggle, language). Controls: the play actions and axes, and Reset.
- HUD: the level's name, the tick and a pause hint, in the current language.

## 6. Checks

In Node (`packages/engine/src/ui/*.test.ts`): the settings store (defaults, saving only changes, unreadable data, a
dropped setting); the flow's transitions; the contrast maths against known WCAG pairs, and every example's theme
passing; key names; hold-toggle in the input map.

In the browser (`tests/accept/ui.spec.ts`, sandbox with `?loop=manual&ui=1`), the plan's accept list:

1. The keyboard alone works the menus: from the main menu, arrows and Enter open Settings, change a setting, go back,
   and Play starts the game.
2. Pausing stops ticks: Escape in play pauses, stepping leaves the tick where it was, Resume runs ticks again.
3. A rebound key survives a reload: rebind `jump` in Controls with the keyboard, reload, and the binding and its label
   are still the new key.
4. A click on the 2D layer does not reach the game: a click on a HUD item and on a menu leaves `fire` unfired.
5. Switching language changes every visible string: every text node in the overlay differs after choosing French,
   except key names.
6. The theme passes the contrast check, measured on the page's computed colours.

## 7. Left open

- Choosing a quality from a start-up measurement (E3 left it here): the build environment cannot measure a real
  graphics card, so the saved choice and the content's default stand until the E16 benchmark exists.
- World labels: the `world` layer exists, but no label widget follows an entity yet. The kits add them when a HUD
  needs one.
- Gamepad focus is written to the same actions as the keyboard; headless Chromium has no pad to check it.

## 8. What was built

| Part | Where |
|---|---|
| The ui kinds (`theme`, `setting`, `screen`, `hud`, `flow`) and `uiContent` | `packages/engine/src/ui/kinds.ts` |
| Contrast maths and the check, theme to CSS variables | `ui/theme.ts` |
| The settings store, saved as changes only | `ui/settings.ts` |
| The flow state machine and the screen stack | `ui/flow.ts` |
| Control labels | `ui/text.ts` |
| The overlay, its layers and style sheet | `ui/dom.ts` |
| `uiPlugin`: screens, widgets, focus, capture for rebinding, setting effects, the HUD, `boot`, `play`, pause on a hidden tab | `ui/plugin.ts` |
| `engine.paused` and `ClientPart.frameEnd` | `render/engine.ts` |
| Hold or toggle for actions: `InputMap.setToggle`, `input.setToggle` | `input/bindings.ts`, `input/plugin.ts` |
| Node tests: kinds, store, flow, contrast, labels, toggles | `ui/ui.test.ts`, `input/input.test.ts` |
| The sandbox's theme, flow, seven screens, HUD, eight settings, English and French text, and the menu actions | `examples/sandbox/content/ui/`, `content/text/`, `content/input.kdl` |
| Browser checks for the six accept items | `tests/accept/ui.spec.ts` (`npm run accept:ui`) |

## 9. Where it differs from the design

- **Settings show their value as a symbol or number where no text fits.** A toggle shows ■ or □ and a range shows a
  percentage (or its number past 1), marked raw like key names, so the language check skips them. A choice shows its
  option's text.
- **Focus is remembered per screen.** Going back to a screen focuses the item that opened the next one; a screen
  opened afresh, the main menu and the pause menu start at the top.
- **Clicks the browser makes from keys are ignored.** Enter and Space are bound to `ui-accept`, which presses the
  focused item itself; a button's click handler runs only for real pointer clicks (`detail` above 0), so one key
  press never acts twice.
- **The flow record also names `waiting`**, the text a binding button shows while it waits for a key.
- **The sandbox's HUD values are set in `frameEnd`**, by a small plugin listed before the ui, so the HUD shows the tick
  of the frame just drawn. The same plugin sets the camera up again when the menus load another level.

## 10. What was not done

- Choosing a quality from a start-up measurement (section 7). The player's choice is saved.
- Theme colours from the art direction's palette (E3 left it here): artgen's export does not carry the palette yet, so
  the theme's colours are written in KDL. When it does, `art:sync` can write a `theme` record.
- World labels over entities, icons from artgen packs, and a gamepad check in the browser (section 7).
- Content errors in an overlay (E2 left it to the 2D layer): they still show in the terminal and the console.
- Volume settings are stored and shown, but nothing plays sound until E9 reads them (`effect="volume"`, `bus`).
- Captions for sounds, the remaining accessibility item, come with the audio module (E9).
