// The nav module's components, kinds and events (docs/design/E10-navigation-and-ai.md sections 2.1 and 2.7).

import { defineComponent, defineEvent, defineKind, t } from '../core/index.ts';

const deg = (d: number): number => (d * Math.PI) / 180;

/** An area baked into a grid for `path` and `flow` agents, centred on the entity. */
export const NavGridArea = defineComponent('NavGrid', {
  /** Metres along x and z. */
  size: t.vec2(32, 32),
  cell: t.num(0.5),
  /** Agents keep this far from walls. */
  radius: t.num(0.3),
  /** A solid no higher than this above the ground does not block. */
  climb: t.num(0.3),
  /** A solid wholly higher than this above the ground does not block. */
  height: t.num(1.8),
  maxSlope: t.angle(deg(40)),
});

/** An area baked into a Recast mesh for `mesh` agents: a box centred on the entity, its bottom at the entity. */
export const NavMeshArea = defineComponent('NavMesh', {
  size: t.vec3(16, 4, 16),
  cell: t.num(0.1),
  cellHeight: t.num(0.05),
  radius: t.num(0.3),
  climb: t.num(0.3),
  height: t.num(1.8),
  maxSlope: t.angle(deg(45)),
});

/** Something that walks to a goal. Set goals with `setGoal`, never by writing `goal` alone. */
export const NavAgent = defineComponent('NavAgent', {
  /** Metres a second. */
  speed: t.num(3),
  radius: t.num(0.3),
  mode: t.oneOf('path', 'flow', 'mesh'),
  /** Stops within this many metres of the goal. */
  arrive: t.num(0.3),
  /** Metres a second per second toward the wanted velocity. 0: at once. */
  accel: t.num(0),
  goal: t.vec3().state(),
  moving: t.bool(false).state(),
  /** True once the agent stopped at its goal; false while moving or after a failed search. */
  arrived: t.bool(false).state(),
  replan: t.bool(false).state(),
  path: t.list(t.vec3()).state(),
  waypoint: t.int(0).state(),
  /** The grid's obstacle version the path was checked against. */
  version: t.int(0).state(),
  /** The velocity the path asks for, after steering. */
  wanted: t.vec3().state(),
  velocity: t.vec3().state(),
}, { args: ['mode'] });

/** Blocks the grid cells within `radius` of the entity, or its `size` box, while it stands there. */
export const NavObstacle = defineComponent('NavObstacle', {
  radius: t.num(0.5),
  /** Metres along x and z: above 0, blocks this box instead of the circle, turned with the entity in quarter turns (E14). */
  size: t.vec2(0, 0),
});

export const NavSettingsKind = defineKind('nav-settings', {
  /** The most path searches in one tick. The rest wait for the next. */
  plansPerTick: t.int(32),
  /** How many flow fields are kept. */
  flowFields: t.int(8),
});

/** An agent stopped at its goal. */
export const NavArrived = defineEvent('nav-arrived', { entity: t.entity() });

/** No path to an agent's goal, or only part of one. */
export const NavFailed = defineEvent('nav-failed', { entity: t.entity() });

export const NAV_COMPONENTS = [NavGridArea, NavMeshArea, NavAgent, NavObstacle];
export const NAV_EVENTS = [NavArrived, NavFailed];
export const NAV_KINDS = [NavSettingsKind];
