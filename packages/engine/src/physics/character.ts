// The character body's mover (docs/design/E5-physics-and-character.md section 4): collide and slide on shape casts,
// with an explicit step up, a walkable-ground check that sees past step edges, and a snap down. It knows nothing of
// Rapier: the physics world hands it a caster.

import { Vector3 } from 'three';
import { sameCos, sameHypot, type DataOf } from '../core/index.ts';
import { type CharacterBody } from './components.ts';

export type CharacterData = DataOf<(typeof CharacterBody)['schema']>;

/** What a cast of the character's capsule hit. `distance` is how far the capsule went before touching. */
export interface CastHit {
  distance: number;
  /** The hit surface's outward normal, unit length. */
  normal: Vector3;
  /** The contact point on the hit surface. */
  point: Vector3;
  /** An opaque handle of the hit collider, for pushing. */
  collider: number;
  /** True when the hit collider belongs to a dynamic body. */
  dynamic: boolean;
}

/** The physics world's side of the mover. The capsule is `skin` thinner than the character's own. */
export interface CharacterCaster {
  /** Casts the capsule with its feet at `feet` along unit `dir` up to `length`. */
  cast(feet: Vector3, dir: Vector3, length: number): CastHit | null;
  /** A ray straight down from `origin` up to `length`: the surface height and its normal's y, or null. */
  down(origin: Vector3, length: number): { y: number; normalY: number } | null;
}

/** A push on a dynamic body the character walked into: an impulse along `dir`. */
export interface Push {
  collider: number;
  dir: Vector3;
  impulse: number;
}

export interface StepResult {
  /** The downward speed at landing, when the character came down onto walkable ground this tick. */
  landed: number | null;
  pushes: Push[];
}

const MAX_SLIDES = 4;
const EPSILON = 1e-6;
const DOWN = new Vector3(0, -1, 0);
const UP = new Vector3(0, 1, 0);

const scratch = {
  start: new Vector3(), plain: new Vector3(), stepped: new Vector3(), horizontal: new Vector3(), dir: new Vector3(),
  rest: new Vector3(), crease: new Vector3(), last: new Vector3(), normal: new Vector3(), probe: new Vector3(),
  outward: new Vector3(), vertical: new Vector3(),
};

/**
 * Runs one tick of a character: works out its velocity from `move`, `jump` and gravity, moves `feet` (in place) and
 * writes `velocity`, `grounded` and clears `jump` on `body`.
 */
export function stepCharacter(caster: CharacterCaster, body: CharacterData, feet: Vector3, gravity: number,
  skin: number, dt: number): StepResult {
  const s = scratch;
  const cosMax = sameCos(body.maxSlope);
  const pushes: Push[] = [];
  const wasGrounded = body.grounded;
  let grounded = body.grounded;

  // 1. Velocity.
  let vx: number, vz: number;
  if (grounded) {
    vx = body.move.x;
    vz = body.move.z;
  } else {
    const k = Math.min(1, Math.max(0, body.airControl));
    vx = body.velocity.x + (body.move.x - body.velocity.x) * k;
    vz = body.velocity.z + (body.move.z - body.velocity.z) * k;
  }
  let vy = grounded ? 0 : body.velocity.y;
  if (body.jump && grounded) {
    vy = body.jumpSpeed;
    grounded = false;
  }
  body.jump = false;
  vy += gravity * body.gravityScale * dt;

  /**
   * Ground under a cast hit that may be a step's edge: its height, when it is walkable. An edge counts only when it
   * touches the bottom of the capsule and the surface beyond it is no higher than the capsule's radius above the feet.
   */
  const walkable = (hit: CastHit, at: Vector3): number | null => {
    if (hit.normal.y >= cosMax) return hit.point.y;
    if (hit.point.y > at.y + body.radius) return null;
    s.outward.set(hit.point.x - at.x, 0, hit.point.z - at.z);
    if (s.outward.lengthSq() < EPSILON) return null;
    s.outward.normalize().multiplyScalar(skin);
    for (const side of [1, -1]) {
      s.probe.set(hit.point.x + s.outward.x * side, hit.point.y + 2.5 * skin, hit.point.z + s.outward.z * side);
      const ground = caster.down(s.probe, 5 * skin);
      if (ground !== null && ground.normalY >= cosMax && ground.y - at.y <= body.radius) return ground.y;
    }
    return null;
  };

  /** How far the capsule may go along `dir` before it is within `skin` of what it hit, measured along the normal. */
  const travel = (hit: CastHit, dir: Vector3): number => {
    const into = -dir.dot(hit.normal);
    return Math.max(0, hit.distance - skin / Math.max(into, 0.05));
  };

  /** How far to drop onto ground below: like `travel`, but it may lift the capsule back up to `skin` out of it. */
  const drop = (hit: CastHit): number => Math.max(-skin, hit.distance - skin / Math.max(hit.normal.y, 0.05));

  /** Casts `feet` along `delta`, sliding along what it hits. Moves `feet` in place and returns it. */
  const slide = (at: Vector3, delta: Vector3, onGround: boolean, push: boolean): Vector3 => {
    s.rest.copy(delta);
    let planes = 0;
    for (let i = 0; i < MAX_SLIDES; i++) {
      const length = s.rest.length();
      if (length < EPSILON) break;
      s.dir.copy(s.rest).divideScalar(length);
      const hit = caster.cast(at, s.dir, length + skin);
      if (hit === null || travel(hit, s.dir) >= length) {
        at.add(s.rest);
        break;
      }
      const go = travel(hit, s.dir);
      at.addScaledVector(s.dir, go);
      if (push && hit.dynamic && body.push > 0) {
        pushes.push({ collider: hit.collider, dir: s.dir.clone().setY(0).normalize(), impulse: body.push * dt });
      }
      s.normal.copy(hit.normal);
      // On the ground a surface too steep to walk is a wall: sliding along it never climbs.
      if (onGround && s.normal.y < cosMax && s.normal.y > -0.01) {
        s.normal.setY(0);
        if (s.normal.lengthSq() < EPSILON) break;
        s.normal.normalize();
      }
      s.rest.copy(s.dir).multiplyScalar(length - go);
      s.rest.addScaledVector(s.normal, -s.rest.dot(s.normal));
      if (planes > 0) {
        // Between two surfaces, follow their crease.
        s.crease.crossVectors(s.last, s.normal);
        const c2 = s.crease.lengthSq();
        if (c2 > 1e-8) s.rest.copy(s.crease).multiplyScalar(s.rest.dot(s.crease) / c2);
      }
      s.last.copy(s.normal);
      planes++;
    }
    return at;
  };

  // 2. Horizontal move.
  s.start.copy(feet);
  s.horizontal.set(vx * dt, 0, vz * dt);
  s.plain.copy(feet);
  slide(s.plain, s.horizontal, grounded, true);

  // 3. Step up: up, the same move, then down onto walkable ground no higher than a step.
  if (grounded && s.horizontal.lengthSq() > EPSILON * EPSILON) {
    const up = caster.cast(s.start, UP, body.stepHeight + skin);
    const rise = up === null ? body.stepHeight : Math.min(body.stepHeight, travel(up, UP));
    if (rise > EPSILON) {
      s.stepped.copy(s.start).setY(s.start.y + rise);
      slide(s.stepped, s.horizontal, true, false);
      const down = caster.cast(s.stepped, DOWN, rise + body.stepHeight + skin);
      if (down !== null) {
        const groundY = walkable(down, s.stepped);
        const plainGone = sameHypot(s.plain.x - s.start.x, s.plain.z - s.start.z);
        const steppedGone = sameHypot(s.stepped.x - s.start.x, s.stepped.z - s.start.z);
        if (groundY !== null && groundY - s.start.y <= body.stepHeight + skin && steppedGone > plainGone + 1e-4) {
          s.stepped.y -= drop(down);
          s.plain.copy(s.stepped);
        }
      }
    }
  }
  feet.copy(s.plain);

  // 4. Vertical move.
  let landedNow = false;
  const fall = vy * dt;
  if (fall < 0) {
    const hit = caster.cast(feet, DOWN, -fall + skin);
    if (hit !== null && drop(hit) < -fall && walkable(hit, feet) !== null) {
      feet.y -= drop(hit);
      landedNow = true;
    } else {
      slide(feet, s.vertical.set(0, fall, 0), false, false);
    }
  } else if (fall > 0) {
    const hit = caster.cast(feet, UP, fall + skin);
    if (hit !== null && travel(hit, UP) < fall) {
      feet.y += travel(hit, UP);
      vy = 0;
    } else {
      feet.y += fall;
    }
  }

  // 5. Snap down stairs and slopes, and check for ground just below.
  grounded = landedNow;
  if (!grounded && wasGrounded && vy <= 0) {
    const hit = caster.cast(feet, DOWN, body.stepHeight + skin);
    if (hit !== null && walkable(hit, feet) !== null) {
      feet.y -= drop(hit);
      grounded = true;
    }
  }
  if (!grounded && vy <= 0) {
    const hit = caster.cast(feet, DOWN, 2 * skin);
    if (hit !== null && drop(hit) <= skin && walkable(hit, feet) !== null) {
      feet.y -= drop(hit);
      grounded = true;
    }
  }

  // 6. Write back.
  const landed = grounded && !wasGrounded ? Math.max(0, -vy) : null;
  if (grounded) vy = 0;
  body.velocity.set((feet.x - s.start.x) / dt, vy, (feet.z - s.start.z) / dt);
  body.grounded = grounded;
  return { landed, pushes };
}
