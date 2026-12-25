// Enemies with `brain "tps-enemy"`. All of them close in to a ring `space` metres from their target and spread out on it.
// Turns are handed out in one place, `tps-turns`, to those that waited longest; only the one whose turn it is steps in
// to swing. Then it rests and backs off to the ring again.

import {
  defineSystem, sameCos, sameSin, setYaw, Transform, wrapAngle, type Entity, type World,
} from 'display-engine/core';
import { CharacterBody } from 'display-engine/physics';
import { NavAgent, setGoal, stopAgent } from 'display-engine/nav';
import { Brain, defineMachine, Sight, type MachineContext } from 'display-engine/ai';
import { alive, Damaged, hostile, Team } from 'display-engine/kit-common/sim';
import { Vector3 } from 'three';
import { Melee, TpsEnemy, TpsPlayer } from './components.ts';
import { flatDistance, headingOf, headingTo, radiusOf, ticksOf } from './ground.ts';
import { attack, attackRecord, doing, maySwing } from './melee.ts';

const MACHINE = 'tps-enemy';
const goal = new Vector3();

const place = (world: World, e: Entity): Vector3 => world.get(e, Transform)!.position;
const targetOf = (world: World, e: Entity): Entity => world.get(e, TpsEnemy)!.target;
const targetDistance = (world: World, e: Entity): number => flatDistance(place(world, e), place(world, targetOf(world, e)));

const canFight = (world: World, e: Entity, target: Entity): boolean =>
  alive(world, target) && hostile(world, e, target) && world.has(target, Transform);

/** The nearest hostile player that it notices or sees, or 0. */
function noticed(world: World, e: Entity): Entity {
  const seen = world.get(e, Sight)?.seen ?? [];
  let best: Entity = 0, bestD = Infinity;
  for (const p of world.query(TpsPlayer, Transform)) {
    if (!canFight(world, e, p)) continue;
    const d = place(world, e).distanceTo(place(world, p));
    if (d < bestD && (d <= world.get(e, TpsEnemy)!.notice || seen.includes(p))) { best = p; bestD = d; }
  }
  return best;
}

/** The distance between centres at which it swings: one body radius inside its reach, so a small step does not save. */
function strikeDistance(world: World, e: Entity): number {
  const reach = attackRecord(world, world.get(e, Melee)?.attack ?? '')?.reach ?? 0;
  return radiusOf(world, targetOf(world, e)) + Math.max(reach / 2, reach - radiusOf(world, e));
}

/** True once it is close enough to be on its ring by the next new path. */
function atRing(world: World, e: Entity): boolean {
  const en = world.get(e, TpsEnemy)!;
  const stride = (world.get(e, NavAgent)?.speed ?? 0) * en.repath;
  return targetDistance(world, e) <= Math.max(en.space, strikeDistance(world, e)) + stride;
}

/** Hurt enemies go after what hurt them. */
export const alarmSystem = defineSystem({
  name: 'tps-alarm',
  stage: 'before',
  run(world) {
    for (const ev of world.events(Damaged)) {
      const en = world.get(ev.entity, TpsEnemy);
      if (en !== undefined && ev.source !== 0 && canFight(world, ev.entity, ev.source)) en.hurtBy = ev.source;
    }
  },
});

/** Enemies that share a crowd: one team after one target. Those of no team are on their own. */
function crowds(world: World): Map<string, Entity[]> {
  const out = new Map<string, Entity[]>();
  for (const e of world.query(TpsEnemy, Melee, Transform)) {
    const target = targetOf(world, e);
    if (target === 0 || !alive(world, e) || !world.has(target, Transform)) continue;
    const team = world.get(e, Team)?.name ?? '';
    const key = team === '' ? `${target}:${e}` : `${target}/${team}`;
    const list = out.get(key);
    if (list === undefined) out.set(key, [e]);
    else list.push(e);
  }
  return out;
}

function endTurn(world: World, e: Entity): void {
  const en = world.get(e, TpsEnemy)!;
  if (!en.turn) return;
  en.turn = false;
  en.lastTurn = world.tick;
}

/** Starts the rest after each swing, ends turns that are over, and gives free ones to those that waited longest. */
export const turnsSystem = defineSystem({
  name: 'tps-turns',
  stage: 'before',
  after: ['tps-alarm'],
  run(world) {
    for (const e of world.query(TpsEnemy, Melee, Transform)) {
      const en = world.get(e, TpsEnemy)!;
      const m = world.get(e, Melee)!;
      const now = doing(world, e);
      if (now === 'swinging') continue;
      if (m.swingAt !== en.restedFor) {
        en.restedFor = m.swingAt;
        const rest = m.cut ? en.rest / 4 : en.rest + en.restJitter * world.random();
        en.restEnd = world.tick + ticksOf(world, rest);
        endTurn(world, e);
      }
      const over = now === 'staggered' || world.tick >= en.turnEnd || !canFight(world, e, en.target);
      if (en.turn && over) endTurn(world, e);
    }
    for (const crowd of crowds(world).values()) {
      const holds = (e: Entity): boolean => world.get(e, TpsEnemy)!.turn || doing(world, e) === 'swinging';
      const limit = (e: Entity): number => world.get(e, TpsEnemy)!.crowd;
      const holders = crowd.filter(holds);
      let most = Math.min(...holders.map(limit), Infinity);
      let held = holders.length;
      if (held >= most) continue;
      const waiting = crowd
        .filter((e) => !holds(e) && world.tick >= world.get(e, TpsEnemy)!.restEnd && maySwing(world, e) && atRing(world, e))
        .map((e) => ({ e, since: world.get(e, TpsEnemy)!.lastTurn, d: targetDistance(world, e) }))
        .sort((a, b) => a.since - b.since || a.d - b.d || a.e - b.e);
      for (const { e, d } of waiting) {
        // The first in line that does not fit holds up the rest, or one with a small `crowd` would never get its turn.
        most = Math.min(most, limit(e));
        if (held >= most) break;
        held++;
        const en = world.get(e, TpsEnemy)!;
        en.turn = true;
        // Twice the time the way takes. One that cannot get there hands its turn on.
        const speed = world.get(e, NavAgent)?.speed ?? 0;
        en.turnEnd = world.tick + 1 + ticksOf(world, en.repath + (speed > 0 ? (2 * d) / speed : 0));
      }
    }
  },
});

function stand(world: World, e: Entity): void {
  if (world.get(e, NavAgent)?.moving === true) stopAgent(world, e);
}

/** Sends it to a point, with a new path every `repath` seconds at most. */
function walkTo(world: World, e: Entity, to: Vector3): void {
  const en = world.get(e, TpsEnemy)!;
  if (!world.has(e, NavAgent) || world.tick < en.repathAt) return;
  en.repathAt = world.tick + Math.max(1, ticksOf(world, en.repath));
  setGoal(world, e, to);
}

/** The others of its team that are after the same target and near it. */
function rivals(world: World, e: Entity): Entity[] {
  const en = world.get(e, TpsEnemy)!;
  const team = world.get(e, Team)?.name ?? '';
  if (team === '') return [];
  return world.query(TpsEnemy, Transform).entities().filter((o) => o !== e && targetOf(world, o) === en.target
    && alive(world, o) && world.get(o, Team)?.name === team && targetDistance(world, o) <= 2 * en.space);
}

/** The bearing from the target at which it waits: its own, moved off its neighbours'. */
function ringBearing(world: World, e: Entity, others: readonly Entity[]): number {
  const centre = place(world, targetOf(world, e));
  const own = headingTo(centre, place(world, e));
  // Neighbours stand as far from each other as from the target, which is a sixth of the ring, or closer when they are many.
  const apart = Math.min(Math.PI / 3, (2 * Math.PI) / (others.length + 1));
  let ahead = apart, behind = apart;
  for (const o of others) {
    const gap = wrapAngle(headingTo(centre, place(world, o)) - own);
    if (gap > 0 || (gap === 0 && o > e)) ahead = Math.min(ahead, gap);
    else behind = Math.min(behind, -gap);
  }
  return own + (ahead - behind) / 2;
}

/** Waits on the ring, or walks to it. */
function keepRing(world: World, e: Entity): void {
  const en = world.get(e, TpsEnemy)!;
  const agent = world.get(e, NavAgent);
  if (agent === undefined || world.tick < Math.max(en.repathAt, en.placeAt)) return;
  en.placeAt = world.tick + Math.max(1, ticksOf(world, en.repath));
  const others = rivals(world, e);
  const centre = place(world, en.target);
  const out = en.space - targetDistance(world, e);
  // Alone and with little rest left, it holds its ground: there is no time to go to the ring and come back.
  const left = (en.restEnd - world.tick) * world.dt;
  if (others.length === 0 && out > 0 && left > 0 && (2 * out) / Math.max(agent.speed, 1e-6) > left) {
    stand(world, e);
    return;
  }
  const bearing = ringBearing(world, e, others);
  goal.set(centre.x + sameSin(bearing) * en.space, centre.y, centre.z + sameCos(bearing) * en.space);
  if (flatDistance(goal, place(world, e)) > agent.arrive + agent.radius) walkTo(world, e, goal);
  else stand(world, e);
}

/** What every state checks first: death, blows, and whether its target is still there. */
function interrupted(c: MachineContext): string | undefined {
  const { world, entity: e } = c;
  if (!alive(world, e)) return 'dead';
  const now = doing(world, e);
  if (now === 'staggered') return 'staggered';
  if (now === 'swinging') return 'swinging';
  const en = world.get(e, TpsEnemy)!;
  if (en.hurtBy !== 0) {
    if (canFight(world, e, en.hurtBy) && en.hurtBy !== en.target) { en.target = en.hurtBy; en.turn = false; }
    en.hurtBy = 0;
  }
  if (!canFight(world, e, en.target)) en.target = noticed(world, e);
  return en.target === 0 ? 'idle' : undefined;
}

const standStill = (c: MachineContext): void => stand(c.world, c.entity);

export const enemyMachine = defineMachine(MACHINE, {
  initial: 'idle',
  after: ['tps-turns'],
  states: {
    idle: {
      enter: standStill,
      tick: (c) => interrupted(c) ?? 'closing',
    },
    /** On its way to the ring, or waiting on it. */
    closing: {
      tick(c) {
        const next = interrupted(c);
        if (next !== undefined) return next;
        if (c.world.get(c.entity, TpsEnemy)!.turn) return 'attacking';
        keepRing(c.world, c.entity);
        return undefined;
      },
    },
    /** Its turn: in to its reach, and a swing. */
    attacking: {
      tick(c) {
        const next = interrupted(c);
        if (next !== undefined) return next;
        const { world, entity: e } = c;
        const en = world.get(e, TpsEnemy)!;
        if (!en.turn) return 'closing';
        const from = place(world, e), to = place(world, en.target);
        const height = attackRecord(world, world.get(e, Melee)!.attack)?.height ?? 0;
        if (targetDistance(world, e) <= strikeDistance(world, e) && Math.abs(to.y - from.y) <= height) {
          stand(world, e);
          return attack(world, e, headingTo(from, to)) ? 'swinging' : undefined;
        }
        walkTo(world, e, to);
        return undefined;
      },
    },
    swinging: { enter: standStill, tick: (c) => interrupted(c) ?? 'closing' },
    staggered: { enter: standStill, tick: (c) => interrupted(c) ?? 'closing' },
    dead: {
      enter(c) {
        standStill(c);
        const en = c.world.get(c.entity, TpsEnemy)!;
        en.target = en.hurtBy = 0;
        en.turn = false;
      },
      tick: (c) => (alive(c.world, c.entity) ? 'idle' : undefined),
    },
  },
});

/**
 * Bodies that no player moves, after nav has set how they walk and look: who swings or is staggered stands, and turns
 * happen over time. Near its target an enemy looks at it, also while it backs off or steps aside.
 */
export const bodiesSystem = defineSystem({
  name: 'tps-bodies',
  stage: 'step',
  after: ['nav-move'],
  run(world, dt) {
    for (const e of world.query(Melee, Transform).without(TpsPlayer)) {
      if (!alive(world, e)) continue;
      const m = world.get(e, Melee)!;
      const now = doing(world, e);
      const en = world.get(e, Brain)?.machine === MACHINE ? world.get(e, TpsEnemy) : undefined;
      if (now === 'staggered' || (now === 'swinging' && en !== undefined)) {
        world.get(e, CharacterBody)?.move.set(0, 0, 0);
        world.get(e, NavAgent)?.velocity.set(0, 0, 0);
      }
      const rotation = world.get(e, Transform)!.rotation;
      const shown = en?.heading ?? headingOf(world, e);
      let heading = headingOf(world, e);
      if (now === 'swinging') {
        // It has turned by the time the window opens.
        const left = Math.max(1, m.hitFromTick - (world.tick - m.swingAt));
        heading = shown + wrapAngle(m.aim - shown) / left;
      } else if (en === undefined) {
        continue;
      } else if (now === 'staggered') {
        heading = shown;
      } else if (en.target !== 0 && world.has(en.target, Transform)) {
        const wanted = atRing(world, e) ? headingTo(place(world, e), place(world, en.target)) : heading;
        // Eased, so that it looks where it wants by its next new path.
        heading = shown + wrapAngle(wanted - shown) * Math.min(1, (3 * dt) / Math.max(en.repath, dt));
      }
      setYaw(rotation, heading);
      if (en !== undefined) en.heading = wrapAngle(heading);
    }
  },
});

/** Keeps the heading that an enemy shows in step with its Transform, which a level rule may have turned. */
export const lookSystem = defineSystem({
  name: 'tps-look',
  stage: 'before',
  run(world) {
    for (const e of world.query(TpsEnemy, Transform)) world.get(e, TpsEnemy)!.heading = headingOf(world, e);
  },
});
