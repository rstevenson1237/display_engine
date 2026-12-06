// Physics content kinds and events (docs/design/E5-physics-and-character.md sections 2.2 and 2.3).

import { defineEvent, defineKind, t, type Plugin } from '../core/index.ts';
import { PHYSICS_COMPONENTS } from './components.ts';

/** Physics settings. Optional: with no `default` record the defaults apply. */
export const PhysicsSettingsKind = defineKind('physics-settings', {
  gravity: t.vec3(0, -9.81, 0),
  /** The gap in metres a character keeps from surfaces. */
  skin: t.num(0.02),
  solverIterations: t.int(4),
});

/** A collision layer. Two colliders touch unless either one's layer ignores the other's. */
export const PhysicsLayerKind = defineKind('physics-layer', {
  ignores: t.list(t.ref('physics-layer')),
});

/** Two solid colliders began or stopped touching, and either has `events`. `a` is below `b`. */
export const Collision = defineEvent('collision', { a: t.entity(), b: t.entity(), started: t.bool() });

/** Something entered or left a sensor. */
export const Trigger = defineEvent('trigger', { sensor: t.entity(), other: t.entity(), entered: t.bool() });

/** A character body touched walkable ground after being in the air. `speed` is its downward speed at impact. */
export const Landed = defineEvent('landed', { entity: t.entity(), speed: t.num() });

export const PHYSICS_KINDS = [PhysicsSettingsKind, PhysicsLayerKind];
export const PHYSICS_EVENTS = [Collision, Trigger, Landed];

/** The physics kinds and components with no Rapier, for content configs. `physicsPlugin()` is the whole module. */
export const physicsContent: Plugin = {
  name: 'physics',
  components: PHYSICS_COMPONENTS,
  kinds: PHYSICS_KINDS,
  events: PHYSICS_EVENTS,
};
