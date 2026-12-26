// Content kinds and the level block that drawing reads (docs/design/E3-render-and-art.md sections 4.2 to 4.4).

import { defineKind, defineLevelBlock, t } from '../core/index.ts';
import { LIGHT_FIELDS } from '../theme/index.ts';

/** A model: written by `art:sync` from artgen's export, or by hand as a stand-in with no file yet. */
export const ModelKind = defineKind('model', {
  file: t.str(''),
  rigged: t.bool(false),
  height: t.num(1),
  bounds: t.struct({ min: t.vec3(-0.5, 0, -0.5), max: t.vec3(0.5, 1, 0.5) }),
  clips: t.list(t.struct({ state: t.str(), duration: t.num(1), loop: t.bool(true) }, { args: ['state'] }),
    { each: 'clip' }),
  lods: t.list(t.num()),
  /** How many variants the recipe is approved for (`vary.variants` in artgen's recipe bundle). 0: variant 0 only. */
  variants: t.int(0),
});

/** A sprite in an artgen pack, written by `art:sync`. Sizes are in pixels. */
export const SpriteKind = defineKind('sprite', {
  pack: t.ref('pack'),
  kind: t.str(''),
  states: t.list(t.str()),
  facings: t.int(1),
  size: t.vec2(32, 32),
  anchor: t.vec2(16, 32),
});

/** An artgen pack. Its files are at `<asset base>/<id>/pack.json`. Written by hand in the game's content. */
export const PackKind = defineKind('pack', {
  pixelsPerMetre: t.num(32),
  normals: t.bool(false),
});

/** A display profile, picked by `game.profile`. `internalHeight` 0 draws at full resolution. */
export const DisplayKind = defineKind('display', {
  internalHeight: t.int(0),
  maxPixelRatio: t.num(2),
  antialias: t.bool(false),
});

/** A quality preset. `shadowMapSize` 0 turns shadow maps off, `localShadows` rations lamp shadows. */
export const QualityKind = defineKind('quality', {
  resolutionScale: t.num(1),
  shadowMapSize: t.int(1024),
  drawDistance: t.num(80),
  /** How many point and spot lights that ask for shadows get them each frame, nearest the camera first. */
  localShadows: t.int(2),
  /** Pixels a side of a lamp's shadow map; a point light draws six. Smaller than the sun's, since lamps reach metres. */
  localShadowSize: t.int(256),
  /** Metres across the sun's shadow box, which follows the point the camera looks at (E16 design note 1.6). */
  shadowDistance: t.num(30),
  /** Lamp shadows are redrawn every this many frames, staggered between lamps. 1 redraws them every frame. */
  localShadowEvery: t.int(1),
});

/**
 * Colour by palette (E16 design note 1.2): a texel or material colour equal to a key draws as that key's colour in the
 * entity's row. Up to 8 keys and 8 rows; each row lists one colour per key.
 */
export const PaletteKind = defineKind('palette', {
  keys: t.list(t.color(), { each: 'key' }),
  rows: t.list(t.struct({ name: t.str(), colors: t.list(t.color()) }, { args: ['name', 'colors'] }),
    { each: 'row' }),
});

/**
 * Several greybox shapes merged into one, so that a whole tree or figure is one entity and one drawing (E32 design note
 * 3). A `shape` names it with `form=`. `size` is the box in metres that the parts are written for; a shape of another
 * size stretches the form to match.
 */
export const ShapeFormKind = defineKind('shape-form', {
  size: t.vec3(1, 1, 1),
  parts: t.list(t.struct({
    kind: t.oneOf('box', 'sphere', 'capsule', 'cylinder', 'cone', 'plane', 'icosahedron'),
    /** Where the middle of the part's base is. */
    at: t.vec3(),
    /** Turns the part about its base. */
    turn: t.rot(),
    size: t.vec3(1, 1, 1),
    /** The part's colour. Without one it takes the shape's. */
    color: t.maybe(t.color()),
    /** As a shape's `detail`. 0 takes the shape's, but for an icosahedron, where it means the plain 20 faces. */
    detail: t.int(0),
  }, { args: ['kind'] }), { each: 'part' }),
}, {
  check: (form) => [
    ...(form.parts.length === 0 ? ['a shape-form needs at least one part'] : []),
    ...(Math.min(form.size.x, form.size.y, form.size.z) <= 0 ? ['size must be above 0 on every axis'] : []),
  ],
});

/**
 * What a frame and a tick may cost (E16 design note 1.7). The record named after the level applies, else `default`.
 * The debug overlay shows the frame against it, and the checks hold every game to it.
 */
export const BudgetKind = defineKind('budget', {
  /** Draw calls a frame. */
  calls: t.int(400),
  triangles: t.int(500000),
  /** Textures alive on the graphics card. */
  textures: t.int(64),
  /** Milliseconds a tick may take on average. */
  tickMs: t.num(8),
  /** Milliseconds a frame may take on a real graphics card: the overlay's target, never checked here. */
  frameMs: t.num(16.7),
});

/**
 * What an asset must do, for the person who reviews it and for whoever makes it (docs/design/E26-review-page.md section 3). It is a kind of its
 * own because `art:sync` writes the `model` and `sprite` records again. The game never reads it.
 */
export const BriefKind = defineKind('brief', {
  /** The type of asset. */
  of: t.oneOf('model', 'sprite', 'picture', 'sound', 'tune'),
  /** The asset's id, when it differs from this record's. */
  asset: t.str(''),
  /** What a player must see or hear at a glance. */
  reads: t.str(''),
  /** Metres. 0: not said. */
  height: t.num(0),
  /** How tall the game usually draws it, on a screen 1080 pixels high. 0: not said. */
  pixels: t.int(0),
  /** The states it must have. */
  states: t.list(t.str()),
  /** The most triangles that a model may have. 0: not said. */
  triangles: t.int(0),
  /** The named places that a model must have, such as a hand for a sword. */
  sockets: t.list(t.str()),
  /** From how many sides a sprite is drawn, counting a mirrored side: 1, 4 or 8. 0: not said. */
  facings: t.int(0),
  /** The level whose light the review page starts with. */
  level: t.ref('level'),
});

/** Render settings. The engine layer has one record, `default`; a game record of the same id replaces it. */
export const RenderSettingsKind = defineKind('render-settings', {
  quality: t.ref('quality', 'medium'),
  snapDistance: t.num(2),
});

/** A level's light. The parts it leaves out come from the game's theme, unless `theme` is off (E25 design note 2). */
export const Environment = defineLevelBlock('environment', { ...LIGHT_FIELDS, theme: t.bool(true) });

export const SCENE_KINDS = [
  ModelKind, SpriteKind, PackKind, DisplayKind, QualityKind, RenderSettingsKind, PaletteKind, BudgetKind, BriefKind,
  ShapeFormKind,
];
