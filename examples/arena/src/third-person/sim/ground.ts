// Small helpers for the ground plane and for time. Headings are 0 along +z, as models face.

import { sameAtan2, sameHypot, Transform, wrapAngle, type Entity, type World } from 'display-engine/core';
import { CharacterBody } from 'display-engine/physics';

interface Point { readonly x: number; readonly y: number; readonly z: number }

/** The whole number of ticks nearest to a time in seconds. */
export const ticksOf = (world: World, seconds: number): number => Math.max(0, Math.round(seconds / world.dt));

/** The heading from one point to another. */
export const headingTo = (from: Point, to: Point): number => sameAtan2(to.x - from.x, to.z - from.z);

export const flatDistance = (a: Point, b: Point): number => sameHypot(b.x - a.x, b.z - a.z);

/** The heading an entity's Transform has. */
export function headingOf(world: World, e: Entity): number {
  const q = world.get(e, Transform)?.rotation;
  return q === undefined ? 0 : sameAtan2(2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y));
}

/** `from` turned towards `to` by `most` radians at most. */
export function turnTowards(from: number, to: number, most: number): number {
  const gap = wrapAngle(to - from);
  return Math.abs(gap) <= most ? to : wrapAngle(from + (gap > 0 ? most : -most));
}

export const radiusOf = (world: World, e: Entity): number => world.get(e, CharacterBody)?.radius ?? 0;
