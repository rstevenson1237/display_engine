// Small helpers the kit's systems share (docs/design/E14-strategy-kit.md section 2.3): sides and their stock, types,
// settings, edges and distances. Read-only except `pay` and `refund`.

import { Vector3 } from 'three';
import { createData, Transform, type Entity, type World } from '../../core/index.ts';
import { contentOf } from '../../content/index.ts';
import { Grounds, heightAt } from '../../procgen/gen/index.ts';
import { alive, Team } from '../../kit-common/sim/index.ts';
import {
  Producer, ResourceNode, RtsBuilding, RtsMap, RtsSettingsKind, RtsSide, RtsTypeKind, RtsUnit,
} from './components.ts';

const HAS_GROUND = new WeakMap<World, boolean>();

/** The height of generated terrain under a point, or undefined with no terrain (or no procgen plugin). */
export function groundAt(world: World, x: number, z: number): number | undefined {
  let has = HAS_GROUND.get(world);
  if (has === undefined) {
    has = contentOf(world).registry.resources.includes(Grounds);
    HAS_GROUND.set(world, has);
  }
  return has ? heightAt(world, x, z) : undefined;
}

const DEFAULT_SETTINGS = createData(RtsSettingsKind.schema);

/** The kit's settings: the `default` record, or the defaults. */
export function rtsSettings(world: World) {
  const content = contentOf(world).content;
  return content.has(RtsSettingsKind, 'default') ? content.get(RtsSettingsKind, 'default') : DEFAULT_SETTINGS;
}

/** The side's team an entity is on, or ''. */
export function sideOf(world: World, e: Entity): string {
  return world.get(e, Team)?.name ?? '';
}

/** The entity holding a team's `rts-side`, or 0. */
export function sideEntity(world: World, team: string): Entity {
  for (const e of world.query(RtsSide)) if (world.get(e, RtsSide)!.team === team) return e;
  return 0;
}

/** The team a command player controls, or ''. */
export function teamOfPlayer(world: World, player: number): string {
  for (const e of world.query(RtsSide)) {
    const s = world.get(e, RtsSide)!;
    if (s.player === player && player >= 0) return s.team;
  }
  return '';
}

/** A side's stock of a resource. */
export function stockOf(world: World, team: string, resource: string): number {
  const side = world.get(sideEntity(world, team), RtsSide);
  return side?.stock.find((s) => s.resource === resource)?.amount ?? 0;
}

/** A type's record, or undefined when the content has none. */
export function typeOf(world: World, type: string) {
  const content = contentOf(world).content;
  return content.has(RtsTypeKind, type) ? content.get(RtsTypeKind, type) : undefined;
}

/** True when the side can pay for the type. */
export function canAfford(world: World, team: string, type: string): boolean {
  const t = typeOf(world, type);
  if (t === undefined) return false;
  return t.costs.every((c) => stockOf(world, team, c.resource) >= c.amount);
}

/** Takes (or with `sign` -1 gives back) the type's costs from the side's stock. */
export function pay(world: World, team: string, type: string, sign = 1): void {
  const side = world.get(sideEntity(world, team), RtsSide);
  const t = typeOf(world, type);
  if (side === undefined || t === undefined) return;
  for (const c of t.costs) addStock(world, team, c.resource, -sign * c.amount);
}

/** Adds to a side's stock. */
export function addStock(world: World, team: string, resource: string, amount: number): void {
  const side = world.get(sideEntity(world, team), RtsSide);
  if (side === undefined) return;
  const row = side.stock.find((s) => s.resource === resource);
  if (row !== undefined) row.amount += amount;
  else side.stock.push({ resource, amount });
}

/** How much of the unit limit a type takes. */
export function limitOf(world: World, type: string): number {
  const t = typeOf(world, type);
  if (t === undefined) return 0;
  if (t.limit >= 0) return t.limit;
  const prefab = contentOf(world).content.prefab(t.prefab);
  return prefab !== undefined && 'RtsBuilding' in prefab.components ? 0 : 1;
}

/** The unit limit a side has used: its living units and what its producers have queued. */
export function usedLimit(world: World, team: string): number {
  let used = 0;
  for (const e of world.query(RtsUnit)) {
    if (sideOf(world, e) !== team || !alive(world, e)) continue;
    used += limitOf(world, world.get(e, RtsUnit)!.type) || 1;
  }
  for (const e of world.query(RtsBuilding)) {
    if (sideOf(world, e) !== team || !alive(world, e)) continue;
    const p = world.get(e, Producer);
    if (p !== undefined) for (const q of p.queue) used += limitOf(world, q);
  }
  return used;
}

/** The map, or undefined. */
export function mapOf(world: World): { x0: number; z0: number; x1: number; z1: number; cell: number } | undefined {
  const e = world.query(RtsMap).first();
  if (e === 0) return undefined;
  const m = world.get(e, RtsMap)!;
  const p = world.get(e, Transform)?.position ?? new Vector3();
  return { x0: p.x - m.size.x / 2, z0: p.z - m.size.y / 2, x1: p.x + m.size.x / 2, z1: p.z + m.size.y / 2, cell: m.fogCell };
}

/** Half the footprint of a building along x and z, turned in quarter turns with the entity. */
export function halfSize(world: World, e: Entity): { hx: number; hz: number } {
  const b = world.get(e, RtsBuilding)!;
  const q = world.get(e, Transform)!.rotation;
  const fx = 2 * (q.x * q.z + q.w * q.y), fz = 1 - 2 * (q.x * q.x + q.y * q.y);
  const swap = Math.abs(fx) > Math.abs(fz);
  return { hx: (swap ? b.size.y : b.size.x) / 2, hz: (swap ? b.size.x : b.size.y) / 2 };
}

/** The radius of a unit, a node or (as the circle round its footprint's shorter side) a building. */
export function radiusOf(world: World, e: Entity): number {
  const u = world.get(e, RtsUnit);
  if (u !== undefined) return u.radius;
  const n = world.get(e, ResourceNode);
  if (n !== undefined) return n.radius;
  if (world.has(e, RtsBuilding)) {
    const { hx, hz } = halfSize(world, e);
    return Math.min(hx, hz);
  }
  return 0;
}

/** Metres from a point to an entity's edge: its footprint box for a building, its radius for anything else. */
export function edgeDistance(world: World, x: number, z: number, e: Entity): number {
  const p = world.get(e, Transform)!.position;
  if (world.has(e, RtsBuilding)) {
    const { hx, hz } = halfSize(world, e);
    const dx = Math.max(0, Math.abs(x - p.x) - hx), dz = Math.max(0, Math.abs(z - p.z) - hz);
    return Math.sqrt(dx * dx + dz * dz);
  }
  const dx = x - p.x, dz = z - p.z;
  return Math.max(0, Math.sqrt(dx * dx + dz * dz) - radiusOf(world, e));
}

/** The point on (or just outside) an entity's edge nearest to (x, z), `margin` metres out. */
export function edgePoint(world: World, x: number, z: number, e: Entity, margin: number, out = new Vector3()): Vector3 {
  const p = world.get(e, Transform)!.position;
  if (world.has(e, RtsBuilding)) {
    const { hx, hz } = halfSize(world, e);
    const cx = Math.min(p.x + hx, Math.max(p.x - hx, x)), cz = Math.min(p.z + hz, Math.max(p.z - hz, z));
    let dx = x - cx, dz = z - cz;
    let d = Math.sqrt(dx * dx + dz * dz);
    if (d < 1e-6) {
      // Inside the box: out through the nearest side.
      const ex = hx - Math.abs(x - p.x), ez = hz - Math.abs(z - p.z);
      if (ex < ez) { dx = x >= p.x ? 1 : -1; dz = 0; out.set(p.x + dx * hx, 0, z); } else { dx = 0; dz = z >= p.z ? 1 : -1; out.set(x, 0, p.z + dz * hz); }
      d = 1;
      return out.set(out.x + dx * margin, 0, out.z + dz * margin);
    }
    return out.set(cx + (dx / d) * margin, 0, cz + (dz / d) * margin);
  }
  const dx = x - p.x, dz = z - p.z;
  const d = Math.sqrt(dx * dx + dz * dz);
  const r = radiusOf(world, e) + margin;
  if (d < 1e-6) return out.set(p.x + r, 0, p.z);
  return out.set(p.x + (dx / d) * r, 0, p.z + (dz / d) * r);
}
