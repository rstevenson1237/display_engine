---
name: model-contract
description: What the code that makes a game's 3D models for display-engine must do and how the models fit with the rest of the engine, so you can write it for a game. Use when a game needs a 3D model, such as a character, a creature or a prop, made in code from a record and the theme.
---

# Contract: making a model

- **Version:** 1 (`MODEL_CONTRACT`).
- **What you write:** functions that each make one sort of 3D model, such as a guard or a crate, from its record and the game's theme.
- **What is fixed:** the shape of what a maker gives, the rules below and the tests. **What is yours:** everything else, such as the style, the
  fields of the record, and how you build a shape. If you see a better way than any you have met, take it.
- **You are done when** every check passes, the review page shows nothing that breaks a V rule, and a person has approved the result there.

## 1. What is already there

Import these. Do not write your own versions.

| From | You get |
|---|---|
| `display-engine/contracts/model` | The types `ModelMakers`, `MadeModel`, `ModelPart`, `Bone`, `Clip` and the others, and `defineModelMaker` |
| `display-engine/contracts/model/checks` | `modelChecks`, the tests |
| `display-engine/theme` | `themeColor()` for a record's colour fields, the `Look` type, and `shades(look, name)`: five shades of a colour, darkest first |
| `display-engine/core` | `defineKind` and `t` for the record, and `Random`, the seeded random numbers |

The reference pages for each are in the engine's `docs/reference/`.

## 2. What you hand over

**`models`**, a list of makers. Each has a kind of record, a version, and one function: `make(record, look)`.

```ts
const DummyKind = defineKind('dummy', { sack: themeColor('text'), wood: themeColor('muted'), height: t.num(1.7) });

export const models: ModelMakers = [
  defineModelMaker({ kind: DummyKind, version: 1, make: (record, look) => ({ parts, surfaces, bones, clips, sockets }) }),
];
```

- **The record** is written in KDL, one for each model. It holds what makes one model differ from another. Numbers for tuning belong there, not in code.
- **The look** holds the colours that the record names, the `line` colour and the shading of the game's theme. It is all that a maker may
  know of the theme.
- **The version** goes up when the same record and look give another result.

`make` gives a `MadeModel`:

| Part | Holds |
|---|---|
| `parts` | Positions, triangles, normals (flat without them), one colour or one for each vertex, a surface, and the bone that it follows or a `skin` of weights |
| `surfaces` | By name: how rough, how much of a metal, a colour that it glows with, and whether both sides show |
| `bones` | Name, parent and place. Places are in the model's own metres at rest, not from the parent, and no bone is turned at rest |
| `clips` | By state: length, whether it loops, and for each bone the times and values of its `turn` (quaternions) and `move` (metres from its place at rest) |
| `sockets` | By name: a place, and the bone that it follows |

List the makers in `content.config.ts` as `makers: models`, or `makers: [...models, ...others]`. That registers their kinds, and adds them to the config's `plugins` for a test that compiles content. `npm run art:sync` turns each into a `.glb` file and a `model` record, so a prefab draws it with `art-model "<id>"` and `animator` plays its states.

Each model needs a brief in KDL:

```kdl
brief "straw-dummy" of="model" height=1.7 triangles=700 pixels=260 reads="A sack on a post: the band to aim at shows, and so does its front" {
    states "idle" "hurt"
    sockets "head"
}
```

Run the checks in the game's own `npm test`. They try every record that the game has:

```ts
import { describe, it } from 'vitest';
import { modelChecks } from 'display-engine/contracts/model/checks';
import { content } from './content.gen.ts';
import { models } from './model.ts'; // your ModelMakers

describe('the models', () => {
  for (const c of modelChecks) it(`${c.rule} ${c.name}`, () => c.run({ makers: models, content }), 60_000);
});
```

Run `npm run content:build` first when a record, a brief or the theme changed.

## 3. What it must do

Each rule has a check with the same number.

### Whole

- **N1** There is at least one model, and each is whole: every number is finite, the sizes agree, and what a name points to is there.
- **N2** Each model has a brief that says how high it is (`height`, in metres), how many `triangles` it may have, and what it must show at a glance (`reads`). `states` and `sockets` are
  written when it needs any.

### The same every time

- **R1** The same record and look give the same model. A maker changes neither of them, and keeps nothing from one model to the next.
- **R2** Nothing depends on the clock, on `Math.random` or on the last digits of `Math.sin` and its like. The engine rounds places to a
  hundredth of a millimetre and colours to 16 bits, so those functions may be used.
- **R3** A maker gives plain data: numbers, texts, lists and plain objects. It has nothing on the graphics card, so nothing needs freeing.

### Colours

- **C1** Every colour comes from the look: a colour of the record, a shade of it from `shades`, the `line`, or a blend of these. In a look where all of
  them are one colour, the whole model is that colour.
- **C2** Every colour field of the record changes something in at least one of the game's models.

### The shape

- **M1** At rest it stands on the ground (y 0) with x 0 and z 0 inside it. Metres, y up.
- **M2** At rest it is as high as its brief says, within a tenth. That is from the ground to its highest point, a weapon or a hat included.
- **M3** It has no more triangles than its brief allows.
- **M4** Triangles run anticlockwise as seen from outside, and normals point to the same side. A sheet that is seen from behind, such as a cape, has a surface with
  `bothSides`.
- **M5** Every surface is used, and no two are alike. Each surface costs a draw call. Parts with one surface are drawn together, whatever their
  colours and bones.

### The states

- **A1** It has a clip for each state in its brief. `idle`, `walk` and `run` loop. `attack` and `hurt` play once and hold their end.
- **A2** Something moves in each clip, far enough to be seen.
- **A3** A clip that loops ends in the pose it began with.
- **A4** No clip carries it away from its place or puts it into the ground. The game moves the entity.

### Sockets

- **K1** It has each socket in its brief, on it or close to it. In a model with bones, a socket follows a bone.

### For the person who looks

No check can judge these. Look at the review page yourself, at the size of the game and as a silhouette, before you ask a person to.

- **V1** It faces +z.
- **V2** What the brief's `reads` says is clear at the brief's `pixels`, without leaning in.
- **V3** Its silhouette alone says what it is and which way it faces.
- **V4** Each state is clear from its poses alone. An attack shows that it is coming before it lands.
- **V5** No part comes loose, sinks into another or shows a hole while it moves.
- **V6** It belongs with the game's other models: the same amount of detail, the same sort of shapes.

## 4. How it fits with the rest

- **Drawing.** The engine writes the model's file, loads it, shares it between entities and frees it. `stand-in=<metres>` on `art-model` draws a far one as
  a flat picture.
- **The simulation** reads the clips' lengths from the `model` record. A melee swing lasts as long as the `attack` clip and a stagger as long as `hurt`,
  so a clip's length is part of how the game plays.
- **A blow lands** between `hit-from` and `hit-to` of the `melee-attack` record, as shares of the `attack` clip. Look up those of the attacks that the model will
  use, and have the weapon cross in front of it then. No check compares them.
- **Walking.** The game sets the speed. Feet slide unless a step of the `walk` clip covers the ground that the character covers in that time, so
  let the record say how many metres a second the clip is made for.
- **Sockets** are nodes called `socket_<name>` in the loaded model. `modelSocket` in `display-engine/sprites/three` finds one. A weapon that is part of the model still has its socket, at the grip.
- **Colliders** are not made from the model. A prefab has its own.

## 5. What it must never do

- Hold a colour, or a number that a designer may want to change, in code.
- Use a canvas, WebGL, a file or the network. The same function runs in Node and in the page.
- Look like a known character, a brand or a real person.
- Write an approval. Only a person approves.

## 6. Limits

- A game may show dozens at once. The game's `budget` record says how many draw calls and triangles a frame may take.
- There are no textures and no levels of detail in version 1. Colour goes on the vertices.
- A vertex follows four bones at most.

## 7. Facts that have cost time

These are facts about the engine and the web, not advice on how to model.

- A default for a `themeColor` field must be a menu colour, such as `accent` or `text`, because every theme has those. A record may also write `#rrggbb`.
- `shades(look, record.cloth)` takes the name that the record gives, not the value.
- `t.oneOf` has its first value as the default. A list's default is written `t.list(item, { value: [...] })`.
- A maker that gives the same list twice, such as a constant of its module, fails R1, because whoever gets the asset may change it. Give a new list each time.
- Kinds are shared with the engine, which already has `action`, `effect`, `sound`, `model`, `sprite` and others. The content check says when a name is taken.
- three.js geometries such as `CylinderGeometry` work in Node. A maker may take their numbers. It may not return the geometry itself.
- Their indexed shapes share vertices between faces, so give one colour to a face only after `toNonIndexed()`.
- Two bones that turn by the same angle add up: the child turns with its parent, and then by its own.
- Between two keys a turn goes the short way round, so half a turn or more needs a key in the middle.
- There are no surroundings to reflect, so a surface with `metal` near 1 looks almost black. About a third still looks like metal.
- When a state starts, the engine blends from the last one over 0.12 seconds.
