// The computer opponent (docs/design/E14-strategy-kit.md section 2.8): every `think` seconds a side with an `rts-ai`
// record gathers, trains workers, builds, trains its army, defends and attacks, through the same functions player
// commands call. It knows where enemy buildings are without scouting.

import { defineSystem, sameCos, sameSin, Transform, type Entity, type World } from '../../core/index.ts';
import { contentOf } from '../../content/index.ts';
import { alive } from '../../kit-common/sim/index.ts';
import {
  Builder, Gatherer, Producer, RtsAiKind, RtsArmed, RtsBuilding, RtsSide, RtsUnit, DropOff,
} from './components.ts';
import { canAfford, mapOf, sideOf, typeOf } from './common.ts';
import { canPlace, footprintOf, nearestNode, placeBuilding, train } from './economy.ts';
import { giveOrder, orderUnits } from './orders.ts';

interface Forces {
  workers: Entity[];
  army: Entity[];
  buildings: Entity[];
  main: Entity;
}

function forcesOf(world: World, team: string): Forces {
  const f: Forces = { workers: [], army: [], buildings: [], main: 0 };
  for (const e of world.query(RtsUnit)) {
    if (sideOf(world, e) !== team || !alive(world, e)) continue;
    if (world.has(e, Gatherer)) f.workers.push(e);
    else if (world.has(e, RtsArmed)) f.army.push(e);
  }
  for (const e of world.query(RtsBuilding)) {
    if (sideOf(world, e) !== team || !alive(world, e)) continue;
    f.buildings.push(e);
    if (f.main === 0 && world.has(e, DropOff) && world.get(e, RtsBuilding)!.done) f.main = e;
  }
  if (f.main === 0) f.main = f.buildings[0] ?? 0;
  return f;
}

const idle = (world: World, e: Entity): boolean => {
  const u = world.get(e, RtsUnit)!;
  return u.orders.length === 0 && u.busy === 'idle';
};

const pos = (world: World, e: Entity) => world.get(e, Transform)!.position;

/** The type a producer offers whose prefab gathers, or ''. */
function workerType(world: World, producer: Entity): string {
  const content = contentOf(world).content;
  for (const type of world.get(producer, Producer)!.types) {
    const t = typeOf(world, type);
    if (t !== undefined && content.prefab(t.prefab)?.components['Gatherer'] !== undefined) return type;
  }
  return '';
}

/** The first free spot on rings round a point, nearest the map's centre first within each ring. */
function findSpot(world: World, type: string, x: number, z: number): { x: number; z: number } | undefined {
  const size = footprintOf(world, type);
  if (size === undefined) return undefined;
  const map = mapOf(world);
  const mx = map === undefined ? 0 : (map.x0 + map.x1) / 2, mz = map === undefined ? 0 : (map.z0 + map.z1) / 2;
  const first = Math.max(size.x, size.z) + 3;
  for (let r = first; r <= first + 30; r += 3) {
    const spots: { x: number; z: number; d: number }[] = [];
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2;
      const sx = x + sameSin(a) * r, sz = z + sameCos(a) * r;
      spots.push({ x: sx, z: sz, d: (sx - mx) * (sx - mx) + (sz - mz) * (sz - mz) });
    }
    spots.sort((a, b) => a.d - b.d);
    for (const s of spots) {
      const p = canPlace(world, type, s.x, s.z);
      if (p.ok) return { x: p.x, z: p.z };
    }
  }
  return undefined;
}

/** The nearest living enemy building to a point, or else the nearest enemy unit, or 0. */
function nearestEnemy(world: World, team: string, x: number, z: number): Entity {
  let best = 0, bestD = Infinity;
  for (const pass of [RtsBuilding, RtsUnit]) {
    for (const e of world.query(pass, Transform)) {
      const side = sideOf(world, e);
      if (side === team || side === '' || !alive(world, e)) continue;
      const p = pos(world, e);
      const d = (p.x - x) * (p.x - x) + (p.z - z) * (p.z - z);
      if (d < bestD) { bestD = d; best = e; }
    }
    if (best !== 0) return best;
  }
  return 0;
}

/** One decision round for a computer side. */
export function aiThink(world: World, sideEntity: Entity): void {
  const side = world.get(sideEntity, RtsSide)!;
  const content = contentOf(world).content;
  if (side.ai === '' || !content.has(RtsAiKind, side.ai)) return;
  const ai = content.get(RtsAiKind, side.ai);
  const team = side.team;
  const f = forcesOf(world, team);
  const home = f.main !== 0 ? pos(world, f.main) : f.army[0] !== undefined ? pos(world, f.army[0]) : undefined;

  // 1. Idle gatherers go back to work.
  for (const e of f.workers) {
    if (!idle(world, e)) continue;
    const p = home ?? pos(world, e);
    const node = nearestNode(world, '', p.x, p.z);
    if (node !== 0) orderUnits(world, team, [e], { order: 'gather', target: node });
  }

  const producers = f.buildings.filter((e) => world.has(e, Producer) && world.get(e, RtsBuilding)!.done);

  // 2. Workers.
  if (f.workers.length < ai.workers) {
    for (const b of producers) {
      const type = workerType(world, b);
      if (type !== '' && world.get(b, Producer)!.queue.length === 0 && canAfford(world, team, type)) { train(world, b, type); break; }
    }
  }

  // 3. Buildings; and sites whose builders died get a new one.
  const building = new Set<Entity>();
  for (const e of f.workers) {
    const head = world.get(e, RtsUnit)!.orders[0];
    if (head?.order === 'build') building.add(head.target);
  }
  for (const site of f.buildings) {
    if (world.get(site, RtsBuilding)!.done || building.has(site)) continue;
    const worker = f.workers.find((e) => world.get(e, RtsUnit)!.orders[0]?.order !== 'build');
    if (worker === undefined) break;
    const sp = pos(world, site);
    giveOrder(world, worker, { order: 'build', x: sp.x, z: sp.z, target: site, type: world.get(site, RtsBuilding)!.type, speed: 0 }, false);
    building.add(site);
  }
  for (const line of ai.builds) {
    if (f.workers.length < line.workers || home === undefined) continue;
    const have = f.buildings.filter((e) => world.get(e, RtsBuilding)!.type === line.type).length;
    if (have >= line.count) continue;
    if (!canAfford(world, team, line.type)) break;
    const worker = f.workers.find((e) => world.get(e, RtsUnit)!.orders[0]?.order !== 'build'
      && world.get(e, Builder)?.types.includes(line.type) === true);
    if (worker === undefined) break;
    const spot = findSpot(world, line.type, home.x, home.z);
    if (spot === undefined) break;
    const site = placeBuilding(world, team, [worker], line.type, spot.x, spot.z);
    if (site !== 0) {
      const node = nearestNode(world, '', home.x, home.z);
      if (node !== 0) orderUnits(world, team, [worker], { order: 'gather', target: node, queue: true });
    }
    break;
  }

  // 4. The army.
  if (ai.trains.length > 0) {
    for (const b of producers) {
      const p = world.get(b, Producer)!;
      if (p.queue.length > 0) continue;
      for (let k = 0; k < ai.trains.length; k++) {
        const type = ai.trains[(side.next + k) % ai.trains.length]!.type;
        if (!p.types.includes(type)) continue;
        if (canAfford(world, team, type) && train(world, b, type)) { side.next = (side.next + k + 1) % ai.trains.length; break; }
      }
    }
  }

  // 5. Defence: an enemy near its buildings draws the idle army.
  const waiting = f.army.filter((e) => idle(world, e));
  if (!side.attacking && waiting.length > 0) {
    for (const b of f.buildings) {
      const bp = pos(world, b);
      const enemy = nearestEnemy(world, team, bp.x, bp.z);
      if (enemy === 0 || !world.has(enemy, RtsUnit)) continue;
      const ep = pos(world, enemy);
      if ((ep.x - bp.x) * (ep.x - bp.x) + (ep.z - bp.z) * (ep.z - bp.z) > ai.defend * ai.defend) continue;
      orderUnits(world, team, waiting, { order: 'attack-move', x: ep.x, z: ep.z });
      return;
    }
  }

  // 6. Attack once enough are waiting; fall back below `regroup`; send the idle at the nearest enemy while attacking.
  if (side.attacking && f.army.length < ai.regroup && home !== undefined && f.main !== 0) {
    side.attacking = false;
    orderUnits(world, team, f.army, { order: 'move', x: home.x, z: home.z });
    return;
  }
  if (!side.attacking && waiting.length >= Math.max(1, ai.attackAt)) side.attacking = true;
  if (side.attacking && waiting.length > 0) {
    let cx = 0, cz = 0;
    for (const e of waiting) { cx += pos(world, e).x; cz += pos(world, e).z; }
    cx /= waiting.length; cz /= waiting.length;
    const enemy = nearestEnemy(world, team, cx, cz);
    if (enemy === 0) return;
    const ep = pos(world, enemy);
    side.target.set(ep.x, 0, ep.z);
    orderUnits(world, team, waiting, { order: 'attack-move', x: ep.x, z: ep.z });
  }
}

export const rtsAiSystem = defineSystem({
  name: 'rts-ai',
  stage: 'before',
  after: ['rts-commands'],
  run(world, dt) {
    const content = contentOf(world).content;
    for (const e of world.query(RtsSide)) {
      const side = world.get(e, RtsSide)!;
      if (side.ai === '' || side.defeated || !content.has(RtsAiKind, side.ai)) continue;
      side.think -= dt;
      if (side.think > 1e-9) continue;
      side.think += content.get(RtsAiKind, side.ai).think;
      if (side.think < 0) side.think = 0;
      aiThink(world, e);
    }
  },
});
