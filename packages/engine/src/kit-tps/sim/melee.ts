// Melee attacks timed from clip data (docs/design/E13-third-person-kit.md section 2): a swing lasts as long as the
// attacker's `attack` clip in its `model` record, and hits land only inside the record's window, once per target. The
// attacker holds the facing it swung with, so stepping out of reach or out of the arc before the window avoids the hit.

import { Vector3 } from 'three';
import { defineComponent, defineEvent, defineKind, defineSystem, t, Transform, type Entity, type World } from '../../core/index.ts';
import { contentOf } from '../../content/index.ts';
import { Animator, ArtModel, ModelKind } from '../../scene/index.ts';
import { CharacterBody } from '../../physics/index.ts';
import { alive, damage, Health, hostile } from '../../kit-common/sim/index.ts';

const deg = (d: number): number => (d * Math.PI) / 180;
/** Sums of tick lengths drift: a wait this close to 0 is over. */
const EPSILON = 1e-9;

/** A row of the melee table. */
export const MeleeAttackKind = defineKind('melee-attack', {
  damage: t.num(10),
  /** Metres from the attacker's centre to the edge of the target's body. */
  reach: t.num(1.8),
  /** Degrees across the attacker's facing that the swing covers. */
  arc: t.angle(deg(120)),
  /** Metres of height between the two that still count. */
  height: t.num(1.5),
  /** The hit window, as fractions of the swing. */
  hitFrom: t.num(0.35),
  hitTo: t.num(0.6),
  /** Seconds after a swing before the next. */
  cooldown: t.num(0.2),
  /** The animation state that times the swing. */
  clip: t.str('attack'),
  /** Seconds a swing lasts when the attacker's model has no such clip, or it has no model. */
  duration: t.num(0.6),
});

/** Fights hand to hand with one attack from the melee table. */
export const Melee = defineComponent('Melee', {
  attack: t.ref('melee-attack'),
  /** Seconds a stagger lasts when the model has no `hurt` clip. */
  hurt: t.num(0.3),
  /** Hits interrupt its swings and stagger it. */
  stagger: t.bool(true),
  /** Seconds into the current swing; below 0 when not swinging. */
  swing: t.num(-1).state(),
  length: t.num(0).state(),
  /** The heading the swing was made with (0 faces +z). */
  aim: t.angle(0).state(),
  wait: t.num(0).state(),
  stun: t.num(0).state(),
  struck: t.list(t.entity()).state(),
});

/** A swing started. */
export const Swing = defineEvent('swing', { entity: t.entity(), attack: t.str() });
/** A swing landed. */
export const Struck = defineEvent('struck', { attacker: t.entity(), target: t.entity(), amount: t.num() });
/** A hit interrupted the entity and it stands for its `hurt` clip. */
export const Staggered = defineEvent('staggered', { entity: t.entity() });

const FORWARD = new Vector3(0, 0, 1);
const scratch = new Vector3();

/** The heading an entity faces: 0 along +z, as models face. */
export function headingOf(world: World, e: Entity): number {
  const tr = world.get(e, Transform);
  if (tr === undefined) return 0;
  scratch.copy(FORWARD).applyQuaternion(tr.rotation);
  return Math.atan2(scratch.x, scratch.z);
}

/** The heading from one point to another on the ground. */
export function headingTo(from: Vector3, to: Vector3): number {
  return Math.atan2(to.x - from.x, to.z - from.z);
}

/**
 * Seconds a clip lasts for this entity: its model's clip of that state divided by its animator's rate, or `fallback`
 * when it has no model or the model has no such clip.
 */
export function clipLength(world: World, e: Entity, clip: string, fallback: number): number {
  const art = world.get(e, ArtModel);
  if (art === undefined || art.model === '') return fallback;
  const content = contentOf(world).content;
  if (!content.has(ModelKind, art.model)) return fallback;
  const found = content.get(ModelKind, art.model).clips.find((c) => c.state === clip);
  if (found === undefined) return fallback;
  const rate = world.get(e, Animator)?.rate ?? 1;
  return found.duration / (rate > 0 ? rate : 1);
}

/** Starts an animation state from its beginning, even when it is the state already playing. */
function restart(world: World, e: Entity, state: string): void {
  const a = world.get(e, Animator);
  if (a === undefined) return;
  a.state = state;
  a.since = world.tick;
}

/** The attack record a fighter holds. */
export function attackOf(world: World, e: Entity) {
  const m = world.get(e, Melee);
  if (m === undefined || m.attack === '') return undefined;
  return contentOf(world).content.get(MeleeAttackKind, m.attack);
}

/** True while the fighter's swing is inside its hit window or before it: the time a target can still step away. */
export function swingThreatens(world: World, e: Entity): boolean {
  const m = world.get(e, Melee);
  const a = attackOf(world, e);
  return m !== undefined && a !== undefined && m.swing >= 0 && m.swing <= a.hitTo * m.length;
}

/**
 * Starts a swing along `heading` (default: the way the fighter faces). False while it swings, stands staggered, cools
 * down, is dead or holds no attack.
 */
export function meleeAttack(world: World, e: Entity, heading?: number): boolean {
  const m = world.get(e, Melee);
  const a = attackOf(world, e);
  if (m === undefined || a === undefined || !alive(world, e)) return false;
  if (m.swing >= 0 || m.stun > 0 || m.wait > 0) return false;
  m.length = Math.max(1e-3, clipLength(world, e, a.clip, a.duration));
  m.swing = 0;
  m.struck = [];
  m.aim = heading ?? headingOf(world, e);
  restart(world, e, a.clip);
  world.emit(Swing, { entity: e, attack: m.attack });
  return true;
}

/** Interrupts a fighter that can be staggered: its swing ends and it stands for its `hurt` clip. */
export function stagger(world: World, e: Entity): boolean {
  const m = world.get(e, Melee);
  if (m === undefined || !m.stagger || !alive(world, e)) return false;
  m.swing = -1;
  m.struck = [];
  m.stun = clipLength(world, e, 'hurt', m.hurt);
  restart(world, e, 'hurt');
  world.emit(Staggered, { entity: e });
  return true;
}

/** The target's body radius on the ground: its character body's, or 0. */
const radiusOf = (world: World, e: Entity): number => world.get(e, CharacterBody)?.radius ?? 0;

/** Damages each hostile within reach and the arc that this swing has not struck yet. */
function strike(world: World, e: Entity): void {
  const m = world.get(e, Melee)!;
  const a = attackOf(world, e)!;
  const p = world.get(e, Transform)!.position;
  const fx = Math.sin(m.aim), fz = Math.cos(m.aim);
  const half = a.arc / 2;
  for (const target of world.query(Health, Transform)) {
    if (target === e || m.struck.includes(target) || !alive(world, target) || !hostile(world, e, target)) continue;
    const q = world.get(target, Transform)!.position;
    if (Math.abs(q.y - p.y) > a.height) continue;
    const dx = q.x - p.x, dz = q.z - p.z;
    const d = Math.hypot(dx, dz);
    if (d - radiusOf(world, target) > a.reach) continue;
    if (d > 1e-3) {
      const cos = Math.max(-1, Math.min(1, (dx * fx + dz * fz) / d));
      if (Math.acos(cos) > half) continue;
    }
    m.struck.push(target);
    const done = damage(world, target, a.damage, e);
    if (done <= 0) continue;
    world.emit(Struck, { attacker: e, target, amount: done });
    stagger(world, target);
  }
}

/** Counts down waits and staggers, advances swings and lands their hits, and keeps the walk and idle clips. */
export const meleeSystem = defineSystem({
  name: 'melee',
  stage: 'step',
  after: ['tps-actions'],
  run(world, dt) {
    for (const e of world.query(Melee, Transform)) {
      const m = world.get(e, Melee)!;
      if (world.get(e, Health)?.dead === true) {
        m.swing = -1;
        m.stun = 0;
        continue;
      }
      if (m.wait > 0) m.wait = m.wait - dt < EPSILON ? 0 : m.wait - dt;
      if (m.stun > 0) {
        m.stun = m.stun - dt < EPSILON ? 0 : m.stun - dt;
        if (m.stun === 0) restart(world, e, 'idle');
        continue;
      }
      if (m.swing < 0) {
        // Not fighting: walk or stand by how fast the body is asked to move.
        const body = world.get(e, CharacterBody);
        const a = world.get(e, Animator);
        if (a !== undefined && (a.state === 'idle' || a.state === 'walk')) {
          const moving = body !== undefined && Math.hypot(body.move.x, body.move.z) > 0.2;
          const state = moving ? 'walk' : 'idle';
          if (a.state !== state) restart(world, e, state);
        }
        continue;
      }
      const a = attackOf(world, e);
      if (a === undefined) { m.swing = -1; continue; }
      m.swing += dt;
      if (m.swing >= a.hitFrom * m.length - EPSILON && m.swing <= a.hitTo * m.length + EPSILON) strike(world, e);
      if (m.swing >= m.length - EPSILON) {
        m.swing = -1;
        m.struck = [];
        m.wait = a.cooldown;
        restart(world, e, 'idle');
      }
    }
  },
});
