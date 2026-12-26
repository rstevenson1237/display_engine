# Content reference: content-demo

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

### `health` (Health)

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `hp` | a number | 100 | state | property |
| `max` | a number | 100 | config | property |

### `regen` (Regen)

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `rate` | a number | 1 | config | property |

### `banner` (Banner)

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `text` | the id of a text | "" | config | property, or argument 1 |

## Level blocks

None registered.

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

### `announced`

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `text` | text | "" | config | property |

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

### `announce`

| Name | Type | Default | Kind | Written as |
|---|---|---|---|---|
| `text` | the id of a text | "" | config | property, or argument 1 |
