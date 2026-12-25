// Swings and staggers, for any entity with `melee`. What a fighter is doing follows from its deadlines and the tick, so
// it is right at any moment, also between ticks and for other systems.
//
// A swing that starts in tick T has run n ticks once tick T + n - 1 is over, which is when `world.tick` is T + n.

import {
  defineSystem, setAxisAngle, setYaw, Transform, wrapAngle, type Entity, type World,
} from 'display-engine/core';
import { contentOf } from 'display-engine/content';
import { Animator, ArtModel, ModelKind, setAnimation } from 'display-engine/scene';
import { CharacterBody } from 'display-engine/physics';
import { alive, damage, Died, Health, hostile, PlayerDied } from 'display-engine/kit-common/sim';
import { MeleeAttackKind, Staggered, Struck, Swing, type FighterState } from 'display-engine/contracts/third-person/sim';
import { Quaternion } from 'three';
import { Melee, TpsPlayer } from './components.ts';
import { flatDistance, headingOf, headingTo, radiusOf, ticksOf } from './ground.ts';

/** The melee record with this id, or undefined for none. */
export const attackRecord = (world: World, id: string) =>
  (id === '' ? undefined : contentOf(world).content.get(MeleeAttackKind, id));

/** Seconds a clip of the entity's model takes at its animator's rate, or `otherwise` with no such clip. */
function clipSeconds(world: World, e: Entity, clip: string, otherwise: number): number {
  const model = world.get(e, ArtModel)?.model ?? '';
  if (model === '') return otherwise;
  const found = contentOf(world).content.get(ModelKind, model).clips.find((c) => c.state === clip);
  if (found === undefined) return otherwise;
  const rate = world.get(e, Animator)?.rate ?? 1;
  return rate > 0 ? found.duration / rate : found.duration;
}

export const staggerSeconds = (world: World, e: Entity): number =>
  clipSeconds(world, e, 'hurt', world.get(e, Melee)?.hurt ?? 0);

export function doing(world: World, e: Entity): FighterState['doing'] {
  const m = world.get(e, Melee);
  if (m === undefined || !alive(world, e)) return 'free';
  if (world.tick < m.staggerEnd) return 'staggered';
  if (world.tick < m.swingEnd) return 'swinging';
  return world.tick < m.ready ? 'resting' : 'free';
}

export function fighter(world: World, e: Entity): FighterState | undefined {
  const m = world.get(e, Melee);
  if (m === undefined) return undefined;
  const now = doing(world, e);
  const n = world.tick - m.swingAt;
  return {
    doing: now,
    seconds: now === 'swinging' ? n * world.dt : 0,
    aim: m.aim,
    threatens: now === 'swinging' && n < m.hitToTick,
  };
}

/** A dodge leaves no hand free to swing. */
export const dodging = (world: World, e: Entity): boolean => world.tick < (world.get(e, TpsPlayer)?.dodgeEnd ?? 0);

export const maySwing = (world: World, e: Entity): boolean =>
  (world.get(e, Melee)?.attack ?? '') !== '' && alive(world, e) && doing(world, e) === 'free' && !dodging(world, e);

export function attack(world: World, e: Entity, heading = headingOf(world, e)): boolean {
  if (!maySwing(world, e)) return false;
  const m = world.get(e, Melee)!;
  const record = attackRecord(world, m.attack)!;
  const length = Math.max(1, ticksOf(world, clipSeconds(world, e, record.clip, record.duration)));
  m.swung = m.attack;
  m.aim = wrapAngle(heading);
  m.swingAt = world.tick;
  m.hitFromTick = Math.max(1, Math.round(record.hitFrom * length));
  m.hitToTick = Math.max(m.hitFromTick, Math.round(record.hitTo * length));
  m.swingEnd = world.tick + length;
  m.ready = m.swingEnd + ticksOf(world, record.cooldown);
  m.cut = false;
  m.hit = [];
  world.emit(Swing, { entity: e, attack: m.attack });
  return true;
}

/** Ends the entity's swing and makes it stand for its hurt time, counted from the end of this tick. */
function stagger(world: World, e: Entity): void {
  const m = world.get(e, Melee);
  if (m === undefined || !m.stagger || !alive(world, e)) return;
  if (world.tick < m.swingEnd) {
    m.swingEnd = world.tick;
    m.ready = world.tick + 1 + ticksOf(world, attackRecord(world, m.swung)?.cooldown ?? 0);
    m.cut = true;
  }
  m.staggerAt = world.tick;
  m.staggerEnd = world.tick + 1 + ticksOf(world, staggerSeconds(world, e));
  const p = world.get(e, TpsPlayer);
  if (p !== undefined) {
    p.queued = false;
    p.dodgeEnd = Math.min(p.dodgeEnd, world.tick);
  }
  world.emit(Staggered, { entity: e });
}

/**
 * Lands the swings whose window is open, after the bodies have moved. It runs before kit-common counts down guards, so
 * a dodge guards for its whole time.
 */
export const hitsSystem = defineSystem({
  name: 'tps-hits',
  stage: 'after',
  before: ['corpses'],
  run(world) {
    for (const e of world.query(Melee, Transform)) {
      const m = world.get(e, Melee)!;
      const n = world.tick + 1 - m.swingAt;
      if (world.tick >= m.swingEnd || n < m.hitFromTick || n > m.hitToTick || !alive(world, e)) continue;
      const record = attackRecord(world, m.swung);
      if (record === undefined) continue;
      const from = world.get(e, Transform)!.position;
      for (const target of world.query(Health, Transform)) {
        const at = world.get(target, Transform)!.position;
        const d = flatDistance(from, at);
        if (d - radiusOf(world, target) > record.reach || Math.abs(at.y - from.y) > record.height) continue;
        if (d > 1e-6 && Math.abs(wrapAngle(headingTo(from, at) - m.aim)) > record.arc / 2) continue;
        if (!alive(world, target) || !hostile(world, e, target) || m.hit.includes(target)) continue;
        const amount = damage(world, target, record.damage, e);
        if (amount <= 0) continue;
        m.hit.push(target);
        world.emit(Struck, { attacker: e, target, amount });
        stagger(world, target);
      }
    }
  },
});

const tilt = new Quaternion();
const axis = { x: 0, y: 0, z: 0 };

/**
 * The dead: raises `player-died`, once for each death however it came, and lets a dead fighter drop to the ground, away
 * from what killed it. It drops in the time a stagger would take, faster and faster. Its place stays physics' own.
 */
export const fallsSystem = defineSystem({
  name: 'tps-falls',
  stage: 'after',
  after: ['tps-hits'],
  before: ['corpses'],
  run(world) {
    for (const e of world.query(TpsPlayer)) {
      const p = world.get(e, TpsPlayer)!;
      const dead = !alive(world, e);
      if (dead && !p.mourned) world.emit(PlayerDied, { entity: e });
      p.mourned = dead;
    }
    const deaths = world.events(Died);
    for (const e of world.query(Melee, Transform)) {
      const m = world.get(e, Melee)!;
      const tr = world.get(e, Transform)!;
      if (alive(world, e)) {
        // Raised from the dead: back on its feet.
        if (m.fellAt >= 0) setYaw(tr.rotation, m.fellFacing);
        m.fellAt = -1;
        continue;
      }
      if (m.fellAt < 0) {
        m.fellAt = world.tick;
        m.fellFacing = headingOf(world, e);
        m.swingEnd = Math.min(m.swingEnd, world.tick);
        const killer = deaths.find((d) => d.entity === e)?.source ?? 0;
        const from = killer === e ? undefined : world.get(killer, Transform)?.position;
        m.fellTo = from === undefined ? wrapAngle(m.fellFacing + Math.PI) : headingTo(from, tr.position);
      }
      const length = Math.max(1, ticksOf(world, staggerSeconds(world, e)));
      const n = world.tick + 1 - m.fellAt;
      if (n > length) continue;
      setYaw(tr.rotation, m.fellTo);
      // The axis to its side: turning about it tips +y towards the way it falls.
      const forwardX = 2 * tr.rotation.w * tr.rotation.y, forwardZ = 1 - 2 * tr.rotation.y * tr.rotation.y;
      axis.x = forwardZ;
      axis.z = -forwardX;
      setAxisAngle(tilt, axis, ((n / length) * (n / length) * Math.PI) / 2);
      setYaw(tr.rotation, m.fellFacing).premultiply(tilt);
    }
  },
});

/** Shows an animation state that began in tick `since`, from its beginning even if the same state was showing. */
function show(a: { state: string; since: number }, state: string, since: number): void {
  if (a.state === state && a.since >= since) return;
  a.state = state;
  a.since = since;
}

export const animateSystem = defineSystem({
  name: 'tps-animate',
  stage: 'after',
  after: ['tps-falls'],
  run(world) {
    for (const e of world.query(Melee, Animator)) {
      const m = world.get(e, Melee)!;
      const a = world.get(e, Animator)!;
      if (m.fellAt >= 0) show(a, 'hurt', m.fellAt);
      else if (m.staggerAt >= 0 && world.tick < m.staggerEnd) show(a, 'hurt', m.staggerAt);
      else if (world.tick < m.swingEnd) show(a, attackRecord(world, m.swung)?.clip ?? 'attack', m.swingAt);
      else {
        const move = world.get(e, CharacterBody)?.move;
        // Slower than this is an agent settling, and nav does not turn a body for it either.
        const walks = move !== undefined && move.x * move.x + move.z * move.z > 0.05 * 0.05;
        setAnimation(world, e, walks ? 'walk' : 'idle');
      }
    }
  },
});
