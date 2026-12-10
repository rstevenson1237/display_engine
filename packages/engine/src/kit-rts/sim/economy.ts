// The economy (docs/design/E14-strategy-kit.md sections 2.4, 2.5 and 2.7): placing sites, building them, training
// units, gathering and depositing, and standing new things on the ground.

import { Vector3 } from 'three';
import { defineSystem, sameTan, Transform, type Entity, type World } from '../../core/index.ts';
import { contentOf } from '../../content/index.ts';
import { NavAgent, NavObstacle, navOf, NavRef, setGoal, stopAgent } from '../../nav/index.ts';
import { alive, Health, Team } from '../../kit-common/sim/index.ts';
import {
  Built, Builder, Deposited, RtsSide, DropOff, Gatherer, Producer, ResourceNode, RtsBuilding, RtsUnit, SitePlaced, Trained,
} from './components.ts';
import {
  addStock, canAfford, groundAt, edgeDistance, edgePoint, halfSize, limitOf, mapOf, pay, rtsSettings, sideEntity, sideOf, typeOf,
  usedLimit,
} from './common.ts';
import { giveOrder, popOrder, refuse } from './orders.ts';

/** Where a building would stand, or why it cannot. */
export type Placement = { ok: true; x: number; y: number; z: number } | { ok: false; reason: string };

/** The footprint a type's prefab declares, in metres, or undefined when the type is not a building. */
export function footprintOf(world: World, type: string): { x: number; z: number } | undefined {
  const t = typeOf(world, type);
  if (t === undefined) return undefined;
  const prefab = contentOf(world).content.prefab(t.prefab);
  const b = prefab?.components['RtsBuilding'] as { size?: [number, number] } | undefined;
  if (b === undefined) return undefined;
  const size = b.size ?? [4, 4];
  return { x: size[0], z: size[1] };
}

const MAX_RISE = 0.8;

/**
 * Whether a building of `type` may stand at (x, z), snapped to the `placement` step: inside the map, on ground no
 * steeper than `slope`, clear of other buildings, resource nodes and blocked nav cells. Read-only; the page's
 * placement ghost calls it too.
 */
export function canPlace(world: World, type: string, x: number, z: number): Placement {
  const size = footprintOf(world, type);
  if (size === undefined) return { ok: false, reason: 'type' };
  const s = rtsSettings(world);
  const step = s.placement > 0 ? s.placement : 1;
  // Snap so the footprint's corners land on the step.
  const offX = (size.x / 2) % step, offZ = (size.z / 2) % step;
  x = Math.round((x - offX) / step) * step + offX;
  z = Math.round((z - offZ) / step) * step + offZ;
  const hx = size.x / 2, hz = size.z / 2;
  const map = mapOf(world);
  if (map !== undefined && (x - hx < map.x0 || x + hx > map.x1 || z - hz < map.z0 || z + hz > map.z1)) {
    return { ok: false, reason: 'outside' };
  }
  const corners = [[x, z], [x - hx, z - hz], [x + hx, z - hz], [x - hx, z + hz], [x + hx, z + hz]];
  let lo = Infinity, hi = -Infinity, sum = 0;
  for (const [cx, cz] of corners) {
    const h = groundAt(world, cx!, cz!) ?? 0;
    lo = Math.min(lo, h); hi = Math.max(hi, h); sum += h;
  }
  if (hi - lo > MAX_RISE || hi - lo > sameTan(s.slope) * Math.min(size.x, size.z)) return { ok: false, reason: 'slope' };
  for (const e of world.query(RtsBuilding, Transform)) {
    if (!alive(world, e)) continue;
    const p = world.get(e, Transform)!.position;
    const o = halfSize(world, e);
    if (Math.abs(p.x - x) < hx + o.hx + 0.25 && Math.abs(p.z - z) < hz + o.hz + 0.25) return { ok: false, reason: 'building' };
  }
  for (const e of world.query(ResourceNode, Transform)) {
    const p = world.get(e, Transform)!.position;
    const r = world.get(e, ResourceNode)!.radius + 1;
    const dx = Math.max(0, Math.abs(p.x - x) - hx), dz = Math.max(0, Math.abs(p.z - z) - hz);
    if (dx * dx + dz * dz < r * r) return { ok: false, reason: 'resource' };
  }
  const nav = world.resource(NavRef).nav;
  if (nav !== undefined) {
    const grid = nav.gridAt(x, z);
    if (grid !== undefined) {
      const c = grid.cell;
      for (let gz = z - hz + c / 2; gz < z + hz; gz += c) {
        for (let gx = x - hx + c / 2; gx < x + hx; gx += c) {
          const i = grid.cellAt(gx, gz);
          if (i < 0 || grid.cost[i] === 0) return { ok: false, reason: 'blocked' };
        }
      }
    }
  }
  return { ok: true, x, y: sum / corners.length, z };
}

/**
 * Pays for a building, places its site and sends the side's builders that may build it there. Returns the site, or 0
 * (raising `refused`) when the type is unknown, the side cannot pay, or the spot is not free.
 */
export function placeBuilding(world: World, team: string, units: readonly Entity[], type: string, x: number, z: number,
  queue = false): Entity {
  const builders = [...new Set(units)].filter((e) => sideOf(world, e) === team && alive(world, e)
    && world.get(e, Builder)?.types.includes(type) === true);
  if (builders.length === 0 || footprintOf(world, type) === undefined) { refuse(world, team, 'type'); return 0; }
  if (!canAfford(world, team, type)) { refuse(world, team, 'cost'); return 0; }
  const spot = canPlace(world, type, x, z);
  if (!spot.ok) { refuse(world, team, 'place'); return 0; }
  pay(world, team, type);
  const t = typeOf(world, type)!;
  const health = contentOf(world).content.prefab(t.prefab)?.components['Health'] as { max?: number } | undefined;
  const max = health?.max ?? 100;
  const site = world.instantiate(t.prefab,
    Transform.with({ position: new Vector3(spot.x, spot.y, spot.z) }),
    Team.with({ name: team }),
    RtsBuilding.with({ type, progress: 0, done: false }),
    ...(health === undefined ? [] : [Health.with({ hp: Math.max(1, max * rtsSettings(world).siteHealth) })]));
  world.emit(SitePlaced, { entity: site, type, side: team });
  for (const e of builders) giveOrder(world, e, { order: 'build', x: spot.x, z: spot.z, target: site, type, speed: 0 }, queue);
  return site;
}

/** Queues a type at a producer if it offers it, the queue has room, the side can pay and its limit allows. */
export function train(world: World, building: Entity, type: string): boolean {
  const p = world.get(building, Producer);
  const team = sideOf(world, building);
  if (p === undefined || !alive(world, building) || world.get(building, RtsBuilding)?.done === false) return refuse(world, team, 'type');
  if (!p.types.includes(type) || typeOf(world, type) === undefined) return refuse(world, team, 'type');
  if (p.queue.length >= p.queueLimit) return refuse(world, team, 'queue');
  const side = world.get(sideEntity(world, team), RtsSide);
  if (side !== undefined && usedLimit(world, team) + limitOf(world, type) > side.limit) return refuse(world, team, 'limit');
  if (!canAfford(world, team, type)) return refuse(world, team, 'cost');
  pay(world, team, type);
  if (p.queue.length === 0) p.progress = 0;
  p.queue.push(type);
  return true;
}

/** Drops the last queued type and gives its cost back. */
export function cancelTraining(world: World, building: Entity): boolean {
  const p = world.get(building, Producer);
  if (p === undefined || p.queue.length === 0) return false;
  const type = p.queue.pop()!;
  pay(world, sideOf(world, building), type, -1);
  if (p.queue.length === 0) p.progress = 0;
  return true;
}

/** New units stand on the ground; new buildings stand on the ground and block their footprint. */
export const rtsSettleSystem = defineSystem({
  name: 'rts-settle',
  stage: 'before',
  run(world) {
    for (const e of world.query(RtsUnit, Transform)) {
      const u = world.get(e, RtsUnit)!;
      if (u.settled) continue;
      u.settled = true;
      const p = world.get(e, Transform)!.position;
      p.y = groundAt(world, p.x, p.z) ?? p.y;
    }
    for (const e of world.query(RtsBuilding, Transform)) {
      const b = world.get(e, RtsBuilding)!;
      if (b.placed) {
        // A building that died stops blocking the grid while its ruin lingers.
        if (!alive(world, e) && world.has(e, NavObstacle)) world.remove(e, NavObstacle);
        continue;
      }
      b.placed = true;
      const p = world.get(e, Transform)!.position;
      const { hx, hz } = halfSize(world, e);
      let sum = 0;
      for (const [x, z] of [[p.x, p.z], [p.x - hx, p.z - hz], [p.x + hx, p.z - hz], [p.x - hx, p.z + hz], [p.x + hx, p.z + hz]]) {
        sum += groundAt(world, x!, z!) ?? p.y;
      }
      p.y = sum / 5;
      if (!world.has(e, NavObstacle)) world.add(e, NavObstacle, { size: b.size.clone() });
    }
  },
});

const point = new Vector3();

/** Within reach of a thing's edge, or stopped as near as the grid allows. */
function reached(world: World, e: Entity, other: Entity, reach: number): boolean {
  const p = world.get(e, Transform)!.position;
  const d = edgeDistance(world, p.x, p.z, other);
  if (d <= reach) return true;
  const a = world.get(e, NavAgent);
  const cell = world.resource(NavRef).nav?.gridAt(p.x, p.z)?.cell ?? 1;
  return a !== undefined && !a.moving && !a.replan && d <= reach + cell * 1.5;
}

/** Walks a unit toward the edge of a thing unless it is already walking there. */
function approach(world: World, e: Entity, other: Entity, margin: number): void {
  const a = world.get(e, NavAgent);
  if (a === undefined) return;
  const p = world.get(e, Transform)!.position;
  edgePoint(world, p.x, p.z, other, margin, point);
  if (a.moving && Math.abs(a.goal.x - point.x) < 0.5 && Math.abs(a.goal.z - point.z) < 0.5) return;
  a.speed = world.get(e, RtsUnit)!.speed;
  setGoal(world, e, point);
}

/** The nearest finished drop-off of the side that takes the resource, or 0. */
function nearestDrop(world: World, team: string, resource: string, x: number, z: number): Entity {
  let best = 0, bestD = Infinity;
  for (const d of world.query(DropOff, Transform)) {
    if (sideOf(world, d) !== team || !alive(world, d) || world.get(d, RtsBuilding)?.done === false) continue;
    const takes = world.get(d, DropOff)!.resources;
    if (takes.length > 0 && !takes.includes(resource)) continue;
    const dist = edgeDistance(world, x, z, d);
    if (dist < bestD) { bestD = dist; best = d; }
  }
  return best;
}

/** The nearest node of a resource within `range` of (x, z), or 0. */
export function nearestNode(world: World, resource: string, x: number, z: number, range = Infinity): Entity {
  let best = 0, bestD = range;
  for (const n of world.query(ResourceNode, Transform)) {
    const node = world.get(n, ResourceNode)!;
    if (node.amount <= 0 || (resource !== '' && node.resource !== resource)) continue;
    const p = world.get(n, Transform)!.position;
    const d = Math.sqrt((p.x - x) * (p.x - x) + (p.z - z) * (p.z - z));
    if (d < bestD) { bestD = d; best = n; }
  }
  return best;
}

/** Gatherers fill at nodes, carry to the nearest drop-off of their side and deposit. */
export const rtsGatherSystem = defineSystem({
  name: 'rts-gather',
  stage: 'step',
  after: ['rts-combat'],
  before: ['nav-plan'],
  run(world, dt) {
    const settings = rtsSettings(world);
    for (const e of world.query(Gatherer, RtsUnit, Transform)) {
      const u = world.get(e, RtsUnit)!;
      const head = u.orders[0];
      if (head?.order !== 'gather' || !alive(world, e)) continue;
      const g = world.get(e, Gatherer)!;
      const team = sideOf(world, e);
      const p = world.get(e, Transform)!.position;
      if (!u.started) {
        u.started = true;
        g.node = head.target;
        g.phase = g.held >= g.carry - 1e-9 ? 'to-drop' : 'to-node';
        const np = world.get(head.target, Transform)?.position;
        if (np !== undefined) { head.x = np.x; head.z = np.z; }
      }
      // A spent node: the nearest of the same resource near it, or idle.
      if (g.phase !== 'to-drop' && (!world.isAlive(g.node) || (world.get(g.node, ResourceNode)?.amount ?? 0) <= 0)) {
        const resource = g.resource !== '' ? g.resource : '';
        const next = nearestNode(world, resource, head.x, head.z, settings.nextNode);
        if (next === 0) {
          if (g.held > 0) { g.phase = 'to-drop'; } else { popOrder(world, e); continue; }
        } else {
          g.node = next;
          head.target = next;
          const np = world.get(next, Transform)!.position;
          head.x = np.x; head.z = np.z;
        }
      }
      u.busy = 'gather';
      if (g.phase === 'to-node') {
        if (reached(world, e, g.node, g.reach)) {
          if (world.get(e, NavAgent)?.moving === true) stopAgent(world, e);
          g.phase = 'gather';
        } else {
          approach(world, e, g.node, g.reach * 0.5);
        }
      }
      if (g.phase === 'gather') {
        const node = world.get(g.node, ResourceNode)!;
        if (g.resource !== node.resource) { g.resource = node.resource; g.held = 0; }
        const take = Math.min(g.rate * dt, g.carry - g.held, node.amount);
        node.amount -= take;
        g.held += take;
        if (node.amount <= 1e-9) { node.amount = 0; world.despawn(g.node); }
        if (g.held >= g.carry - 1e-9 || node.amount <= 0) g.phase = 'to-drop';
      }
      if (g.phase === 'to-drop') {
        const drop = nearestDrop(world, team, g.resource, p.x, p.z);
        if (drop === 0) continue;
        if (reached(world, e, drop, g.reach)) {
          if (world.get(e, NavAgent)?.moving === true) stopAgent(world, e);
          if (g.held > 0) {
            addStock(world, team, g.resource, g.held);
            world.emit(Deposited, { side: team, resource: g.resource, amount: g.held });
          }
          g.held = 0;
          g.phase = 'to-node';
        } else {
          approach(world, e, drop, g.reach * 0.5);
        }
      }
    }
  },
});

/** Builders next to their site add progress and health; a finished site raises `built`. */
export const rtsBuildSystem = defineSystem({
  name: 'rts-build',
  stage: 'step',
  after: ['rts-gather'],
  before: ['nav-plan'],
  run(world, dt) {
    const siteHealth = rtsSettings(world).siteHealth;
    for (const e of world.query(Builder, RtsUnit, Transform)) {
      const u = world.get(e, RtsUnit)!;
      const head = u.orders[0];
      if (head?.order !== 'build' || !alive(world, e)) continue;
      const site = head.target;
      const b = world.get(site, RtsBuilding);
      if (b === undefined || b.done || !alive(world, site)) continue;
      u.started = true;
      if (!reached(world, e, site, u.radius + 0.6)) {
        u.busy = 'move';
        approach(world, e, site, u.radius + 0.3);
        continue;
      }
      if (world.get(e, NavAgent)?.moving === true) stopAgent(world, e);
      u.busy = 'build';
      const t = typeOf(world, b.type);
      const step = Math.min(1 - b.progress, (dt / Math.max(1e-6, t?.time ?? 10)) * world.get(e, Builder)!.rate);
      b.progress += step;
      const h = world.get(site, Health);
      if (h !== undefined) h.hp = Math.min(h.max, h.hp + h.max * (1 - siteHealth) * step);
      if (b.progress >= 1 - 1e-9) {
        b.progress = 1;
        b.done = true;
        world.emit(Built, { entity: site, type: b.type, side: sideOf(world, site) });
      }
    }
  },
});

/** Producers advance their head type; a finished unit appears at the building's edge and walks to the rally point. */
export const rtsProduceSystem = defineSystem({
  name: 'rts-produce',
  stage: 'step',
  before: ['nav-plan'],
  run(world, dt) {
    for (const e of world.query(Producer, Transform)) {
      const p = world.get(e, Producer)!;
      if (p.queue.length === 0 || !alive(world, e) || world.get(e, RtsBuilding)?.done === false) continue;
      const type = p.queue[0]!;
      const t = typeOf(world, type);
      if (t === undefined) { p.queue.shift(); continue; }
      p.progress += dt;
      if (p.progress < t.time - 1e-9) continue;
      p.queue.shift();
      p.progress = 0;
      const team = sideOf(world, e);
      const bp = world.get(e, Transform)!.position;
      const toward = p.rallied ? p.rally : point.set(bp.x, 0, bp.z + 100);
      const at = edgePoint(world, toward.x, toward.z, e, 0.8, new Vector3());
      at.y = groundAt(world, at.x, at.z) ?? bp.y;
      const orders = p.rallied ? [{ order: 'move' as const, x: p.rally.x, z: p.rally.z, target: 0, type: '', speed: 0 }] : [];
      const unit = world.instantiate(t.prefab, Transform.with({ position: at }), Team.with({ name: team }),
        ...(contentOf(world).content.prefab(t.prefab)?.components['RtsUnit'] === undefined ? [] : [RtsUnit.with({ orders })]));
      world.emit(Trained, { entity: unit, type, side: team, building: e });
    }
  },
});

/** For tests: makes nav bake now, so placement sees the grid. */
export function bakeNow(world: World): void {
  navOf(world).bake(world);
}
