// Orders (docs/design/E14-strategy-kit.md sections 2.4 to 2.6): the four commands, the order queue of each unit and
// the formation a move order lays out. Player commands and the computer opponent both come through `orderUnits`,
// `placeBuilding`, `train` and `cancelTraining`.

import { Vector3 } from 'three';
import { defineSystem, Transform, type Entity, type World } from '../../core/index.ts';
import { NavAgent, setGoal, stopAgent } from '../../nav/index.ts';
import { alive, hostile } from '../../kit-common/sim/index.ts';
import {
  Builder, Gatherer, Producer, Refused, ResourceNode, RtsArmed, RtsBuild, RtsBuilding, RtsCancel, RtsOrder, RtsOrdered,
  RtsTrain, RtsUnit, type RtsOrderData,
} from './components.ts';
import { rtsSettings, sideOf, teamOfPlayer } from './common.ts';
import { formationSlots } from './formation.ts';
import { cancelTraining, placeBuilding, train } from './economy.ts';

export type OrderName = 'move' | 'attack-move' | 'attack' | 'gather' | 'build' | 'stop' | 'hold' | 'rally';

export interface OrderRequest {
  order: OrderName;
  x?: number;
  z?: number;
  target?: Entity;
  queue?: boolean;
}

const order = (o: Partial<RtsOrderData> & Pick<RtsOrderData, 'order'>): RtsOrderData =>
  ({ x: 0, z: 0, target: 0, type: '', speed: 0, ...o });

/** Gives a unit an order: at the end of its queue, or in place of it. */
export function giveOrder(world: World, e: Entity, o: RtsOrderData, queue: boolean): void {
  const u = world.get(e, RtsUnit);
  if (u === undefined) return;
  if (queue && u.orders.length > 0) {
    u.orders.push(o);
    return;
  }
  u.orders = [o];
  u.started = false;
  u.target = 0;
  u.homed = false;
}

/** Ends a unit's head order and lets the next start. */
export function popOrder(world: World, e: Entity): void {
  const u = world.get(e, RtsUnit)!;
  u.orders.shift();
  u.started = false;
  u.target = 0;
  const a = world.get(e, NavAgent);
  if (a !== undefined) a.speed = u.speed;
  if (u.orders.length === 0) {
    u.busy = 'idle';
    u.homed = false;
  }
}

/**
 * Orders a side's units. Units of other sides, dead units and things that are not units are left out; `rally` sets the
 * rally point of the side's producers in `units` instead. Returns how many took the order.
 */
export function orderUnits(world: World, team: string, units: readonly Entity[], request: OrderRequest): number {
  const queue = request.queue ?? false;
  const x = request.x ?? 0, z = request.z ?? 0;
  if (request.order === 'rally') {
    let n = 0;
    for (const e of units) {
      const p = world.get(e, Producer);
      if (p === undefined || sideOf(world, e) !== team || !alive(world, e)) continue;
      p.rally.set(x, 0, z);
      p.rallied = true;
      n++;
    }
    return n;
  }
  const own = [...new Set(units)].filter((e) => world.has(e, RtsUnit) && world.has(e, Transform) && sideOf(world, e) === team
    && alive(world, e));
  if (own.length === 0) return 0;
  const target = request.target ?? 0;
  switch (request.order) {
    case 'stop':
      for (const e of own) {
        const u = world.get(e, RtsUnit)!;
        u.orders = [];
        u.started = false;
        u.target = 0;
        u.busy = 'idle';
        u.homed = false;
        if (world.has(e, NavAgent)) { stopAgent(world, e); world.get(e, NavAgent)!.speed = u.speed; }
      }
      break;
    case 'hold':
      for (const e of own) giveOrder(world, e, order({ order: 'hold' }), queue);
      break;
    case 'attack': {
      const valid = target !== 0 && alive(world, target) && own.some((e) => hostile(world, e, target));
      const tp = valid ? world.get(target, Transform)!.position : undefined;
      const movers: Entity[] = [];
      for (const e of own) {
        if (valid && world.has(e, RtsArmed)) giveOrder(world, e, order({ order: 'attack', target }), queue);
        else movers.push(e);
      }
      if (movers.length > 0) formationOrder(world, movers, 'move', tp?.x ?? x, tp?.z ?? z, queue);
      break;
    }
    case 'gather': {
      const node = target !== 0 && world.has(target, ResourceNode) ? target : 0;
      const movers: Entity[] = [];
      for (const e of own) {
        if (node !== 0 && world.has(e, Gatherer)) giveOrder(world, e, order({ order: 'gather', target: node }), queue);
        else movers.push(e);
      }
      if (movers.length > 0) formationOrder(world, movers, 'move', x, z, queue);
      break;
    }
    case 'build': {
      // Builders help with one of the side's own unfinished sites; the rest walk there.
      const b = target !== 0 && alive(world, target) && sideOf(world, target) === team ? world.get(target, RtsBuilding) : undefined;
      const tp = target !== 0 ? world.get(target, Transform)?.position : undefined;
      const movers: Entity[] = [];
      for (const e of own) {
        if (b !== undefined && !b.done && world.get(e, Builder)?.types.includes(b.type) === true) {
          giveOrder(world, e, order({ order: 'build', x: tp!.x, z: tp!.z, target, type: b.type }), queue);
        } else movers.push(e);
      }
      if (movers.length > 0) formationOrder(world, movers, 'move', tp?.x ?? x, tp?.z ?? z, queue);
      break;
    }
    case 'move':
    case 'attack-move':
      formationOrder(world, own, request.order, x, z, queue);
      break;
  }
  world.emit(RtsOrdered, { side: team, units: own.length, order: request.order });
  return own.length;
}

const lastPoint = new Vector3();

/** Lays out formation slots at (x, z) and gives each unit its slot, all at the group's slowest speed. */
function formationOrder(world: World, units: readonly Entity[], name: 'move' | 'attack-move', x: number, z: number,
  queue: boolean): void {
  // A queued order starts where the unit's last order ends.
  const from = units.map((e) => {
    const u = world.get(e, RtsUnit)!;
    const last = queue ? u.orders[u.orders.length - 1] : undefined;
    const p = last !== undefined && (last.order === 'move' || last.order === 'attack-move')
      ? lastPoint.set(last.x, 0, last.z) : world.get(e, Transform)!.position;
    return { x: p.x, z: p.z, radius: u.radius };
  });
  const slots = formationSlots(from, { x, z }, rtsSettings(world).spacing);
  let speed = Infinity;
  for (const e of units) speed = Math.min(speed, world.get(e, RtsUnit)!.speed);
  units.forEach((e, i) => {
    giveOrder(world, e, order({ order: name, x: slots[i]!.x, z: slots[i]!.z, speed: units.length > 1 ? speed : 0 }), queue);
  });
}

/** Applies the players' commands, each for the side its player controls. */
export const rtsCommandsSystem = defineSystem({
  name: 'rts-commands',
  stage: 'before',
  run(world) {
    for (const c of world.commands(RtsOrder)) {
      const team = teamOfPlayer(world, c.player);
      if (team === '') continue;
      orderUnits(world, team, c.data.units, c.data);
    }
    for (const c of world.commands(RtsBuild)) {
      const team = teamOfPlayer(world, c.player);
      if (team === '') continue;
      placeBuilding(world, team, c.data.units, c.data.type, c.data.x, c.data.z, c.data.queue);
    }
    for (const c of world.commands(RtsTrain)) {
      const team = teamOfPlayer(world, c.player);
      if (team === '' || sideOf(world, c.data.building) !== team) continue;
      train(world, c.data.building, c.data.type);
    }
    for (const c of world.commands(RtsCancel)) {
      const team = teamOfPlayer(world, c.player);
      if (team === '' || sideOf(world, c.data.building) !== team) continue;
      cancelTraining(world, c.data.building);
    }
  },
});

/** True when the unit's walk has ended: it arrived, or stopped where it could get no nearer. */
export function walkEnded(world: World, e: Entity): boolean {
  const a = world.get(e, NavAgent);
  return a === undefined || (!a.moving && !a.replan);
}

const goal = new Vector3();

/** Runs the head of each unit's queue: moves start their walk and end on arrival; dead units forget their orders. */
export const rtsOrdersSystem = defineSystem({
  name: 'rts-orders',
  stage: 'step',
  before: ['nav-plan'],
  run(world) {
    for (const e of world.query(RtsUnit, Transform)) {
      const u = world.get(e, RtsUnit)!;
      const agent = world.get(e, NavAgent);
      if (!alive(world, e)) {
        if (u.orders.length > 0 || u.busy !== 'idle') { u.orders = []; u.busy = 'idle'; u.target = 0; }
        if (agent !== undefined && agent.moving) stopAgent(world, e);
        continue;
      }
      const head = u.orders[0];
      if (head === undefined) continue;
      switch (head.order) {
        case 'move':
        case 'attack-move': {
          if (u.busy === 'chase' || u.busy === 'fire') break;
          if (!u.started) {
            u.started = true;
            u.busy = 'move';
            if (agent === undefined) { world.get(e, Transform)!.position.set(head.x, world.get(e, Transform)!.position.y, head.z); break; }
            agent.speed = head.speed > 0 ? head.speed : u.speed;
            setGoal(world, e, goal.set(head.x, 0, head.z));
            break;
          }
          if (walkEnded(world, e)) popOrder(world, e);
          break;
        }
        case 'attack':
          if (!alive(world, head.target)) popOrder(world, e);
          break;
        case 'hold':
          if (!u.started) {
            u.started = true;
            u.busy = 'idle';
            if (agent !== undefined) stopAgent(world, e);
          }
          break;
        case 'gather':
          if (!world.has(e, Gatherer)) popOrder(world, e);
          break;
        case 'build':
          if (!world.has(e, Builder) || !alive(world, head.target) || world.get(head.target, RtsBuilding)?.done !== false) {
            popOrder(world, e);
          }
          break;
      }
    }
  },
});

/** For checks and the computer opponent: refuses with a reason. */
export function refuse(world: World, side: string, reason: 'cost' | 'limit' | 'place' | 'type' | 'queue'): false {
  world.emit(Refused, { side, reason });
  return false;
}
