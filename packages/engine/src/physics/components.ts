// The physics components (docs/design/E5-physics-and-character.md section 2.1). Like `shape`, a collider's size is its
// bounding box standing on the entity's origin.

import { defineComponent, t } from '../core/index.ts';

const deg = (d: number): number => (d * Math.PI) / 180;

/** Makes the entity's colliders move. Without one, a `collider` is fixed. */
export const RigidBody = defineComponent('RigidBody', {
  type: t.oneOf('dynamic', 'kinematic', 'fixed'),
  /** Kilograms. 0 takes the mass from the collider's density. */
  mass: t.num(0),
  gravityScale: t.num(1),
  linearDamping: t.num(0),
  angularDamping: t.num(0.05),
  /** Continuous collision detection, for small fast bodies. */
  ccd: t.bool(false),
  lockRotation: t.bool(false),
  canSleep: t.bool(true),
  /** Metres a second. Written after each step; a system may set it. */
  velocity: t.vec3().state(),
  /** Radians a second about each axis. */
  spin: t.vec3().state(),
}, { args: ['type'] });

/** A solid or a sensor. `auto` takes the entity's greybox `shape`. */
export const Collider = defineComponent('Collider', {
  shape: t.oneOf('auto', 'box', 'sphere', 'capsule', 'cylinder', 'cone'),
  size: t.vec3(1, 1, 1),
  offset: t.vec3(),
  /** The collision layer. Empty: the default layer, which collides with everything. */
  layer: t.ref('physics-layer'),
  sensor: t.bool(false),
  friction: t.num(0.5),
  restitution: t.num(0),
  density: t.num(1),
  /** Raise `collision` events for this collider's contacts. */
  events: t.bool(false),
}, { args: ['shape'] });

/** A walking character: a capsule moved by the engine's mover (design note section 4). */
export const CharacterBody = defineComponent('CharacterBody', {
  radius: t.num(0.3),
  height: t.num(1.8),
  stepHeight: t.num(0.3),
  maxSlope: t.angle(deg(45)),
  jumpSpeed: t.num(5),
  gravityScale: t.num(1),
  /** How much of `move` applies in the air each tick: 0 none, 1 all. */
  airControl: t.num(1),
  /** Newtons on dynamic bodies the character walks into. */
  push: t.num(0),
  layer: t.ref('physics-layer'),
  /** The ground velocity wanted, metres a second. Game systems set it each tick. */
  move: t.vec3().state(),
  /** A jump request. The mover clears it. */
  jump: t.bool(false).state(),
  /** The velocity the character actually moved at last tick. */
  velocity: t.vec3().state(),
  grounded: t.bool(false).state(),
});

export const PHYSICS_COMPONENTS = [RigidBody, Collider, CharacterBody];
