// The simulation half of effects (docs/design/E16-effects-and-performance.md section 2): records that say what an
// effect looks like, the component that ties effects to an entity's events, and the action and event that ask for
// one. The sim never draws an effect, and nothing an effect does is game state.

import { type Vector3 } from 'three';
import { defineComponent, defineEvent, defineKind, t, type Plugin } from '../../core/index.ts';
import { defineAction } from '../../content/index.ts';

/**
 * A burst of particles moved in the vertex shader. Each burst sends `count` particles out along `direction` (in the
 * anchor's frame) within `spread` of it, at `speed` give or take `speed-spread`, from a ball of `radius`. A record
 * draws in one call, with room for `max` live particles.
 */
export const ParticlesKind = defineKind('particles', {
  count: t.int(16),
  max: t.int(1024),
  /** Seconds a particle lives, give or take `life-spread` (a share of it). */
  life: t.num(0.6),
  lifeSpread: t.num(0.25),
  speed: t.num(3),
  speedSpread: t.num(0.3),
  direction: t.vec3(0, 1, 0),
  spread: t.angle(Math.PI / 4),
  radius: t.num(0),
  /** Metres a second squared along y; negative falls. */
  gravity: t.num(-9.8),
  /** Metres across at birth and at death. */
  size: t.num(0.1),
  sizeEnd: t.num(0.02),
  color: t.color('#ffffff'),
  colorEnd: t.color('#ffffff'),
  opacity: t.num(1),
  blend: t.oneOf('add', 'normal'),
});

/**
 * An effect: particles, an artgen pack's effect sprite, or both, at an anchor of the entity (a node of its model, a
 * named anchor of its sprite, or its origin when empty or missing) moved by `offset` in the anchor's frame. `loop`
 * keeps a sprite playing while its entity lives; `every` repeats the particles every so many seconds (0: once).
 */
export const EffectKind = defineKind('effect', {
  particles: t.ref('particles', ''),
  sprite: t.ref('sprite', ''),
  anchor: t.str(''),
  offset: t.vec3(),
  loop: t.bool(false),
  every: t.num(0),
  /** Sprite effects only: a multiple of the sprite's size. */
  scale: t.num(1),
});

/**
 * Plays `effect` when an event named `event` names this entity, in its entity field `field` (any entity field when
 * empty), at the entity's anchor, or at the event's point field `at` when set (a shot's `point`). Plays each `always`
 * effect while the entity lives.
 */
export const Effects = defineComponent('Effects', {
  on: t.list(t.struct({ event: t.str(), effect: t.ref('effect'), field: t.str(''), at: t.str('') },
    { args: ['event', 'effect'] }), { each: 'on' }),
  always: t.list(t.ref('effect'), { each: 'always' }),
});

/** A rule or a system asks for an effect at an entity's anchor, or at `at` when the entity is 0. */
export const EffectRequested = defineEvent('effect-requested', { effect: t.str(), entity: t.entity(), at: t.vec3() });

export const SpawnEffect = defineAction('spawn-effect', { effect: t.ref('effect'), entity: t.entity(), at: t.vec3() },
  (world, data, context) => {
    const name = data['entity'] as string;
    world.emit(EffectRequested, {
      effect: data['effect'] as string, entity: name === '' ? 0 : context.entity(name), at: (data['at'] as Vector3).clone(),
    });
  }, { args: ['effect'] });

/** The simulation parts: what content checking and sims need. */
export const effectsContent: Plugin = {
  name: 'effects',
  components: [Effects],
  kinds: [ParticlesKind, EffectKind],
  events: [EffectRequested],
  actions: [SpawnEffect],
};
