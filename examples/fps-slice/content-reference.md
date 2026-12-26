# Content reference: fps-slice

Generated from the registered schemas by `npm run content:build`. Do not edit it by hand.
How nodes are read is in [the data contract](../../docs/design/E1-E2-data-contract.md) section 5.2: one value is a property,
more than one value is a child node, and fields listed as arguments may be written as arguments in order.
Files use metres, seconds and degrees.

## Kinds

### `prefab`

Written `prefab "<id>"`.

A body of component nodes, plus `use "a" "b"`, `without "<component>"` and `child "<name>" { … }` (data contract 5.3).

### `level`

Written `level "<id>"`.

A body of settings blocks, `generate`, `spawn` and `on` rules (data contract 5.4 and 5.5).

### `language`

Written `language "<id>"`.

A body of `text "<id>" "<text>"` nodes. `{name}` in a text is filled by the caller (data contract 5.9).

### `game`

`game` has no id, and there is one. Without a `game` record every field takes its default.

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `title` | text | "Untitled" | config | property |
| `start-level` | the id of a level or #null | #null | config | property |
| `tick-rate` | a whole number | 60 | config | property |
| `language` | text | "en" | config | property |
| `kits` | a list of text | (empty) | config | child node |
| `profile` | one of "smooth", "pixel" | "smooth" | config | property |
| `theme` | the id of a theme | "" | config | property |

### `theme`

Written `theme "<id>"`.

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `background` | a colour written "#rrggbb" | "#0b0d14" | config | property |
| `panel` | a colour written "#rrggbb" | "#161a26" | config | property |
| `text` | a colour written "#rrggbb" | "#e8ecf4" | config | property |
| `muted` | a colour written "#rrggbb" | "#aab3c5" | config | property |
| `accent` | a colour written "#rrggbb" | "#f0b84a" | config | property |
| `accent-text` | a colour written "#rrggbb" | "#14110a" | config | property |
| `focus` | a colour written "#rrggbb" | "#7fd1ff" | config | property |
| `font` | text | "system-ui, sans-serif" | config | property |
| `size` | a number | 16 | config | property |
| `radius` | a number | 6 | config | property |
| `line` | a colour written "#rrggbb" | "#1a1420" | config | property |
| `colors` | a list of a child node | (empty) | config | one `color` child node per item |
| `color › name` | text | "" | config | property, or argument 1 |
| `color › value` | a colour written "#rrggbb" | "#ffffff" | config | property, or argument 2 |
| `shade` | a child node | (see fields) | config | child node |
| `shade › shadow` | a colour written "#rrggbb" | "#1a1a40" | config | property |
| `shade › highlight` | a colour written "#rrggbb" | "#fff4d0" | config | property |
| `shade › shadow-pull` | a number | 0.35 | config | property |
| `shade › highlight-pull` | a number | 0.25 | config | property |
| `shade › contrast` | a number | 1 | config | property |
| `shade › saturation` | a number | 1 | config | property |
| `light` | a child node or #null | #null | config | child node |
| `sound` | a child node or #null | #null | config | child node |

### `model`

Written `model "<id>"`.

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `file` | text | "" | config | property |
| `rigged` | #true or #false | #false | config | property |
| `height` | a number | 1 | config | property |
| `bounds` | a child node | (see fields) | config | child node |
| `bounds › min` | 3 numbers | -0.5 0 -0.5 | config | child node |
| `bounds › max` | 3 numbers | 0.5 1 0.5 | config | child node |
| `clips` | a list of a child node | (empty) | config | one `clip` child node per item |
| `clip › state` | text | "" | config | property, or argument 1 |
| `clip › duration` | a number | 1 | config | property |
| `clip › loop` | #true or #false | #true | config | property |
| `lods` | a list of a number | (empty) | config | child node |
| `variants` | a whole number | 0 | config | property |

### `sprite`

Written `sprite "<id>"`.

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `pack` | the id of a pack | "" | config | property |
| `kind` | text | "" | config | property |
| `states` | a list of text | (empty) | config | child node |
| `facings` | a whole number | 1 | config | property |
| `size` | 2 numbers | 32 32 | config | child node |
| `anchor` | 2 numbers | 16 32 | config | child node |

### `pack`

Written `pack "<id>"`.

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `pixels-per-metre` | a number | 32 | config | property |
| `normals` | #true or #false | #false | config | property |

### `display`

Written `display "<id>"`.

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `internal-height` | a whole number | 0 | config | property |
| `max-pixel-ratio` | a number | 2 | config | property |
| `antialias` | #true or #false | #false | config | property |

### `quality`

Written `quality "<id>"`.

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `resolution-scale` | a number | 1 | config | property |
| `shadow-map-size` | a whole number | 1024 | config | property |
| `draw-distance` | a number | 80 | config | property |
| `local-shadows` | a whole number | 2 | config | property |
| `local-shadow-size` | a whole number | 256 | config | property |
| `shadow-distance` | a number | 30 | config | property |
| `local-shadow-every` | a whole number | 1 | config | property |

### `render-settings`

Written `render-settings "<id>"`.

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `quality` | the id of a quality | "medium" | config | property |
| `snap-distance` | a number | 2 | config | property |

### `palette`

Written `palette "<id>"`.

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `keys` | a list of a colour written "#rrggbb" | (empty) | config | one `key` child node per item |
| `rows` | a list of a child node | (empty) | config | one `row` child node per item |
| `row › name` | text | "" | config | property, or argument 1 |
| `row › colors` | a list of a colour written "#rrggbb" | (empty) | config | child node, or argument 2 |

### `budget`

Written `budget "<id>"`.

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `calls` | a whole number | 400 | config | property |
| `triangles` | a whole number | 500000 | config | property |
| `textures` | a whole number | 64 | config | property |
| `tick-ms` | a number | 8 | config | property |
| `frame-ms` | a number | 16.7 | config | property |

### `brief`

Written `brief "<id>"`.

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `of` | one of "model", "sprite", "picture", "sound", "tune" | "model" | config | property |
| `asset` | text | "" | config | property |
| `reads` | text | "" | config | property |
| `height` | a number | 0 | config | property |
| `pixels` | a whole number | 0 | config | property |
| `states` | a list of text | (empty) | config | child node |
| `triangles` | a whole number | 0 | config | property |
| `sockets` | a list of text | (empty) | config | child node |
| `facings` | a whole number | 0 | config | property |
| `level` | the id of a level | "" | config | property |

### `shape-form`

Written `shape-form "<id>"`.

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `size` | 3 numbers | 1 1 1 | config | child node |
| `parts` | a list of a child node | (empty) | config | one `part` child node per item |
| `part › kind` | one of "box", "sphere", "capsule", "cylinder", "cone", "plane", "icosahedron" | "box" | config | property, or argument 1 |
| `part › at` | 3 numbers | 0 0 0 | config | child node |
| `part › turn` | 3 angles in degrees | 0 0 0 | config | child node |
| `part › size` | 3 numbers | 1 1 1 | config | child node |
| `part › color` | a colour written "#rrggbb" or #null | #null | config | property |
| `part › detail` | a whole number | 0 | config | property |

### `first-person-camera`

Written `first-person-camera "<id>"`.

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `fov` | a number | 70 | config | property |
| `near` | a number | 0.05 | config | property |
| `view-height` | a number | 0 | config | property |
| `yaw` | an angle in degrees | 0 | config | property |
| `look` | the id of a axis2 | "" | config | property |
| `move` | the id of a axis2 | "" | config | property |
| `zoom` | the id of a axis | "" | config | property |
| `turn` | the id of a axis | "" | config | property |
| `look-speed` | an angle in degrees | 0.2 | config | property |
| `turn-rate` | an angle in degrees | 120 | config | property |
| `zoom-step` | a number | 1 | config | property |
| `eye-height` | a number | 1.6 | config | property |
| `pitch-min` | an angle in degrees | -85 | config | property |
| `pitch-max` | an angle in degrees | 85 | config | property |

### `third-person-camera`

Written `third-person-camera "<id>"`.

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `fov` | a number | 70 | config | property |
| `near` | a number | 0.05 | config | property |
| `view-height` | a number | 0 | config | property |
| `yaw` | an angle in degrees | 0 | config | property |
| `look` | the id of a axis2 | "" | config | property |
| `move` | the id of a axis2 | "" | config | property |
| `zoom` | the id of a axis | "" | config | property |
| `turn` | the id of a axis | "" | config | property |
| `look-speed` | an angle in degrees | 0.2 | config | property |
| `turn-rate` | an angle in degrees | 120 | config | property |
| `zoom-step` | a number | 1 | config | property |
| `height` | a number | 1.5 | config | property |
| `distance` | a number | 4 | config | property |
| `min-distance` | a number | 1.5 | config | property |
| `max-distance` | a number | 8 | config | property |
| `shoulder` | a number | 0 | config | property |
| `pitch` | an angle in degrees | 15 | config | property |
| `pitch-min` | an angle in degrees | -30 | config | property |
| `pitch-max` | an angle in degrees | 70 | config | property |
| `lag` | a number | 0 | config | property |
| `probe-radius` | a number | 0.2 | config | property |
| `probe-return` | a number | 0.3 | config | property |
| `lock-ease` | a number | 0.12 | config | property |

### `strategy-camera`

Written `strategy-camera "<id>"`.

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `fov` | a number | 50 | config | property |
| `near` | a number | 0.05 | config | property |
| `view-height` | a number | 0 | config | property |
| `yaw` | an angle in degrees | 0 | config | property |
| `look` | the id of a axis2 | "" | config | property |
| `move` | the id of a axis2 | "" | config | property |
| `zoom` | the id of a axis | "" | config | property |
| `turn` | the id of a axis | "" | config | property |
| `look-speed` | an angle in degrees | 0.2 | config | property |
| `turn-rate` | an angle in degrees | 120 | config | property |
| `zoom-step` | a number | 1 | config | property |
| `distance` | a number | 20 | config | property |
| `min-distance` | a number | 8 | config | property |
| `max-distance` | a number | 50 | config | property |
| `pitch` | an angle in degrees | 55 | config | property |
| `pan-speed` | a number | 1 | config | property |
| `bounds-min` | 2 numbers | 0 0 | config | child node |
| `bounds-max` | 2 numbers | 0 0 | config | child node |

### `top-down-camera`

Written `top-down-camera "<id>"`.

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `fov` | a number | 70 | config | property |
| `near` | a number | 0.05 | config | property |
| `view-height` | a number | 0 | config | property |
| `yaw` | an angle in degrees | 0 | config | property |
| `look` | the id of a axis2 | "" | config | property |
| `move` | the id of a axis2 | "" | config | property |
| `zoom` | the id of a axis | "" | config | property |
| `turn` | the id of a axis | "" | config | property |
| `look-speed` | an angle in degrees | 0.2 | config | property |
| `turn-rate` | an angle in degrees | 120 | config | property |
| `zoom-step` | a number | 1 | config | property |
| `height` | a number | 15 | config | property |
| `pan-speed` | a number | 1 | config | property |

### `isometric-camera`

Written `isometric-camera "<id>"`.

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `fov` | a number | 70 | config | property |
| `near` | a number | 0.05 | config | property |
| `view-height` | a number | 0 | config | property |
| `yaw` | an angle in degrees | 45 | config | property |
| `look` | the id of a axis2 | "" | config | property |
| `move` | the id of a axis2 | "" | config | property |
| `zoom` | the id of a axis | "" | config | property |
| `turn` | the id of a axis | "" | config | property |
| `look-speed` | an angle in degrees | 0.2 | config | property |
| `turn-rate` | an angle in degrees | 120 | config | property |
| `zoom-step` | a number | 1 | config | property |
| `pitch` | an angle in degrees | 35.264 | config | property |
| `distance` | a number | 30 | config | property |
| `pan-speed` | a number | 1 | config | property |

### `free-camera`

Written `free-camera "<id>"`.

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `fov` | a number | 70 | config | property |
| `near` | a number | 0.05 | config | property |
| `view-height` | a number | 0 | config | property |
| `yaw` | an angle in degrees | 0 | config | property |
| `look` | the id of a axis2 | "" | config | property |
| `move` | the id of a axis2 | "" | config | property |
| `zoom` | the id of a axis | "" | config | property |
| `turn` | the id of a axis | "" | config | property |
| `look-speed` | an angle in degrees | 0.2 | config | property |
| `turn-rate` | an angle in degrees | 120 | config | property |
| `zoom-step` | a number | 1 | config | property |
| `speed` | a number | 6 | config | property |
| `start` | 3 numbers | 0 2 5 | config | child node |
| `pitch` | an angle in degrees | 0 | config | property |
| `pitch-min` | an angle in degrees | -89 | config | property |
| `pitch-max` | an angle in degrees | 89 | config | property |

### `camera-settings`

Written `camera-settings "<id>"`.

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `blend` | a number | 0.5 | config | property |
| `shake-angle` | an angle in degrees | 4 | config | property |
| `shake-offset` | a number | 0.08 | config | property |
| `shake-frequency` | a number | 12 | config | property |
| `shake-decay` | a number | 1.5 | config | property |

### `camera-shake`

Written `camera-shake "<id>"`.

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `trauma` | a number | 0.4 | config | property |

### `physics-settings`

Written `physics-settings "<id>"`.

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `gravity` | 3 numbers | 0 -9.81 0 | config | child node |
| `skin` | a number | 0.02 | config | property |
| `solver-iterations` | a whole number | 4 | config | property |

### `physics-layer`

Written `physics-layer "<id>"`.

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `ignores` | a list of the id of a physics-layer | (empty) | config | child node |

### `input-context`

Written `input-context "<id>"`.

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `active` | #true or #false | #false | config | property |
| `blocks` | #true or #false | #false | config | property |
| `pointer-lock` | #true or #false | #false | config | property |

### `action`

Written `action "<id>"`.

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `context` | the id of a input-context | "play" | config | property |
| `keys` | a list of one of "Space", "KeyA", "KeyB", "KeyC", "KeyD", "KeyE", "KeyF", "KeyG", "KeyH", "KeyI", "KeyJ", "KeyK", "KeyL", "KeyM", "KeyN", "KeyO", "KeyP", "KeyQ", "KeyR", "KeyS", "KeyT", "KeyU", "KeyV", "KeyW", "KeyX", "KeyY", "KeyZ", "Digit0", "Digit1", "Digit2", "Digit3", "Digit4", "Digit5", "Digit6", "Digit7", "Digit8", "Digit9", "Enter", "Escape", "Tab", "Backspace", "Delete", "Insert", "Home", "End", "PageUp", "PageDown", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "ShiftLeft", "ShiftRight", "ControlLeft", "ControlRight", "AltLeft", "AltRight", "MetaLeft", "MetaRight", "CapsLock", "Backquote", "Minus", "Equal", "BracketLeft", "BracketRight", "Backslash", "Semicolon", "Quote", "Comma", "Period", "Slash", "F1", "F2", "F3", "F4", "F5", "F6", "F7", "F8", "F9", "F10", "F11", "F12", "Numpad0", "Numpad1", "Numpad2", "Numpad3", "Numpad4", "Numpad5", "Numpad6", "Numpad7", "Numpad8", "Numpad9", "NumpadAdd", "NumpadSubtract", "NumpadMultiply", "NumpadDivide", "NumpadDecimal", "NumpadEnter", "Mouse0", "Mouse1", "Mouse2" | (empty) | config | child node |
| `pad` | a list of one of "A", "B", "X", "Y", "LeftBumper", "RightBumper", "LeftTrigger", "RightTrigger", "Select", "Start", "LeftStickPress", "RightStickPress", "DPadUp", "DPadDown", "DPadLeft", "DPadRight", "Home" | (empty) | config | child node |

### `axis`

Written `axis "<id>"`.

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `context` | the id of a input-context | "play" | config | property |
| `keys` | a list of one of "Space", "KeyA", "KeyB", "KeyC", "KeyD", "KeyE", "KeyF", "KeyG", "KeyH", "KeyI", "KeyJ", "KeyK", "KeyL", "KeyM", "KeyN", "KeyO", "KeyP", "KeyQ", "KeyR", "KeyS", "KeyT", "KeyU", "KeyV", "KeyW", "KeyX", "KeyY", "KeyZ", "Digit0", "Digit1", "Digit2", "Digit3", "Digit4", "Digit5", "Digit6", "Digit7", "Digit8", "Digit9", "Enter", "Escape", "Tab", "Backspace", "Delete", "Insert", "Home", "End", "PageUp", "PageDown", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "ShiftLeft", "ShiftRight", "ControlLeft", "ControlRight", "AltLeft", "AltRight", "MetaLeft", "MetaRight", "CapsLock", "Backquote", "Minus", "Equal", "BracketLeft", "BracketRight", "Backslash", "Semicolon", "Quote", "Comma", "Period", "Slash", "F1", "F2", "F3", "F4", "F5", "F6", "F7", "F8", "F9", "F10", "F11", "F12", "Numpad0", "Numpad1", "Numpad2", "Numpad3", "Numpad4", "Numpad5", "Numpad6", "Numpad7", "Numpad8", "Numpad9", "NumpadAdd", "NumpadSubtract", "NumpadMultiply", "NumpadDivide", "NumpadDecimal", "NumpadEnter", "Mouse0", "Mouse1", "Mouse2" | (empty) | config | child node |
| `pad` | a list of one of "LeftStickX", "LeftStickY", "RightStickX", "RightStickY", "LeftTrigger", "RightTrigger" | (empty) | config | child node |
| `mouse` | one of "none", "wheel", "x", "y" | "none" | config | property |
| `scale` | a number | 1 | config | property |
| `deadzone` | a number | 0.15 | config | property |

### `axis2`

Written `axis2 "<id>"`.

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `context` | the id of a input-context | "play" | config | property |
| `keys` | a list of one of "Space", "KeyA", "KeyB", "KeyC", "KeyD", "KeyE", "KeyF", "KeyG", "KeyH", "KeyI", "KeyJ", "KeyK", "KeyL", "KeyM", "KeyN", "KeyO", "KeyP", "KeyQ", "KeyR", "KeyS", "KeyT", "KeyU", "KeyV", "KeyW", "KeyX", "KeyY", "KeyZ", "Digit0", "Digit1", "Digit2", "Digit3", "Digit4", "Digit5", "Digit6", "Digit7", "Digit8", "Digit9", "Enter", "Escape", "Tab", "Backspace", "Delete", "Insert", "Home", "End", "PageUp", "PageDown", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "ShiftLeft", "ShiftRight", "ControlLeft", "ControlRight", "AltLeft", "AltRight", "MetaLeft", "MetaRight", "CapsLock", "Backquote", "Minus", "Equal", "BracketLeft", "BracketRight", "Backslash", "Semicolon", "Quote", "Comma", "Period", "Slash", "F1", "F2", "F3", "F4", "F5", "F6", "F7", "F8", "F9", "F10", "F11", "F12", "Numpad0", "Numpad1", "Numpad2", "Numpad3", "Numpad4", "Numpad5", "Numpad6", "Numpad7", "Numpad8", "Numpad9", "NumpadAdd", "NumpadSubtract", "NumpadMultiply", "NumpadDivide", "NumpadDecimal", "NumpadEnter", "Mouse0", "Mouse1", "Mouse2" | (empty) | config | child node |
| `pad` | a list of one of "LeftStick", "RightStick", "DPad" | (empty) | config | child node |
| `mouse` | one of "none", "move" | "none" | config | property |
| `scale` | a number | 1 | config | property |
| `deadzone` | a number | 0.15 | config | property |

## Components

### `transform` (Transform)

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `position` | 3 numbers | 0 0 0 | state | child node |
| `rotation` | 3 angles in degrees | 0 0 0 | state | child node |
| `scale` | 3 numbers | 1 1 1 | state | child node |

### `parent` (Parent)

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `entity` | an entity's name | (none) | state | property, or argument 1 |

### `name` (Name)

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `value` | text | "" | config | property, or argument 1 |

### `origin` (Origin)

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `prefab` | the id of a prefab | "" | config | property |
| `spawn` | a whole number | -1 | config | property |
| `seed` | a whole number | 0 | config | property |

### `persist` (Persist)

No fields.

### `shape` (Shape)

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `kind` | one of "box", "sphere", "capsule", "cylinder", "cone", "plane", "icosahedron" | "box" | config | property, or argument 1 |
| `size` | 3 numbers | 1 1 1 | config | child node |
| `detail` | a whole number | 0 | config | property |
| `shading` | one of "auto", "flat", "smooth" | "auto" | config | property |
| `form` | the id of a shape-form | "" | config | property |
| `color` | a colour written "#rrggbb" | "#a0a0a0" | config | property |
| `cast-shadow` | #true or #false | #true | config | property |
| `receive-shadow` | #true or #false | #true | config | property |
| `batch` | #true or #false | #false | config | property |

### `art-model` (ArtModel)

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `model` | the id of a model | "" | config | property, or argument 1 |
| `scale` | a number | 1 | config | property |
| `bake` | one of "build", "load" | "build" | config | property |
| `vary` | #true or #false | #false | config | property |
| `params` | a list of a child node | (empty) | config | one `param` child node per item |
| `param › name` | text | "" | config | property, or argument 1 |
| `param › value` | a number | 0 | config | property, or argument 2 |
| `batch` | #true or #false | #false | config | property |
| `stand-in` | a number | 0 | config | property |
| `stand-in-size` | a whole number | 64 | config | property |

### `art-sprite` (ArtSprite)

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `sprite` | the id of a sprite | "" | config | property, or argument 1 |
| `lit` | #true or #false | #false | config | property |
| `variant` | a whole number | 0 | config | property |

### `art-surface` (ArtSurface)

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `tile` | the id of a sprite | "" | config | property, or argument 1 |
| `tile-size` | a number | 1 | config | property |

### `animator` (Animator)

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `state` | text | "idle" | state | property |
| `since` | a whole number | 0 | state | property |
| `rate` | a number | 1 | state | property |

### `light` (Light)

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `kind` | one of "point", "spot", "directional" | "point" | config | property, or argument 1 |
| `color` | a colour written "#rrggbb" | "#ffffff" | config | property |
| `intensity` | a number | 1 | config | property |
| `range` | a number | 0 | config | property |
| `decay` | a number | 2 | config | property |
| `angle` | an angle in degrees | 30 | config | property |
| `cast-shadow` | #true or #false | #false | config | property |

### `recolor` (Recolor)

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `palette` | the id of a palette | "" | config | property, or argument 1 |
| `row` | text | "" | state | property |

### `hidden` (Hidden)

No fields.

### `rigid-body` (RigidBody)

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `type` | one of "dynamic", "kinematic", "fixed" | "dynamic" | config | property, or argument 1 |
| `mass` | a number | 0 | config | property |
| `gravity-scale` | a number | 1 | config | property |
| `linear-damping` | a number | 0 | config | property |
| `angular-damping` | a number | 0.05 | config | property |
| `ccd` | #true or #false | #false | config | property |
| `lock-rotation` | #true or #false | #false | config | property |
| `can-sleep` | #true or #false | #true | config | property |
| `velocity` | 3 numbers | 0 0 0 | state | child node |
| `spin` | 3 numbers | 0 0 0 | state | child node |

### `collider` (Collider)

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `shape` | one of "auto", "box", "sphere", "capsule", "cylinder", "cone" | "auto" | config | property, or argument 1 |
| `size` | 3 numbers | 1 1 1 | config | child node |
| `offset` | 3 numbers | 0 0 0 | config | child node |
| `layer` | the id of a physics-layer | "" | config | property |
| `sensor` | #true or #false | #false | config | property |
| `friction` | a number | 0.5 | config | property |
| `restitution` | a number | 0 | config | property |
| `density` | a number | 1 | config | property |
| `events` | #true or #false | #false | config | property |

### `character-body` (CharacterBody)

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `radius` | a number | 0.3 | config | property |
| `height` | a number | 1.8 | config | property |
| `step-height` | a number | 0.3 | config | property |
| `max-slope` | an angle in degrees | 45 | config | property |
| `jump-speed` | a number | 5 | config | property |
| `gravity-scale` | a number | 1 | config | property |
| `air-control` | a number | 1 | config | property |
| `push` | a number | 0 | config | property |
| `layer` | the id of a physics-layer | "" | config | property |
| `move` | 3 numbers | 0 0 0 | state | child node |
| `jump` | #true or #false | #false | state | property |
| `velocity` | 3 numbers | 0 0 0 | state | child node |
| `grounded` | #true or #false | #false | state | property |

### `walker` (Walker)

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `speed` | a number | 1 | config | property |
| `player` | a whole number | 0 | config | property |
| `dir-x` | a number | 0 | state | property |
| `dir-z` | a number | 0 | state | property |

### `shooter` (Shooter)

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `eye-height` | a number | 1.6 | config | property |
| `range` | a number | 30 | config | property |
| `cooldown` | a number | 0.2 | config | property |
| `player` | a whole number | 0 | config | property |
| `wait` | a number | 0 | state | property |
| `shots` | a whole number | 0 | state | property |

### `target` (Target)

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `hits` | a whole number | 1 | config | property |
| `taken` | a whole number | 0 | state | property |
| `down` | #true or #false | #false | state | property |

## Level blocks

### `environment`

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `background` | a colour written "#rrggbb" or #null | #null | config | property |
| `fog` | a child node or #null | #null | config | child node |
| `ambient` | a child node or #null | #null | config | child node |
| `sky` | a child node or #null | #null | config | child node |
| `sun` | a child node or #null | #null | config | child node |
| `theme` | #true or #false | #true | config | property |

## Generators

Written `generate "<name>" …` in a level. Phase E7 runs them.

None registered.

## Events

A rule `on "<event>"` may filter on any single-valued field. An entity field is compared with a level name.

### `level-loaded`

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `level` | text | "" | config | property |
| `from` | text | "" | config | property |

### `collision`

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `a` | an entity's name | (none) | state | property |
| `b` | an entity's name | (none) | state | property |
| `started` | #true or #false | #false | config | property |

### `trigger`

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `sensor` | an entity's name | (none) | state | property |
| `other` | an entity's name | (none) | state | property |
| `entered` | #true or #false | #false | config | property |

### `landed`

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `entity` | an entity's name | (none) | state | property |
| `speed` | a number | 0 | config | property |

### `shot`

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `shooter` | an entity's name | (none) | state | property |
| `target` | an entity's name | (none) | state | property |
| `point` | 3 numbers | 0 0 0 | config | child node |

### `target-down`

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `target` | an entity's name | (none) | state | property |

### `cleared`

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `shots` | a whole number | 0 | config | property |

## Actions

Actions go in the body of an `on` rule. An entity is a level name, or `@field` for an entity field of the event.

### `spawn`

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `prefab` | the id of a prefab | "" | config | property, or argument 1 |
| `name` | text or #null | #null | config | property |
| `count` | a whole number | 1 | config | property |
| `anchor` | text or #null | #null | config | property |
| `columns` | a whole number | 0 | config | property |
| `spacing` | a number | 0 | config | property |

### `despawn`

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `entity` | an entity's name | (none) | state | property, or argument 1 |

### `set`

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `entity` | an entity's name | (none) | state | property, or argument 1 |

### `add`

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `entity` | an entity's name | (none) | state | property, or argument 1 |

### `remove`

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `entity` | an entity's name | (none) | state | property, or argument 1 |
| `component` | text | "" | config | property, or argument 2 |

### `emit`

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `event` | text | "" | config | property, or argument 1 |

### `after`

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `seconds` | a number | 0 | config | property, or argument 1 |

### `enable`

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `rule` | text | "" | config | property, or argument 1 |

### `disable`

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `rule` | text | "" | config | property, or argument 1 |

### `load-level`

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `level` | the id of a level | "" | config | property, or argument 1 |
| `at` | text | "" | config | property |
