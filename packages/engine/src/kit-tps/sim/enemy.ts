// Enemy behaviour for third-person fights (docs/design/E13-third-person-kit.md section 2.3): one state machine,
// `tps-enemy`. Enemies notice a player, close in on their nav agent, swing when in reach and rested, and take turns: no
// more than `crowd` of a team swing at one target at once, and the rest wait at `space` metres. Numbers are in KDL.

import { Vector3 } from 'three';
import { defineComponent, defineSystem, t, Transform, type Entity, type World } from '../../core/index.ts';
import { NavAgent, setGoal, stopAgent } from '../../nav/index.ts';
import { Brain, defineMachine, Sight, type MachineContext } from '../../ai/index.ts';
import { alive, Damaged, Health, hostile, Team } from '../../kit-common/sim/index.ts';
import { attackOf, headingTo, Melee, meleeAttack } from './melee.ts';
import { TpsPlayer } from './player.ts';

/** An enemy's tuning and its memory of what it is after. */
export const TpsEnemy = defineComponent('TpsEnemy', {
  /** Metres within which it notices a player without seeing it. */
  notice: t.num(20),
  /** Seconds between new chase goals. */
  repath: t.num(0.4),
  /** Seconds it rests after a swing, plus up to `rest-jitter` from the seeded random numbers. */
  rest: t.num(1.2),
  restJitter: t.num(0.6),
  /** The most of its team that swing at one target at once. */
  crowd: t.int(2),
  /** Metres from the target it waits at while it rests or the crowd is full. */
  space: t.num(3),
  target: t.entity(),
  provoked: t.bool(false).state(),
  /** Seconds of rest left. */
  left: t.num(0).state(),
  retarget: t.num(0).state(),
});

const UP = new Vector3(0, 1, 0);
const goal = new Vector3();

const enemy = (c: MachineContext) => c.world.get(c.entity, TpsEnemy)!;
const isDead = (c: MachineContext): boolean => c.world.get(c.entity, Health)?.dead === true;
const stunned = (c: MachineContext): boolean => (c.world.get(c.entity, Melee)?.stun ?? 0) > 0;

function flat(world: World, a: Entity, b: Entity): number {
  const pa = world.get(a, Transform)!.position, pb = world.get(b, Transform)!.position;
  return Math.hypot(pa.x - pb.x, pa.z - pb.z);
}

/** Stops the agent where it stands, with no speed left to turn it. */
function halt(world: World, e: Entity): void {
  const a = world.get(e, NavAgent);
  if (a === undefined) return;
  stopAgent(world, e);
  a.wanted.set(0, 0, 0);
  a.velocity.set(0, 0, 0);
}

function face(world: World, e: Entity, target: Entity): number {
  const tr = world.get(e, Transform)!;
  const heading = headingTo(tr.position, world.get(target, Transform)!.position);
  tr.rotation.setFromAxisAngle(UP, heading);
  return heading;
}

/** The nearest living hostile player it notices or sees, or 0. */
function noticed(world: World, e: Entity): Entity {
  const en = world.get(e, TpsEnemy)!;
  const seen = world.get(e, Sight)?.seen ?? [];
  let best: Entity = 0, bestD = Infinity;
  for (const p of world.query(TpsPlayer, Transform)) {
    if (!alive(world, p) || !hostile(world, e, p)) continue;
    const d = flat(world, e, p);
    if ((d <= en.notice || seen.includes(p)) && d < bestD) { best = p; bestD = d; }
  }
  return best;
}

/** True when fewer than `crowd` others of its team are swinging at the target. */
function crowdHasRoom(world: World, e: Entity, target: Entity): boolean {
  const en = world.get(e, TpsEnemy)!;
  const team = world.get(e, Team)?.name ?? '';
  let striking = 0;
  for (const other of world.query(TpsEnemy, Brain)) {
    if (other === e || !alive(world, other) || (world.get(other, Team)?.name ?? '') !== team) continue;
    if (world.get(other, Brain)!.state === 'strike' && world.get(other, TpsEnemy)!.target === target) striking++;
  }
  return striking < en.crowd;
}

const reachOf = (world: World, e: Entity): number => attackOf(world, e)?.reach ?? 1.5;

export const tpsEnemyMachine = defineMachine('tps-enemy', {
  initial: 'idle',
  after: ['tps-enemy-alarm'],
  states: {
    idle: {
      enter(c) {
        const en = enemy(c);
        en.target = 0;
        halt(c.world, c.entity);
      },
      tick(c) {
        if (isDead(c)) return 'dead';
        const en = enemy(c);
        if (en.provoked && alive(c.world, en.target)) return 'chase';
        en.provoked = false;
        const seen = noticed(c.world, c.entity);
        if (seen === 0) return undefined;
        en.target = seen;
        return 'chase';
      },
    },
    chase: {
      enter(c) { enemy(c).retarget = 0; },
      tick(c) {
        if (isDead(c)) return 'dead';
        const w = c.world;
        const en = enemy(c);
        if (!alive(w, en.target)) return 'idle';
        if (en.left > 0) en.left = Math.max(0, en.left - c.dt);
        if (stunned(c)) { halt(w, c.entity); return undefined; }
        const d = flat(w, c.entity, en.target);
        const reach = reachOf(w, c.entity);
        const room = crowdHasRoom(w, c.entity, en.target);
        const ready = room && en.left <= 1e-9;
        if (ready && d <= reach * 0.85) return 'strike';
        const arrive = ready ? reach * 0.6 : en.space;
        if (!ready && d <= arrive + 0.25) {
          halt(w, c.entity);
          face(w, c.entity, en.target);
          en.retarget = 0;
          return undefined;
        }
        en.retarget -= c.dt;
        if (en.retarget <= 1e-9 && w.get(c.entity, NavAgent) !== undefined) {
          en.retarget = en.repath;
          w.get(c.entity, NavAgent)!.arrive = Math.max(0.3, arrive);
          setGoal(w, c.entity, goal.copy(w.get(en.target, Transform)!.position));
        }
        return undefined;
      },
    },
    strike: {
      enter(c) {
        halt(c.world, c.entity);
        const en = enemy(c);
        if (alive(c.world, en.target)) meleeAttack(c.world, c.entity, face(c.world, c.entity, en.target));
      },
      tick(c) {
        if (isDead(c)) return 'dead';
        const m = c.world.get(c.entity, Melee);
        if (m !== undefined && m.swing >= 0) return undefined;
        // A finished swing earns a full rest; a staggered one only a short pause once the stagger ends.
        const en = enemy(c);
        const staggered = m !== undefined && m.stun > 0;
        en.left = staggered ? en.rest * 0.25 : en.rest + en.restJitter * c.world.random();
        return 'chase';
      },
    },
    dead: {
      enter(c) { halt(c.world, c.entity); },
    },
  },
});

/** Hurt enemies go after what hurt them. */
export const tpsEnemyAlarmSystem = defineSystem({
  name: 'tps-enemy-alarm',
  stage: 'before',
  run(world) {
    for (const ev of world.events(Damaged)) {
      const en = world.get(ev.entity, TpsEnemy);
      if (en === undefined || !alive(world, ev.source) || !hostile(world, ev.entity, ev.source)) continue;
      if (en.target === 0 || !alive(world, en.target)) en.target = ev.source;
      en.provoked = true;
    }
  },
});
