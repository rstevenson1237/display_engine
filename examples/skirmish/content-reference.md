# Content reference: skirmish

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

### `kit`

Written `kit "<id>"`.

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `cell` | a number | 2 | config | property |
| `height` | a number | 3 | config | property |
| `wall` | a number | 0.4 | config | property |
| `floor` | a number | 0.2 | config | property |
| `door-width` | a number | 1 | config | property |
| `door-height` | a number | 2.1 | config | property |
| `double-width` | a number | 0 | config | property |
| `door-hinge` | a number | 0 | config | property |
| `model` | the id of a model | "" | config | property |
| `pieces` | a list of text | ["floor","wall","post","doorway","door","arch","ceiling"] | config | child node |
| `colors` | a child node | (see fields) | config | child node |
| `colors › floor` | a colour written "#rrggbb" | "#6d6a64" | config | property |
| `colors › wall` | a colour written "#rrggbb" | "#4a4640" | config | property |
| `colors › door` | a colour written "#rrggbb" | "#5a3d24" | config | property |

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

### `setting`

Written `setting "<id>"`.

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `type` | one of "toggle", "range", "choice" | "toggle" | config | property |
| `value` | a number | 0 | config | property |
| `min` | a number | 0 | config | property |
| `max` | a number | 1 | config | property |
| `step` | a number | 0.1 | config | property |
| `choice` | text | "" | config | property |
| `options` | a list of a child node | (empty) | config | one `option` child node per item |
| `option › id` | text | "" | config | property, or argument 1 |
| `option › text` | the id of a text | "" | config | property |
| `text` | the id of a text | "" | config | property |
| `effect` | one of "none", "quality", "language", "interface-scale", "reduced-motion", "hold-toggle", "volume", "captions" | "none" | config | property |
| `actions` | a list of the id of a action | (empty) | config | child node |
| `bus` | text | "" | config | property |

### `screen`

Written `screen "<id>"`.

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `layer` | one of "menu", "dialog" | "menu" | config | property |
| `title` | the id of a text | "" | config | property |
| `items` | a list of a child node | (empty) | config | one `item` child node per item |
| `item › type` | one of "button", "setting", "binding", "heading", "label", "bar" | "button" | config | property, or argument 1 |
| `item › text` | the id of a text | "" | config | property |
| `item › target` | text | "" | config | property |
| `item › do` | one of "none", "open", "back", "resume", "play", "restart", "menu", "reset-bindings", "reset-settings", "event", "save", "load" | "none" | config | property |
| `item › value` | text | "" | config | property |
| `item › anchor` | one of "top-left", "top", "top-right", "bottom-left", "bottom", "bottom-right", "center" | "top-left" | config | property |

### `hud`

Written `hud "<id>"`.

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `items` | a list of a child node | (empty) | config | one `item` child node per item |
| `item › type` | one of "button", "setting", "binding", "heading", "label", "bar" | "button" | config | property, or argument 1 |
| `item › text` | the id of a text | "" | config | property |
| `item › target` | text | "" | config | property |
| `item › do` | one of "none", "open", "back", "resume", "play", "restart", "menu", "reset-bindings", "reset-settings", "event", "save", "load" | "none" | config | property |
| `item › value` | text | "" | config | property |
| `item › anchor` | one of "top-left", "top", "top-right", "bottom-left", "bottom", "bottom-right", "center" | "top-left" | config | property |

### `flow`

Written `flow "<id>"`.

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `menu` | the id of a screen | "" | config | property |
| `pause` | the id of a screen | "" | config | property |
| `loading` | the id of a screen | "" | config | property |
| `hud` | the id of a hud | "" | config | property |
| `context` | the id of a input-context | "" | config | property |
| `pause-action` | the id of a action | "" | config | property |
| `back` | the id of a action | "" | config | property |
| `up` | the id of a action | "" | config | property |
| `down` | the id of a action | "" | config | property |
| `left` | the id of a action | "" | config | property |
| `right` | the id of a action | "" | config | property |
| `accept` | the id of a action | "" | config | property |
| `waiting` | the id of a text | "" | config | property |
| `play` | the id of a level | "" | config | property |
| `sound-move` | text | "" | config | property |
| `sound-accept` | text | "" | config | property |
| `sound-back` | text | "" | config | property |

### `cue`

Written `cue "<id>"`.

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `bus` | one of "effects", "music", "interface" | "effects" | config | property |
| `volume` | a number | 1 | config | property |
| `spatial` | #true or #false | #false | config | property |
| `near` | a number | 1 | config | property |
| `far` | a number | 30 | config | property |
| `voices` | a whole number | 4 | config | property |
| `caption` | the id of a text | "" | config | property |
| `synth` | a list of a child node | (empty) | config | one `synth` child node per item |
| `synth › wave` | one of "sine", "square", "triangle", "saw", "noise" | "sine" | config | property |
| `synth › pitch` | a number | 440 | config | property |
| `synth › slide` | a number | 0 | config | property |
| `synth › delay` | a number | 0 | config | property |
| `synth › attack` | a number | 0.01 | config | property |
| `synth › hold` | a number | 0 | config | property |
| `synth › decay` | a number | 0.2 | config | property |
| `synth › volume` | a number | 1 | config | property |
| `synth › cutoff` | a number | 0 | config | property |
| `synth › vibrato` | a number | 0 | config | property |
| `synth › vibrato-rate` | a number | 6 | config | property |
| `synth › repeat` | a whole number | 1 | config | property |
| `synth › gap` | a number | 0 | config | property |
| `sound` | the id of a sound | "" | config | property |
| `vary` | a child node | (see fields) | config | child node |
| `vary › pitch` | a number | 0 | config | property |
| `vary › volume` | a number | 0 | config | property |

### `music`

Written `music "<id>"`.

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `cue` | the id of a cue | "" | config | property |
| `tune` | the id of a tune | "" | config | property |
| `file` | text | "" | config | property |
| `volume` | a number | 1 | config | property |
| `loop` | #true or #false | #true | config | property |
| `fade` | a number | 1.5 | config | property |

### `echo`

Written `echo "<id>"`.

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `seconds` | a number | 1.5 | config | property |
| `delay` | a number | 0.02 | config | property |
| `level` | a number | 0.35 | config | property |
| `cutoff` | a number | 4000 | config | property |
| `fade` | a number | 0.5 | config | property |

### `audio-settings`

Written `audio-settings "<id>"`.

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `voices` | a whole number | 24 | config | property |
| `loops` | a whole number | 8 | config | property |
| `sample-rate` | a whole number | 44100 | config | property |
| `caption-time` | a number | 2.5 | config | property |

### `sound`

Written `sound "<id>"`.

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `style` | the id of a sound-style | "" | config | property |
| `variants` | a whole number | 1 | config | property |
| `loop` | a number | 0 | config | property |
| `level` | a number | -14 | config | property |
| `strike` | a list of a child node | (empty) | config | one `strike` child node per item |
| `strike › delay` | a number | 0 | config | property |
| `strike › gain` | a number | 1 | config | property |
| `strike › vary` | a number | 0.3 | config | property |
| `strike › material` | one of "metal", "wood", "stone", "glass", "bone", "ice", "cloth", "flesh", "dirt" or #null | #null | config | property, or argument 1 |
| `strike › size` | a number | 1 | config | property |
| `strike › pitch` | a number | 0 | config | property |
| `strike › force` | a number | 1 | config | property |
| `strike › damp` | a number | 1 | config | property |
| `scatter` | a list of a child node | (empty) | config | one `scatter` child node per item |
| `scatter › delay` | a number | 0 | config | property |
| `scatter › gain` | a number | 1 | config | property |
| `scatter › vary` | a number | 0.3 | config | property |
| `scatter › material` | one of "metal", "wood", "stone", "glass", "bone", "ice", "cloth", "flesh", "dirt" or #null | #null | config | property, or argument 1 |
| `scatter › count` | a whole number | 30 | config | property |
| `scatter › over` | a number | 0.3 | config | property |
| `scatter › size` | a number | 0.1 | config | property |
| `scatter › spread` | a number | 0.5 | config | property |
| `scatter › force` | a number | 0.5 | config | property |
| `scatter › fall` | a number | 0.5 | config | property |
| `scrape` | a list of a child node | (empty) | config | one `scrape` child node per item |
| `scrape › delay` | a number | 0 | config | property |
| `scrape › gain` | a number | 1 | config | property |
| `scrape › vary` | a number | 0.3 | config | property |
| `scrape › material` | one of "metal", "wood", "stone", "glass", "bone", "ice", "cloth", "flesh", "dirt" or #null | #null | config | property, or argument 1 |
| `scrape › length` | a number | 1 | config | property |
| `scrape › size` | a number | 0.4 | config | property |
| `scrape › rate` | a number | 40 | config | property |
| `scrape › peak` | a number | 110 | config | property |
| `scrape › force` | a number | 0.5 | config | property |
| `flow` | a list of a child node | (empty) | config | one `flow` child node per item |
| `flow › delay` | a number | 0 | config | property |
| `flow › gain` | a number | 1 | config | property |
| `flow › vary` | a number | 0.3 | config | property |
| `flow › length` | a number | 1 | config | property |
| `flow › low` | a number | 200 | config | property |
| `flow › high` | a number | 800 | config | property |
| `flow › sway` | a number | 0.5 | config | property |
| `flow › sway-rate` | a number | 0.3 | config | property |
| `flow › attack` | a number | 0.05 | config | property |
| `flow › decay` | a number | 0.3 | config | property |
| `tone` | a list of a child node | (empty) | config | one `tone` child node per item |
| `tone › delay` | a number | 0 | config | property |
| `tone › gain` | a number | 1 | config | property |
| `tone › vary` | a number | 0.3 | config | property |
| `tone › wave` | one of "sine", "square", "triangle", "saw", "noise" | "sine" | config | property |
| `tone › pitch` | a number | 440 | config | property |
| `tone › slide` | a number | 0 | config | property |
| `tone › attack` | a number | 0.01 | config | property |
| `tone › hold` | a number | 0 | config | property |
| `tone › decay` | a number | 0.2 | config | property |
| `tone › cutoff` | a number | 0 | config | property |
| `tone › vibrato` | a number | 0 | config | property |
| `tone › vibrato-rate` | a number | 6 | config | property |
| `tone › repeat` | a whole number | 1 | config | property |
| `tone › gap` | a number | 0 | config | property |

### `sound-style`

Written `sound-style "<id>"`.

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `brightness` | a number | 0.5 | config | property |
| `roughness` | a number | 0.3 | config | property |
| `ring` | a number | 1 | config | property |
| `key` | text | "C" | config | property |
| `scale` | one of "major", "minor", "dorian", "phrygian", "lydian", "mixolydian", "harmonic-minor", "minor-pentatonic", "major-pentatonic" | "major" | config | property |
| `echo` | a number | 0.3 | config | property |

### `tune`

Written `tune "<id>"`.

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `style` | the id of a sound-style | "" | config | property |
| `tempo` | a number | 90 | config | property |
| `beats` | a whole number | 4 | config | property |
| `bars` | a whole number | 8 | config | property |
| `chords` | text | "I" | config | property |
| `level` | a number | -18 | config | property |
| `layers` | a list of a child node | (empty) | config | one `layer` child node per item |
| `layer › id` | text | "" | config | property, or argument 1 |
| `layer › from` | the id of a intensity | "" | config | property |
| `layer › instrument` | one of "pad", "pluck", "bass", "bell", "lead", "drone", "drum", "shaker" or #null | #null | config | property |
| `layer › pattern` | text | "x" | config | property |
| `layer › notes` | text | "chord" | config | property |
| `layer › octave` | a whole number | 4 | config | property |
| `layer › gain` | a number | 1 | config | property |
| `layer › pan` | a number | 0 | config | property |

### `intensity`

Written `intensity "<id>"`.

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `level` | a number | 0 | config | property |
| `fade` | a number | 1 | config | property |

### `nav-settings`

Written `nav-settings "<id>"`.

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `plans-per-tick` | a whole number | 32 | config | property |
| `flow-fields` | a whole number | 8 | config | property |

### `weapon`

Written `weapon "<id>"`.

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `mode` | one of "hitscan", "projectile" | "hitscan" | config | property |
| `damage` | a number | 10 | config | property |
| `range` | a number | 30 | config | property |
| `cooldown` | a number | 0.5 | config | property |
| `ammo` | a whole number | -1 | config | property |
| `spread` | an angle in degrees | 0 | config | property |
| `pellets` | a whole number | 1 | config | property |
| `projectile` | the id of a prefab | "" | config | property |
| `speed` | a number | 10 | config | property |
| `loudness` | a number | 0 | config | property |
| `sound` | the id of a cue | "" | config | property |
| `ready` | a number | 0.3 | config | property |
| `text` | the id of a text | "" | config | property |

### `wave`

Written `wave "<id>"`.

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `set` | text | "" | config | property |
| `order` | a whole number | 1 | config | property |
| `rest` | a number | 3 | config | property |
| `groups` | a list of a child node | (empty) | config | one `group` child node per item |
| `group › prefab` | the id of a prefab | "" | config | property, or argument 1 |
| `group › count` | a whole number | 1 | config | property |
| `group › gate` | text | "" | config | property |
| `group › every` | a number | 1 | config | property |

### `particles`

Written `particles "<id>"`.

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `count` | a whole number | 16 | config | property |
| `max` | a whole number | 1024 | config | property |
| `life` | a number | 0.6 | config | property |
| `life-spread` | a number | 0.25 | config | property |
| `speed` | a number | 3 | config | property |
| `speed-spread` | a number | 0.3 | config | property |
| `direction` | 3 numbers | 0 1 0 | config | child node |
| `spread` | an angle in degrees | 45 | config | property |
| `radius` | a number | 0 | config | property |
| `gravity` | a number | -9.8 | config | property |
| `size` | a number | 0.1 | config | property |
| `size-end` | a number | 0.02 | config | property |
| `color` | a colour written "#rrggbb" | "#ffffff" | config | property |
| `color-end` | a colour written "#rrggbb" | "#ffffff" | config | property |
| `opacity` | a number | 1 | config | property |
| `blend` | one of "add", "normal" | "add" | config | property |

### `effect`

Written `effect "<id>"`.

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `particles` | the id of a particles | "" | config | property |
| `sprite` | the id of a sprite | "" | config | property |
| `anchor` | text | "" | config | property |
| `offset` | 3 numbers | 0 0 0 | config | child node |
| `loop` | #true or #false | #false | config | property |
| `every` | a number | 0 | config | property |
| `scale` | a number | 1 | config | property |

### `rts-resource`

Written `rts-resource "<id>"`.

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `text` | the id of a text | "" | config | property |
| `color` | a colour written "#rrggbb" | "#60e0c0" | config | property |

### `rts-weapon`

Written `rts-weapon "<id>"`.

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `damage` | a number | 10 | config | property |
| `range` | a number | 6 | config | property |
| `cooldown` | a number | 1 | config | property |
| `building` | a number | 1 | config | property |

### `rts-type`

Written `rts-type "<id>"`.

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `prefab` | the id of a prefab | "" | config | property |
| `time` | a number | 10 | config | property |
| `text` | the id of a text | "" | config | property |
| `action` | text | "" | config | property |
| `costs` | a list of a child node | (empty) | config | one `cost` child node per item |
| `cost › resource` | the id of a rts-resource | "" | config | property, or argument 1 |
| `cost › amount` | a number | 0 | config | property, or argument 2 |
| `limit` | a whole number | -1 | config | property |

### `rts-ai`

Written `rts-ai "<id>"`.

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `think` | a number | 1 | config | property |
| `workers` | a whole number | 8 | config | property |
| `attack-at` | a whole number | 8 | config | property |
| `regroup` | a whole number | 3 | config | property |
| `defend` | a number | 18 | config | property |
| `builds` | a list of a child node | (empty) | config | one `build` child node per item |
| `build › type` | the id of a rts-type | "" | config | property, or argument 1 |
| `build › count` | a whole number | 1 | config | property |
| `build › workers` | a whole number | 0 | config | property |
| `trains` | a list of a child node | (empty) | config | one `train` child node per item |
| `train › type` | the id of a rts-type | "" | config | property, or argument 1 |

### `rts-settings`

Written `rts-settings "<id>"`.

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `fog-every` | a number | 0.25 | config | property |
| `repath` | a number | 0.5 | config | property |
| `acquire` | a number | 0.5 | config | property |
| `spacing` | a number | 0.4 | config | property |
| `placement` | a number | 1 | config | property |
| `slope` | an angle in degrees | 14 | config | property |
| `site-health` | a number | 0.1 | config | property |
| `next-node` | a number | 20 | config | property |

### `rts-controls`

Written `rts-controls "<id>"`.

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `select` | text | "select" | config | property |
| `order` | text | "order" | config | property |
| `add` | text | "add" | config | property |
| `queue` | text | "queue" | config | property |
| `group-set` | text | "group-set" | config | property |
| `groups` | a list of text | (empty) | config | child node |
| `attack-move` | text | "attack-move" | config | property |
| `stop` | text | "stop" | config | property |
| `hold` | text | "hold" | config | property |
| `cancel` | text | "cancel" | config | property |
| `click` | a number | 6 | config | property |
| `twice` | a number | 0.4 | config | property |
| `edge` | a number | 10 | config | property |

### `rts-view`

Written `rts-view "<id>"`.

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `ring` | a number | 0.18 | config | property |
| `selected-ring` | a number | 0.32 | config | property |
| `bar-width` | a number | 1.2 | config | property |
| `bar-height` | a number | 0.14 | config | property |
| `bar-back` | a colour written "#rrggbb" | "#201818" | config | property |
| `bar-good` | a colour written "#rrggbb" | "#50d060" | config | property |
| `bar-low` | a colour written "#rrggbb" | "#e04040" | config | property |
| `hostile` | a colour written "#rrggbb" | "#ff5050" | config | property |
| `explored` | a number | 0.45 | config | property |
| `unexplored` | a number | 0.85 | config | property |
| `fog-color` | a colour written "#rrggbb" | "#05060a" | config | property |
| `minimap` | a whole number | 180 | config | property |
| `tracer` | a colour written "#rrggbb" | "#fff0a0" | config | property |
| `tracer-time` | a number | 0.12 | config | property |
| `ghost-good` | a colour written "#rrggbb" | "#60ff80" | config | property |
| `ghost-bad` | a colour written "#rrggbb" | "#ff5050" | config | property |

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

### `terrain` (Terrain)

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `key` | text | "" | config | property |
| `size` | a number | 64 | config | property |
| `cells` | a whole number | 64 | config | property |
| `low` | a colour written "#rrggbb" | "#4b6b3a" | config | property |
| `high` | a colour written "#rrggbb" | "#9a8f6a" | config | property |

### `dungeon-map` (DungeonMap)

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `key` | text | "" | config | property |
| `cols` | a whole number | 40 | config | property |
| `rows` | a whole number | 30 | config | property |
| `cell` | a number | 2 | config | property |
| `wall-height` | a number | 3 | config | property |
| `floor` | a colour written "#rrggbb" | "#6d6a64" | config | property |
| `wall` | a colour written "#rrggbb" | "#3b3936" | config | property |
| `kit` | the id of a kit | "" | config | property |
| `seed` | a whole number | 0 | config | property |
| `ceiling` | #true or #false | #false | config | property |
| `nav-cell` | a number | 0.4 | config | property |

### `kit-piece` (KitPiece)

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `kit` | the id of a kit | "" | config | property, or argument 1 |
| `piece` | text | "door" | config | property, or argument 2 |

### `ground` (Ground)

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `key` | text | "" | config | property |
| `tiles` | a list of a child node | (empty) | config | one `tile` child node per item |
| `tile › class` | text | "" | config | property, or argument 1 |
| `tile › sprite` | text | "" | config | property |
| `tile › color` | a colour written "#rrggbb" or #null | #null | config | property |
| `outside` | a colour written "#rrggbb" | "#3a5e7a" | config | property |

### `sound-on` (SoundOn)

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `event` | text | "" | config | property, or argument 1 |
| `cue` | the id of a cue | "" | config | property |

### `sounds` (Sounds)

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `on` | a list of a child node | (empty) | config | one `on` child node per item |
| `on › event` | text | "" | config | property, or argument 1 |
| `on › cue` | the id of a cue | "" | config | property, or argument 2 |
| `on › field` | text | "" | config | property |
| `on › at` | text | "" | config | property |
| `loop` | a list of the id of a cue | (empty) | config | one `loop` child node per item |

### `echo-zone` (EchoZone)

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `echo` | the id of a echo | "" | config | property, or argument 1 |
| `size` | 3 numbers | 0 0 0 | config | child node |

### `nav-grid` (NavGrid)

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `size` | 2 numbers | 32 32 | config | child node |
| `cell` | a number | 0.5 | config | property |
| `radius` | a number | 0.3 | config | property |
| `climb` | a number | 0.3 | config | property |
| `height` | a number | 1.8 | config | property |
| `max-slope` | an angle in degrees | 40 | config | property |

### `nav-mesh` (NavMesh)

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `size` | 3 numbers | 16 4 16 | config | child node |
| `cell` | a number | 0.1 | config | property |
| `cell-height` | a number | 0.05 | config | property |
| `radius` | a number | 0.3 | config | property |
| `climb` | a number | 0.3 | config | property |
| `height` | a number | 1.8 | config | property |
| `max-slope` | an angle in degrees | 45 | config | property |

### `nav-agent` (NavAgent)

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `speed` | a number | 3 | config | property |
| `radius` | a number | 0.3 | config | property |
| `mode` | one of "path", "flow", "mesh" | "path" | config | property, or argument 1 |
| `arrive` | a number | 0.3 | config | property |
| `accel` | a number | 0 | config | property |
| `goal` | 3 numbers | 0 0 0 | state | child node |
| `moving` | #true or #false | #false | state | property |
| `arrived` | #true or #false | #false | state | property |
| `replan` | #true or #false | #false | state | property |
| `path` | a list of 3 numbers | (empty) | state | child node |
| `waypoint` | a whole number | 0 | state | property |
| `version` | a whole number | 0 | state | property |
| `wanted` | 3 numbers | 0 0 0 | state | child node |
| `velocity` | 3 numbers | 0 0 0 | state | child node |

### `nav-obstacle` (NavObstacle)

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `radius` | a number | 0.5 | config | property |
| `size` | 2 numbers | 0 0 | config | child node |

### `steering` (Steering)

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `weight` | a number | 1.5 | config | property |
| `range` | a number | 0.3 | config | property |
| `crowd` | #true or #false | #true | config | property |

### `brain` (Brain)

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `machine` | text | "" | config | property, or argument 1 |
| `state` | text | "" | state | property |
| `since` | a whole number | 0 | state | property |

### `behaviour` (Behaviour)

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `tree` | text | "" | config | property, or argument 1 |
| `leaf` | text | "" | state | property |
| `status` | one of "success", "failure", "running" | "success" | state | property |

### `sight` (Sight)

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `range` | a number | 12 | config | property |
| `fov` | an angle in degrees | 110 | config | property |
| `eye` | a number | 1.6 | config | property |
| `every` | a whole number | 3 | config | property |
| `team` | a whole number | 0 | config | property |
| `seen` | a list of an entity's name | (empty) | state | child node |

### `hearing` (Hearing)

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `range` | a number | 12 | config | property |
| `heard` | an entity's name | (none) | state | property |
| `heard-at` | 3 numbers | 0 0 0 | state | child node |
| `heard-tick` | a whole number | -1 | state | property |

### `noticeable` (Noticeable)

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `eye` | a number | 1 | config | property |
| `team` | a whole number | 0 | config | property |

### `health` (Health)

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `hp` | a number | 100 | config | property |
| `max` | a number | 100 | config | property |
| `linger` | a number | -1 | config | property |
| `dead` | #true or #false | #false | state | property |
| `left` | a number | 0 | state | property |
| `guard` | a number | 0 | state | property |

### `team` (Team)

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `name` | text | "" | config | property, or argument 1 |

### `armed` (Armed)

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `weapon` | the id of a weapon | "" | config | property |
| `eye` | a number | 1.5 | config | property |
| `ammo` | a whole number | -1 | state | property |
| `wait` | a number | 0 | state | property |
| `shots` | a whole number | 0 | state | property |

### `arsenal` (Arsenal)

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `weapons` | a list of the id of a weapon | (empty) | config | one `carries` child node per item, or argument 1 |
| `carried` | a list of text | (empty) | state | child node |
| `ammo` | a list of a whole number | (empty) | state | child node |
| `filled` | #true or #false | #false | state | property |

### `projectile` (Projectile)

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `life` | a number | 3 | config | property |
| `radius` | a number | 0 | config | property |
| `owner` | an entity's name | (none) | state | property |
| `weapon` | text | "" | state | property |
| `velocity` | 3 numbers | 0 0 0 | state | child node |
| `left` | a number | -1 | state | property |

### `collector` (Collector)

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `items` | a list of text | (empty) | state | child node |

### `pickup` (Pickup)

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `heal` | a number | 0 | config | property |
| `ammo` | a whole number | 0 | config | property |
| `item` | text | "" | config | property |
| `weapon` | the id of a weapon | "" | config | property |

### `zone` (Zone)

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `name` | text | "" | config | property, or argument 1 |
| `team` | text | "" | config | property |
| `once` | #true or #false | #false | config | property |
| `fired` | #true or #false | #false | state | property |

### `door` (Door)

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `locked-by` | text | "" | config | property |
| `lift` | a number | 2.5 | config | property |
| `time` | a number | 1 | config | property |
| `swing` | an angle in degrees | 0 | config | property |
| `hinge` | a number | -0.5 | config | property |
| `open` | #true or #false | #false | state | property |
| `amount` | a number | 0 | state | property |
| `base` | 3 numbers | 0 0 0 | state | child node |
| `base-rotation` | 3 angles in degrees | 0 0 0 | state | child node |
| `side` | a number | 1 | state | property |
| `placed` | #true or #false | #false | state | property |

### `spawner` (Spawner)

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `prefab` | the id of a prefab | "" | config | property |
| `count` | a whole number | 1 | config | property |
| `every` | a number | 1 | config | property |
| `active` | #true or #false | #true | config | property |
| `spread` | a number | 0 | config | property |
| `made` | a whole number | 0 | state | property |
| `wait` | a number | 0 | state | property |

### `world-label` (WorldLabel)

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `text` | the id of a text | "" | config | property |
| `height` | a number | 2 | config | property |
| `bar` | #true or #false | #false | config | property |
| `range` | a number | 20 | config | property |

### `waves` (Waves)

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `set` | text | "" | config | property |
| `active` | #true or #false | #true | config | property |
| `past-death` | #true or #false | #false | config | property |
| `wave` | a whole number | 0 | state | property |
| `phase` | one of "rest", "fight", "done", "stopped" | "rest" | state | property |
| `left` | a number | -1 | state | property |
| `queue` | a list of a child node | (empty) | state | child node |
| `queue › prefab` | text | "" | config | property |
| `queue › gate` | text | "" | config | property |
| `queue › wait` | a number | 0 | config | property |
| `sent` | a list of an entity's name | (empty) | state | child node |

### `wave-gate` (WaveGate)

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `name` | text | "" | config | property, or argument 1 |
| `inset` | a number | 0 | config | property |

### `effects` (Effects)

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `on` | a list of a child node | (empty) | config | one `on` child node per item |
| `on › event` | text | "" | config | property, or argument 1 |
| `on › effect` | the id of a effect | "" | config | property, or argument 2 |
| `on › field` | text | "" | config | property |
| `on › at` | text | "" | config | property |
| `always` | a list of the id of a effect | (empty) | config | one `always` child node per item |

### `rts-side` (RtsSide)

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `team` | text | "" | config | property, or argument 1 |
| `player` | a whole number | -1 | config | property |
| `color` | a colour written "#rrggbb" | "#4080ff" | config | property |
| `ai` | the id of a rts-ai | "" | config | property |
| `limit` | a whole number | 50 | config | property |
| `lose` | one of "buildings", "everything" | "buildings" | config | property |
| `stock` | a list of a child node | (empty) | config | one `stock` child node per item |
| `stock › resource` | the id of a rts-resource | "" | config | property, or argument 1 |
| `stock › amount` | a number | 0 | config | property, or argument 2 |
| `defeated` | #true or #false | #false | state | property |

### `rts-map` (RtsMap)

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `size` | 2 numbers | 128 128 | config | child node |
| `fog-cell` | a number | 2 | config | property |

### `rts-unit` (RtsUnit)

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `type` | the id of a rts-type | "" | config | property |
| `speed` | a number | 3 | config | property |
| `sight` | a number | 10 | config | property |
| `radius` | a number | 0.4 | config | property |
| `height` | a number | 1.6 | config | property |
| `orders` | a list of a child node | (empty) | state | child node |
| `orders › order` | one of "move", "attack-move", "attack", "gather", "build", "hold" | "move" | config | property |
| `orders › x` | a number | 0 | config | property |
| `orders › z` | a number | 0 | config | property |
| `orders › target` | an entity's name | (none) | state | property |
| `orders › type` | text | "" | config | property |
| `orders › speed` | a number | 0 | config | property |
| `busy` | one of "idle", "move", "chase", "fire", "gather", "build" | "idle" | state | property |
| `target` | an entity's name | (none) | state | property |
| `wait` | a number | 0 | state | property |
| `chase` | a number | 0 | state | property |
| `home` | 3 numbers | 0 0 0 | state | child node |
| `homed` | #true or #false | #false | state | property |
| `started` | #true or #false | #false | state | property |
| `settled` | #true or #false | #false | state | property |

### `rts-armed` (RtsArmed)

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `weapon` | the id of a rts-weapon | "" | config | property |
| `wait` | a number | 0 | state | property |
| `shots` | a whole number | 0 | state | property |
| `target` | an entity's name | (none) | state | property |

### `gatherer` (Gatherer)

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `rate` | a number | 4 | config | property |
| `carry` | a number | 10 | config | property |
| `reach` | a number | 0.8 | config | property |
| `resource` | text | "" | state | property |
| `held` | a number | 0 | state | property |
| `node` | an entity's name | (none) | state | property |
| `phase` | one of "to-node", "gather", "to-drop" | "to-node" | state | property |

### `builder` (Builder)

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `types` | a list of the id of a rts-type | (empty) | config | one `builds` child node per item |
| `rate` | a number | 1 | config | property |

### `resource-node` (ResourceNode)

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `resource` | the id of a rts-resource | "" | config | property, or argument 1 |
| `amount` | a number | 1000 | config | property |
| `radius` | a number | 1 | config | property |

### `drop-off` (DropOff)

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `resources` | a list of text | (empty) | config | child node |

### `rts-building` (RtsBuilding)

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `type` | the id of a rts-type | "" | config | property |
| `size` | 2 numbers | 4 4 | config | child node |
| `sight` | a number | 10 | config | property |
| `height` | a number | 3 | config | property |
| `progress` | a number | 1 | state | property |
| `done` | #true or #false | #true | state | property |
| `placed` | #true or #false | #false | state | property |

### `producer` (Producer)

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `types` | a list of the id of a rts-type | (empty) | config | one `trains` child node per item |
| `queue-limit` | a whole number | 5 | config | property |
| `queue` | a list of text | (empty) | state | child node |
| `progress` | a number | 0 | state | property |
| `rally` | 3 numbers | 0 0 0 | state | child node |
| `rallied` | #true or #false | #false | state | property |

### `rts-opponent` (RtsOpponent)

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `wait` | a number | 0 | state | property |
| `attacking` | #true or #false | #false | state | property |
| `next` | a whole number | 0 | state | property |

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

### `terrain`

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `seed` | a whole number or #null | #null | config | property |
| `size` | a number | 64 | config | property |
| `cells` | a whole number | 64 | config | property |
| `height` | a number | 6 | config | property |
| `feature` | a number | 24 | config | property |
| `octaves` | a whole number | 4 | config | property |
| `roughness` | a number | 0.5 | config | property |
| `flat` | a number | 0 | config | property |
| `at` | 3 numbers | 0 0 0 | config | child node |
| `colors` | a child node | (see fields) | config | child node |
| `colors › low` | a colour written "#rrggbb" | "#4b6b3a" | config | property |
| `colors › high` | a colour written "#rrggbb" | "#9a8f6a" | config | property |

### `scatter`

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `seed` | a whole number or #null | #null | config | property |
| `prefab` | the id of a prefab | "" | config | property |
| `density` | a number | 1 | config | property |
| `spacing` | a number | 2 | config | property |
| `radius` | a number | 20 | config | property |
| `clear` | a number | 0 | config | property |
| `max-slope` | an angle in degrees | 90 | config | property |
| `at` | 3 numbers | 0 0 0 | config | child node |
| `turn` | #true or #false | #true | config | property |

### `dungeon`

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `seed` | a whole number or #null | #null | config | property |
| `cols` | a whole number | 40 | config | property |
| `rows` | a whole number | 30 | config | property |
| `rooms` | a whole number | 8 | config | property |
| `min-size` | a whole number | 3 | config | property |
| `max-size` | a whole number | 8 | config | property |
| `caves` | a number | 0.15 | config | property |
| `round` | a number | 0.1 | config | property |
| `loops` | a number | 0.25 | config | property |
| `doors` | a number | 0.6 | config | property |
| `corridor-width` | a whole number | 1 | config | property |
| `spacing` | a whole number | 2 | config | property |
| `cell` | a number | 2 | config | property |
| `wall-height` | a number | 3 | config | property |
| `at` | 3 numbers | 0 0 0 | config | child node |
| `colors` | a child node | (see fields) | config | child node |
| `colors › floor` | a colour written "#rrggbb" | "#6d6a64" | config | property |
| `colors › wall` | a colour written "#rrggbb" | "#3b3936" | config | property |
| `map` | the path of a data file | (none) | config | property |
| `kit` | the id of a kit | "" | config | property |
| `door-prefab` | the id of a prefab | "kit-door" | config | property |
| `locked-prefab` | the id of a prefab | "kit-door-locked" | config | property |
| `ceiling` | #true or #false | #false | config | property |
| `nav-cell` | a number | 0.4 | config | property |
| `symbols` | a list of a child node | (empty) | config | one `symbol` child node per item |
| `symbol › kind` | text | "" | config | property, or argument 1 |
| `symbol › prefab` | the id of a prefab | "" | config | property |

### `terrain-map`

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `map` | the path of a data file | (none) | config | property |
| `cell` | a number | 2 | config | property |
| `height` | a number | 10 | config | property |
| `detail` | a whole number | 1 | config | property |
| `at` | 3 numbers | 0 0 0 | config | child node |
| `outside` | a colour written "#rrggbb" | "#3a5e7a" | config | property |
| `tiles` | a list of a child node | (empty) | config | one `tile` child node per item |
| `tile › class` | text | "" | config | property, or argument 1 |
| `tile › sprite` | text | "" | config | property |
| `tile › color` | a colour written "#rrggbb" or #null | #null | config | property |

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

### `sound-requested`

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `cue` | the id of a cue | "" | config | property |
| `entity` | an entity's name | (none) | state | property |

### `music-requested`

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `track` | text | "" | config | property |
| `fade` | a number | -1 | config | property |

### `intensity-requested`

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `intensity` | the id of a intensity | "" | config | property |
| `fade` | a number | -1 | config | property |

### `nav-arrived`

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `entity` | an entity's name | (none) | state | property |

### `nav-failed`

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `entity` | an entity's name | (none) | state | property |

### `spotted`

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `entity` | an entity's name | (none) | state | property |
| `target` | an entity's name | (none) | state | property |

### `lost`

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `entity` | an entity's name | (none) | state | property |
| `target` | an entity's name | (none) | state | property |

### `noise`

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `source` | an entity's name | (none) | state | property |
| `at` | 3 numbers | 0 0 0 | config | child node |
| `loudness` | a number | 10 | config | property |

### `heard`

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `entity` | an entity's name | (none) | state | property |
| `source` | an entity's name | (none) | state | property |

### `damaged`

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `entity` | an entity's name | (none) | state | property |
| `source` | an entity's name | (none) | state | property |
| `amount` | a number | 0 | config | property |
| `hp` | a number | 0 | config | property |

### `died`

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `entity` | an entity's name | (none) | state | property |
| `source` | an entity's name | (none) | state | property |

### `shot`

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `shooter` | an entity's name | (none) | state | property |
| `weapon` | text | "" | config | property |
| `target` | an entity's name | (none) | state | property |
| `point` | 3 numbers | 0 0 0 | config | child node |

### `picked-up`

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `entity` | an entity's name | (none) | state | property |
| `by` | an entity's name | (none) | state | property |
| `item` | text | "" | config | property |

### `zone-entered`

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `zone` | text | "" | config | property |
| `entity` | an entity's name | (none) | state | property |
| `by` | an entity's name | (none) | state | property |

### `door-opened`

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `door` | an entity's name | (none) | state | property |
| `by` | an entity's name | (none) | state | property |

### `door-locked`

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `door` | an entity's name | (none) | state | property |
| `by` | an entity's name | (none) | state | property |
| `item` | text | "" | config | property |

### `spawned`

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `spawner` | an entity's name | (none) | state | property |
| `entity` | an entity's name | (none) | state | property |

### `player-died`

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `entity` | an entity's name | (none) | state | property |

### `weapon-switched`

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `entity` | an entity's name | (none) | state | property |
| `weapon` | text | "" | config | property |

### `wave-started`

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `waves` | an entity's name | (none) | state | property |
| `wave` | a whole number | 0 | config | property |
| `of` | a whole number | 0 | config | property |

### `wave-cleared`

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `waves` | an entity's name | (none) | state | property |
| `wave` | a whole number | 0 | config | property |

### `waves-done`

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `waves` | an entity's name | (none) | state | property |

### `effect-requested`

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `effect` | text | "" | config | property |
| `entity` | an entity's name | (none) | state | property |
| `at` | 3 numbers | 0 0 0 | config | child node |

### `rts-ordered`

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `side` | text | "" | config | property |
| `units` | a whole number | 0 | config | property |
| `order` | text | "" | config | property |

### `site-placed`

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `entity` | an entity's name | (none) | state | property |
| `type` | text | "" | config | property |
| `side` | text | "" | config | property |

### `built`

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `entity` | an entity's name | (none) | state | property |
| `type` | text | "" | config | property |
| `side` | text | "" | config | property |

### `trained`

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `entity` | an entity's name | (none) | state | property |
| `type` | text | "" | config | property |
| `side` | text | "" | config | property |
| `building` | an entity's name | (none) | state | property |

### `deposited`

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `side` | text | "" | config | property |
| `resource` | text | "" | config | property |
| `amount` | a number | 0 | config | property |

### `rts-fired`

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `attacker` | an entity's name | (none) | state | property |
| `target` | an entity's name | (none) | state | property |

### `refused`

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `side` | text | "" | config | property |
| `reason` | one of "cost", "limit", "place", "type", "queue" | "cost" | config | property |

### `side-defeated`

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `side` | text | "" | config | property |

### `match-over`

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `winner` | text | "" | config | property |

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

### `play-sound`

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `cue` | the id of a cue | "" | config | property, or argument 1 |
| `entity` | an entity's name | (none) | state | property |

### `play-music`

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `track` | the id of a music | "" | config | property, or argument 1 |
| `fade` | a number | -1 | config | property |

### `stop-music`

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `fade` | a number | -1 | config | property |

### `music-intensity`

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `intensity` | the id of a intensity | "" | config | property, or argument 1 |
| `fade` | a number | -1 | config | property |

### `nav-goal`

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `entity` | an entity's name | (none) | state | property, or argument 1 |
| `prefab` | the id of a prefab | "" | config | property |
| `to` | an entity's name | (none) | state | property |
| `at` | 3 numbers or #null | #null | config | child node |

### `make-noise`

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `entity` | an entity's name | (none) | state | property, or argument 1 |
| `loudness` | a number | 10 | config | property |

### `open-door`

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `door` | an entity's name | (none) | state | property, or argument 1 |
| `by` | an entity's name | (none) | state | property |

### `damage`

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `entity` | an entity's name | (none) | state | property, or argument 1 |
| `amount` | a number | 10 | config | property |

### `spawn-effect`

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `effect` | the id of a effect | "" | config | property, or argument 1 |
| `entity` | an entity's name | (none) | state | property |
| `at` | 3 numbers | 0 0 0 | config | child node |
