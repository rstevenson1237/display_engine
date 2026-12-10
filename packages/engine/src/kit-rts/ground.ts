// Where the pointer meets the ground (docs/design/E14-strategy-kit.md section 3): the pointer's ray marched over the
// generated terrain's heights, so orders land on hills where the pointer shows them. With no terrain, the plane y = 0.

import { Plane, Ray, Vector3 } from 'three';
import { type Entity, Transform, type World } from '../core/index.ts';
import { type Engine } from '../render/index.ts';
import { groundAt, halfSize } from './sim/common.ts';
import { ResourceNode, RtsBuilding, RtsUnit } from './sim/components.ts';

const ray = new Ray();
const flat = new Plane(new Vector3(0, 1, 0), 0);
const p = new Vector3();

/** The ground point under a canvas point, or null when the ray misses the ground. */
export function groundPoint(engine: Engine, x: number, y: number, out = new Vector3()): Vector3 | null {
  engine.pointerRay(x, y, ray);
  const world = engine.world;
  const step = 0.5;
  let last = -Infinity;
  for (let t = 0; t < 400; t += step) {
    ray.at(t, p);
    const h = groundAt(world, p.x, p.z);
    if (h === undefined) {
      // Off the terrain (or none): the plane through its last height, else y = 0.
      flat.constant = last === -Infinity ? 0 : -last;
      return ray.intersectPlane(flat, out);
    }
    if (p.y <= h) {
      // Back up between the last two samples for a closer point.
      let lo = Math.max(0, t - step), hi = t;
      for (let k = 0; k < 8; k++) {
        const mid = (lo + hi) / 2;
        ray.at(mid, p);
        if (p.y <= (groundAt(world, p.x, p.z) ?? 0)) hi = mid; else lo = mid;
      }
      ray.at(hi, out);
      return out;
    }
    last = h;
  }
  return null;
}

/** Something under the pointer, for selection and orders. */
export interface Picked {
  entity: Entity;
  kind: 'unit' | 'building' | 'node';
}

const screen = new Vector3();
const at = new Vector3();

/** Where an entity is drawn (its blended root), or its sim position. */
export function drawnAt(engine: Engine, e: Entity, out: Vector3): Vector3 | null {
  const root = engine.views.rootOf(e);
  if (root !== undefined) return out.copy(root.position);
  const tr = engine.world.get(e, Transform);
  return tr === undefined ? null : out.copy(tr.position);
}

/**
 * The unit, building or resource node under a canvas point: a unit whose middle is within `pixels` of it on screen
 * (the nearest), else a building whose footprint holds the ground point, else a node within its radius. `include` can
 * leave things out (enemy units hidden in fog).
 */
export function pick(engine: Engine, x: number, y: number, include: (e: Entity) => boolean = () => true,
  pixels = 16): Picked | null {
  const world: World = engine.world;
  let best: Entity = 0, bestD = pixels * pixels;
  for (const e of world.query(RtsUnit)) {
    if (!include(e) || drawnAt(engine, e, at) === null) continue;
    at.y += world.get(e, RtsUnit)!.height / 2;
    engine.screenPoint(at, screen);
    if (screen.z < -1 || screen.z > 1) continue;
    const d = (screen.x - x) ** 2 + (screen.y - y) ** 2;
    if (d < bestD) { bestD = d; best = e; }
  }
  if (best !== 0) return { entity: best, kind: 'unit' };
  const g = groundPoint(engine, x, y, p);
  if (g === null) return null;
  for (const e of world.query(RtsBuilding, Transform)) {
    if (!include(e)) continue;
    const bp = world.get(e, Transform)!.position;
    const { hx, hz } = halfSize(world, e);
    if (Math.abs(g.x - bp.x) <= hx && Math.abs(g.z - bp.z) <= hz) return { entity: e, kind: 'building' };
  }
  for (const e of world.query(ResourceNode, Transform)) {
    const np = world.get(e, Transform)!.position;
    const r = world.get(e, ResourceNode)!.radius + 0.6;
    if ((g.x - np.x) ** 2 + (g.z - np.z) ** 2 <= r * r) return { entity: e, kind: 'node' };
  }
  return null;
}
