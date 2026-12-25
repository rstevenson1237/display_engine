// The data side of drawing (docs/design/E3-render-and-art.md section 4.1). These are simulation components: content
// checks them in Node and game systems set them. The render and artgen modules read them to draw.

import { defineComponent, t, type Entity, type World } from '../core/index.ts';

/** A greybox shape. `size` is its bounding box in metres; it stands on the entity's origin, a plane lies at y = 0. */
export const Shape = defineComponent('Shape', {
  kind: t.oneOf('box', 'sphere', 'capsule', 'cylinder', 'cone', 'plane', 'icosahedron'),
  size: t.vec3(1, 1, 1),
  /**
   * How finely a round shape is cut (E32 design note 2). A sphere, capsule, cylinder or cone has this many sides, 3 to 64;
   * 0 is its usual number. An `icosahedron` has its 20 faces split this many times, 0 to 5. Other kinds ignore it.
   */
  detail: t.int(0),
  /** `flat` shows each face, `smooth` hides them. `auto` is flat for a plain colour and smooth under an `art-surface`. */
  shading: t.oneOf('auto', 'flat', 'smooth'),
  /** A `shape-form` to draw in place of `kind`, scaled to `size`. Colliders still go by `kind` (E32 design note 3). */
  form: t.ref('shape-form'),
  color: t.color('#a0a0a0'),
  castShadow: t.bool(true),
  receiveShadow: t.bool(true),
  /** Drawn in one instanced batch with every other batched shape of its size and colour (E16 design note 1.1). */
  batch: t.bool(false),
}, { args: ['kind'] });

/**
 * Draws a model from the `model` kind. Its clip follows `Animator`. `bake="load"` generates the model from its artgen
 * recipe while the level loads instead of reading the exported file (E7 design note 9, artgen generation design 7.1).
 * `vary` picks a variant from the entity's seed; each `param` overrides an `open` parameter of the recipe. The sim never
 * reads any of these: collider sizes and speeds stay in the content (artgen generation design 7.2).
 */
export const ArtModel = defineComponent('ArtModel', {
  model: t.ref('model'),
  scale: t.num(1),
  bake: t.oneOf('build', 'load'),
  vary: t.bool(false),
  params: t.list(t.struct({ name: t.str(), value: t.num() }, { args: ['name', 'value'] }), { each: 'param' }),
  /** A static model drawn in instanced batches, one per mesh of the file (E16 design note 1.1). Rigged models ignore it. */
  batch: t.bool(false),
  /**
   * Past this many metres from the camera (times `scale`) the model draws as a billboard baked from it, in one batch
   * with every other distant entity of the model (E16 design note 1.5). 0 never.
   */
  standIn: t.num(0),
  /** Pixels a side of each of the stand-in's eight baked headings. The first entity of a model to need one decides. */
  standInSize: t.int(64),
}, { args: ['model'] });

/** A billboard sprite from the `sprite` kind. Facing comes from the entity's yaw and the camera. */
export const ArtSprite = defineComponent('ArtSprite', {
  sprite: t.ref('sprite'),
  lit: t.bool(false),
  variant: t.int(0),
}, { args: ['sprite'] });

/** A repeating tile on the entity's `Shape`, one tile per `tileSize` metres. */
export const ArtSurface = defineComponent('ArtSurface', {
  tile: t.ref('sprite'),
  tileSize: t.num(1),
}, { args: ['tile'] });

/** The animation state and the tick it began. Views compute clip time from ticks, never from a clock. */
export const Animator = defineComponent('Animator', {
  state: t.str('idle').state(),
  since: t.int(0).state(),
  rate: t.num(1).state(),
});

/** A light at the entity. Spot and directional lights point along the entity's +z. `range` 0 means no limit. */
export const Light = defineComponent('Light', {
  kind: t.oneOf('point', 'spot', 'directional'),
  color: t.color('#ffffff'),
  intensity: t.num(1),
  range: t.num(0),
  decay: t.num(2),
  angle: t.angle(Math.PI / 6),
  castShadow: t.bool(false),
}, { args: ['kind'] });

/**
 * Draws the entity's shape or model with a palette's row in place of its key colours (E16 design note 1.2). An empty
 * `row` takes the entity's team name, which kit-common sets.
 */
export const Recolor = defineComponent('Recolor', {
  palette: t.ref('palette'),
  row: t.str('').state(),
}, { args: ['palette'] });

/** The entity keeps its views, but they are not drawn. */
export const Hidden = defineComponent('Hidden', {});

/** Sets an entity's animation state. `since` changes only when the state does, so the clip is not restarted. */
export function setAnimation(world: World, e: Entity, state: string): void {
  const animator = world.get(e, Animator);
  if (animator === undefined || animator.state === state) return;
  animator.state = state;
  animator.since = world.tick;
}

export const SCENE_COMPONENTS = [Shape, ArtModel, ArtSprite, ArtSurface, Animator, Light, Recolor, Hidden];
