// The target lock: whom a player may lock, which one a camera means, and what happens to a held lock.

import { Transform, wrapAngle, type Entity, type World } from 'display-engine/core';
import { alive, Health, hostile } from 'display-engine/kit-common/sim';
import { TpsPlayer } from './components.ts';
import { flatDistance, headingTo } from './ground.ts';

/** A held target is let go past this many times `lock-range` (rule L4). */
const KEEP = 1.5;

const distance = (world: World, a: Entity, b: Entity): number =>
  flatDistance(world.get(a, Transform)!.position, world.get(b, Transform)!.position);

const fits = (world: World, e: Entity, other: Entity): boolean =>
  alive(world, other) && hostile(world, e, other) && world.has(other, Transform);

/** The living hostiles within the player's lock range, and always the one it holds. */
function lockable(world: World, e: Entity): Entity[] {
  const p = world.get(e, TpsPlayer)!;
  return world.query(Health, Transform).entities()
    .filter((o) => fits(world, e, o) && (o === p.target || distance(world, e, o) <= p.lockRange));
}

/** The item with the lowest score, or 0 for none. The first wins a tie. */
function lowest(list: readonly Entity[], score: (e: Entity) => number): Entity {
  let best: Entity = 0, bestScore = Infinity;
  for (const e of list) {
    const s = score(e);
    if (s < bestScore) { best = e; bestScore = s; }
  }
  return best;
}

/** How far right of the camera's aim a target stands, in radians from -π to π. A camera at yaw 0 looks along -z. */
function rightOfAim(world: World, e: Entity, target: Entity, yaw: number): number {
  return wrapAngle(yaw + Math.PI - headingTo(world.get(e, Transform)!.position, world.get(target, Transform)!.position));
}

/** Lets go of a target that is gone, dead or too far, and passes a dead one's lock on. */
export function keepLock(world: World, e: Entity): void {
  const p = world.get(e, TpsPlayer)!;
  if (p.target === 0) return;
  if (!alive(world, p.target)) {
    p.target = 0;
    if (p.relock) p.target = lowest(lockable(world, e), (o) => distance(world, e, o));
  } else if (!fits(world, e, p.target) || distance(world, e, p.target) > p.lockRange * KEEP) {
    p.target = 0;
  }
}

/** One `tps-lock` command. */
export function changeLock(world: World, e: Entity, yaw: number, step: number): void {
  const p = world.get(e, TpsPlayer)!;
  if (p.target === 0) {
    // The angle decides. A whole lock range of distance counts as much as one radian, so of two targets close together
    // in the view the nearer is taken.
    p.target = lowest(lockable(world, e),
      (o) => Math.abs(rightOfAim(world, e, o, yaw)) + distance(world, e, o) / Math.max(p.lockRange, 1e-6));
    return;
  }
  if (step === 0) {
    p.target = 0;
    return;
  }
  // From left to right as the camera sees them; targets in one line keep entity order, so every one can be reached.
  const row = lockable(world, e).map((o) => ({ o, at: rightOfAim(world, e, o, yaw) }))
    .sort((a, b) => a.at - b.at || a.o - b.o);
  const i = row.findIndex((r) => r.o === p.target);
  p.target = row[(i + (step > 0 ? 1 : row.length - 1)) % row.length]!.o;
}
