// The computer opponent (docs/design/E14-strategy-kit.md section 2.8): every `think` seconds a side with an `rts-ai`
// record gathers, trains workers, builds, trains its army, defends and attacks, through the functions of the strategy
// contract, which do what a player's commands do (docs/design/E29-strategy-contract.md). It knows where enemy buildings
// are without scouting.

import { defineComponent, defineSystem, sameCos, sameSin, t, Transform, type Entity, type System, type World } from '../../core/index.ts';
import { contentOf } from '../../content/index.ts';
import { alive, Team } from '../../kit-common/sim/index.ts';
import { RtsAiKind, RtsTypeKind, type StrategySim } from '../../contracts/strategy/sim/names.ts';

/** What a computer side remembers, on its `rts-side` entity. */
export const RtsOpponent = defineComponent('RtsOpponent', {
  /** Seconds to its next decision. */
  wait: t.num(0).state(),
  attacking: t.bool(false).state(),
  /** Which `trains` line its producers train next. */
  next: t.int(0).state(),
});

interface Forces {
  workers: Entity[];
  army: Entity[];
  buildings: Entity[];
  main: Entity;
}

const sideOf = (world: World, e: Entity): string => world.get(e, Team)?.name ?? '';

/** Whether a side has what a type costs. */
function canAfford(world: World, m: StrategySim, team: string, type: string): boolean {
  const content = contentOf(world).content;
  return content.has(RtsTypeKind, type)
    && content.get(RtsTypeKind, type).costs.every((c) => m.stock(world, team, c.resource) >= c.amount);
}

function forcesOf(world: World, m: StrategySim, team: string): Forces {
  const f: Forces = { workers: [], army: [], buildings: [], main: 0 };
  for (const e of world.query(m.Unit)) {
    if (sideOf(world, e) !== team || !alive(world, e)) continue;
    if (world.has(e, m.Gatherer)) f.workers.push(e);
    else if (world.has(e, m.Armed)) f.army.push(e);
  }
  for (const e of world.query(m.Building)) {
    if (sideOf(world, e) !== team || !alive(world, e)) continue;
    f.buildings.push(e);
    if (f.main === 0 && world.has(e, m.DropOff) && m.building(world, e)!.done) f.main = e;
  }
  if (f.main === 0) f.main = f.buildings[0] ?? 0;
  return f;
}

const idle = (world: World, m: StrategySim, e: Entity): boolean => {
  const u = m.unit(world, e)!;
  return u.orders === 0 && u.doing === 'idle';
};

const pos = (world: World, e: Entity) => world.get(e, Transform)!.position;

/** The types a producer trains or a builder builds. */
const typesOf = (world: World, e: Entity, component: StrategySim['Producer']): readonly string[] =>
  (world.get(e, component) as { types: string[] } | undefined)?.types ?? [];

const typeOfBuilding = (world: World, m: StrategySim, e: Entity): string => (world.get(e, m.Building) as { type: string }).type;

/** The data a type's prefab gives a component, or undefined. */
function prefabPart(world: World, type: string, component: string): unknown {
  const content = contentOf(world).content;
  return content.has(RtsTypeKind, type) ? content.prefab(content.get(RtsTypeKind, type).prefab)?.components[component] : undefined;
}

/** The type a producer offers whose prefab gathers, or ''. */
const workerType = (world: World, m: StrategySim, producer: Entity): string =>
  typesOf(world, producer, m.Producer).find((type) => prefabPart(world, type, 'Gatherer') !== undefined) ?? '';

/** The node with something left nearest to a point, or 0. */
function nearestNode(world: World, m: StrategySim, x: number, z: number): Entity {
  let best = 0, bestD = Infinity;
  for (const n of world.query(m.ResourceNode, Transform)) {
    if ((world.get(n, m.ResourceNode) as { amount: number }).amount <= 0) continue;
    const p = pos(world, n);
    const d = Math.sqrt((p.x - x) * (p.x - x) + (p.z - z) * (p.z - z));
    if (d < bestD) { bestD = d; best = n; }
  }
  return best;
}

/** The first free spot on rings round a point, nearest the map's centre first within each ring. */
function findSpot(world: World, m: StrategySim, type: string, x: number, z: number): { x: number; z: number } | undefined {
  const footprint = prefabPart(world, type, 'RtsBuilding') as { size?: [number, number] } | undefined;
  if (footprint === undefined) return undefined;
  const [sizeX, sizeZ] = footprint.size ?? [4, 4];
  const map = world.query(m.Map, Transform).first();
  const mx = map === 0 ? 0 : pos(world, map).x, mz = map === 0 ? 0 : pos(world, map).z;
  const first = Math.max(sizeX, sizeZ) + 3;
  for (let r = first; r <= first + 30; r += 3) {
    const spots: { x: number; z: number; d: number }[] = [];
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2;
      const sx = x + sameSin(a) * r, sz = z + sameCos(a) * r;
      spots.push({ x: sx, z: sz, d: (sx - mx) * (sx - mx) + (sz - mz) * (sz - mz) });
    }
    spots.sort((a, b) => a.d - b.d);
    for (const s of spots) {
      const p = m.canPlace(world, type, s.x, s.z);
      if (p.ok) return { x: p.x, z: p.z };
    }
  }
  return undefined;
}

/** The nearest living enemy building to a point, or else the nearest enemy unit, or 0. */
function nearestEnemy(world: World, m: StrategySim, team: string, x: number, z: number): Entity {
  let best = 0, bestD = Infinity;
  for (const pass of [m.Building, m.Unit]) {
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
function decide(world: World, m: StrategySim, team: string, record: string, memory: { attacking: boolean; next: number }): void {
  const ai = contentOf(world).content.get(RtsAiKind, record);
  const f = forcesOf(world, m, team);
  const home = f.main !== 0 ? pos(world, f.main) : f.army[0] !== undefined ? pos(world, f.army[0]) : undefined;

  // 1. Idle gatherers go back to work.
  for (const e of f.workers) {
    if (!idle(world, m, e)) continue;
    const p = home ?? pos(world, e);
    const node = nearestNode(world, m, p.x, p.z);
    if (node !== 0) m.order(world, team, [e], { order: 'gather', target: node });
  }

  const producers = f.buildings.filter((e) => world.has(e, m.Producer) && m.building(world, e)!.done);

  // 2. Workers.
  if (f.workers.length < ai.workers) {
    for (const b of producers) {
      const type = workerType(world, m, b);
      if (type !== '' && m.building(world, b)!.queue.length === 0 && canAfford(world, m, team, type)) { m.train(world, b, type); break; }
    }
  }

  // 3. Buildings; and sites whose builders died get a new one.
  const building = new Set<Entity>();
  for (const e of f.workers) {
    const u = m.unit(world, e)!;
    if (u.order === 'build') building.add(u.target);
  }
  const free = (type: string): Entity | undefined =>
    f.workers.find((e) => m.unit(world, e)!.order !== 'build' && typesOf(world, e, m.Builder).includes(type));
  for (const site of f.buildings) {
    if (m.building(world, site)!.done || building.has(site)) continue;
    const worker = free(typeOfBuilding(world, m, site));
    if (worker === undefined) continue;
    m.order(world, team, [worker], { order: 'build', target: site });
    building.add(site);
  }
  for (const line of ai.builds) {
    if (f.workers.length < line.workers || home === undefined) continue;
    const have = f.buildings.filter((e) => typeOfBuilding(world, m, e) === line.type).length;
    if (have >= line.count) continue;
    if (!canAfford(world, m, team, line.type)) break;
    const worker = free(line.type);
    if (worker === undefined) break;
    const spot = findSpot(world, m, line.type, home.x, home.z);
    if (spot === undefined) break;
    const site = m.place(world, team, [worker], line.type, spot.x, spot.z);
    if (site !== 0) {
      const node = nearestNode(world, m, home.x, home.z);
      if (node !== 0) m.order(world, team, [worker], { order: 'gather', target: node, queue: true });
    }
    break;
  }

  // 4. The army.
  if (ai.trains.length > 0) {
    for (const b of producers) {
      if (m.building(world, b)!.queue.length > 0) continue;
      for (let k = 0; k < ai.trains.length; k++) {
        const type = ai.trains[(memory.next + k) % ai.trains.length]!.type;
        if (!typesOf(world, b, m.Producer).includes(type)) continue;
        if (canAfford(world, m, team, type) && m.train(world, b, type)) { memory.next = (memory.next + k + 1) % ai.trains.length; break; }
      }
    }
  }

  // 5. Defence: an enemy near its buildings draws the idle army.
  const waiting = f.army.filter((e) => idle(world, m, e));
  if (!memory.attacking && waiting.length > 0) {
    for (const b of f.buildings) {
      const bp = pos(world, b);
      const enemy = nearestEnemy(world, m, team, bp.x, bp.z);
      if (enemy === 0 || !world.has(enemy, m.Unit)) continue;
      const ep = pos(world, enemy);
      if ((ep.x - bp.x) * (ep.x - bp.x) + (ep.z - bp.z) * (ep.z - bp.z) > ai.defend * ai.defend) continue;
      m.order(world, team, waiting, { order: 'attack-move', x: ep.x, z: ep.z });
      return;
    }
  }

  // 6. Attack once enough are waiting; fall back below `regroup`; send the idle at the nearest enemy while attacking.
  if (memory.attacking && f.army.length < ai.regroup && home !== undefined && f.main !== 0) {
    memory.attacking = false;
    m.order(world, team, f.army, { order: 'move', x: home.x, z: home.z });
    return;
  }
  if (!memory.attacking && waiting.length >= Math.max(1, ai.attackAt)) memory.attacking = true;
  if (memory.attacking && waiting.length > 0) {
    let cx = 0, cz = 0;
    for (const e of waiting) { cx += pos(world, e).x; cz += pos(world, e).z; }
    cx /= waiting.length; cz /= waiting.length;
    const enemy = nearestEnemy(world, m, team, cx, cz);
    if (enemy === 0) return;
    const ep = pos(world, enemy);
    m.order(world, team, waiting, { order: 'attack-move', x: ep.x, z: ep.z });
  }
}

/** Gives each computer side its memory. A system of its own, because a component added in a system is there only after it. */
export const memorySystem = (m: StrategySim): System => defineSystem({
  name: 'rts-ai-memory',
  stage: 'before',
  run(world) {
    for (const e of world.query(m.Side)) {
      if ((world.get(e, m.Side) as { ai: string }).ai !== '' && !world.has(e, RtsOpponent)) world.add(e, RtsOpponent, {});
    }
  },
});

/** Lets every computer side of a module decide when its time has come. */
export const opponentSystem = (m: StrategySim): System => defineSystem({
  name: 'rts-ai',
  stage: 'before',
  after: ['rts-ai-memory'],
  run(world, dt) {
    const content = contentOf(world).content;
    for (const e of world.query(m.Side)) {
      const side = world.get(e, m.Side) as { team: string; ai: string };
      if (side.ai === '' || m.defeated(world, side.team) || !content.has(RtsAiKind, side.ai)) continue;
      const memory = world.get(e, RtsOpponent);
      if (memory === undefined) continue;
      memory.wait -= dt;
      if (memory.wait > 1e-9) continue;
      memory.wait = Math.max(0, memory.wait + content.get(RtsAiKind, side.ai).think);
      decide(world, m, side.team, side.ai, memory);
    }
  },
});
