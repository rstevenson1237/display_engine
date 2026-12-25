# E32: low-poly shapes and merged forms

- **Purpose:** How a greybox `shape` is made coarser, and how several shapes are merged into one drawing.
- **For:** Sessions that change `render/greybox.ts` or the `shape` component, and games that keep the greybox look as their style.
- **Status:** Built 2026-12-25 for [issue 52](https://github.com/rstevenson1237/display_engine/issues/52), which the wargame reported.

## 1. The problem

A round `shape` had a fixed number of sides, so a stone or a tree crown could only be a ball. A richer form had to be made of
child entities, each with a place in the scene that costs time every tick and frame. The wargame draws 700 soldiers and a few hundred
trees, and that was the main cost of its scene. It wrote its own component, loader and view to get round this.

The issue asked for a coarser shape, or for a way to register geometry. A coarser shape alone would leave the cost of the child entities, so this
phase does the first, and does the second as content.

## 2. Coarser shapes

Three additions to `shape`. A shape that uses none of them has the same asset keys and looks the same.

| Field | Meaning |
|---|---|
| `detail` | Sides of a sphere, capsule, cylinder or cone, 3 to 64. 0 is the usual number (12 for a capsule, 16 for the rest). For an `icosahedron`, how many times each of the 20 faces is split, 0 to 5. A number outside the limits is brought inside them |
| `shading` | `flat`, `smooth`, or `auto`: flat for a plain colour, smooth under an `art-surface`, as before |
| kind `icosahedron` | 20 equal faces, scaled so that it fills `size` and rests on the ground |

An `icosahedron` collides as a sphere does.

## 3. Forms

```kdl
shape-form "fir" {
    size 1.6 3 1.6
    part "cylinder" color="#6a4a2a" detail=5 { size 0.25 0.8 0.25; }
    part "cone" { at 0 0.6 0; size 1.6 2.4 1.6; }
}
prefab "fir" {
    shape "cone" form="fir" color="#2f6a3a" detail=7 batch=#true { size 1.6 3 1.6; }
}
```

- **Parts** are the same kinds as shapes. `at` is the middle of the part's base, and `turn` turns it about that point.
- **Size.** The form's `size` is the box its parts are written for, in metres. The shape's `size` stretches the form from there. The form's
  origin stays on the entity's origin, so a tree with a lopsided crown still stands on its trunk. Parts may reach outside the box.
- **Colliders** go by the shape's `kind` and `size`, never by its form. The simulation does not read forms.
- **Colour.** A part's colour is written into its vertices; a part without one takes the shape's. All forms share one material for each
  shading. Under an `art-surface`, the tile is drawn and part colours are not.
- **Palettes.** `recolor` compares a palette's keys with the drawn colour. For a form that colour comes from the vertices, so its material is
  marked (`VERTEX_KEYS`) and the swap runs after they are read. Other materials keep the old order.
- **Batches** need nothing new: entities with the same form, size and colour share one geometry and so one batch.
- **Editing.** The content hash is part of the geometry's key, so a form edited while the game runs is built again.
- **Mistakes.** `content:check` refuses a form without parts, a size of 0, and a shape that names no form. If a form is missing while the game
  runs, the shape's `kind` is drawn, with a warning.

## 4. Why a record and not a registered function

Shapes, sizes and colours are tuning, which belongs in KDL. A record is also checked before the game runs, reloads while it runs, and needs no code
in the game.

## 5. Tests

- `render/greybox.test.ts`: triangle counts and limits, the icosahedron's box, unchanged keys, merging, turning, colours, freeing, and content mistakes.
- `render/palette.test.ts`: the order of the swap for each sort of material.
- `npm run accept:forms`: the sandbox's `forms` level. 60 trees and 24 soldiers in two team colours draw in three batches (a stored picture),
  and the level leaves nothing behind.

## 6. What was built

Everything above, in `scene/components.ts`, `scene/kinds.ts`, `render/greybox.ts`, `render/palette.ts` and `physics/world.ts`.

## 7. Where it differs from the design

Nothing.

## 8. What was not done

- Parts cannot move apart. A form with a swinging arm still needs a child entity or a model.
- There is no roughness that makes each stone different. Turn, stretch and combine parts, or write several forms.
- The wargame's `facet` component was not replaced, and the saving was not measured in that game.
