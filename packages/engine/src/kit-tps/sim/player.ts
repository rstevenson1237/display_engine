// The third-person player in the sim (docs/design/E13-third-person-kit.md section 2): walking from camera-relative
// commands, turning to face its way or its locked target, swings, and target lock. The camera's yaw travels in the
// lock command, since the rig owns it (E6).

import { Vector3 } from 'three';
import {
  defineCommand, defineComponent, defineEvent, defineSystem, sameAtan2, sameCos, sameHypot, sameSin, setYaw, t, Transform, wrapAngle as wrap, type Entity, type World,
} from '../../core/index.ts';
import { CharacterBody } from '../../physics/index.ts';
import { alive, Died, guard, Health, hostile, PlayerDied } from '../../kit-common/sim/index.ts';
import { headingOf, headingTo, Melee, meleeAttack } from './melee.ts';

const deg = (d: number): number => (d * Math.PI) / 180;

/** The player's body: its camera rig, speeds and how far it locks on. */
export const TpsPlayer = defineComponent('TpsPlayer', {
  /** The `third-person-camera` record that follows it. */
  camera: t.ref('third-person-camera'),
  speed: t.num(5),
  /** How fast the body turns to face its way, in degrees a second. */
  turnRate: t.angle(deg(720)),
  /** The fraction of its speed it keeps while swinging. */
  swingSpeed: t.num(0.3),
  /** Metres within which a target can be locked; a target past 1.5 times this is let go. */
  lockRange: t.num(14),
  /** When the locked target dies, lock the next nearest. */
  relock: t.bool(true),
  player: t.int(0),
  dirX: t.num(0).state(),
  dirZ: t.num(0).state(),
  /** The heading the body faces: 0 along +z. */
  facing: t.angle(0).state(),
  placed: t.bool(false).state(),
  target: t.entity(),
  /** A dodge (kit review, 2026-12-10): metres a second, seconds it lasts, seconds of no damage, and the rest after. */
  dodgeSpeed: t.num(9),
  dodgeTime: t.num(0.35),
  dodgeGuard: t.num(0.3),
  dodgeRest: t.num(0.5),
  /** Seconds left in the dodge under way, and its direction. */
  dodging: t.num(0).state(),
  dodgeX: t.num(0).state(),
  dodgeZ: t.num(0).state(),
  /** Seconds before it can dodge again. */
  rest: t.num(0).state(),
});

/** A walking direction on the ground in world space, length at most 1, sent when it changes. */
export const TpsMove = defineCommand('tps-move', { x: t.num(0), z: t.num(0) });
export const TpsJump = defineCommand('tps-jump', {});
/** Swings at what the player faces, or at its locked target. */
export const TpsAttack = defineCommand('tps-attack', {});
/**
 * Locks the hostile nearest the camera's aim (yaw 0 looks along -z), or lets go of the one locked. With `step` +1 or
 * -1 while locked, moves the lock to the next target to the right or left of the one held, as the camera sees them.
 */
export const TpsLock = defineCommand('tps-lock', { yaw: t.angle(0), step: t.int(0) });
/** Dodges along a ground direction in world space; with none, steps back from the way it faces. */
export const TpsDodge = defineCommand('tps-dodge', { x: t.num(0), z: t.num(0) });

/** The player started a dodge: for sounds and animation. */
export const Dodged = defineEvent('dodged', { entity: t.entity() });

const dead = (world: World, e: Entity): boolean => world.get(e, Health)?.dead === true;

/** Living hostiles with health within `range` metres of the player. */
function candidates(world: World, player: Entity, range: number): { e: Entity; d: number; p: Vector3 }[] {
  const at = world.get(player, Transform)!.position;
  const out: { e: Entity; d: number; p: Vector3 }[] = [];
  for (const e of world.query(Health, Transform)) {
    if (e === player || !alive(world, e) || !hostile(world, player, e)) continue;
    const p = world.get(e, Transform)!.position;
    const d = sameHypot(p.x - at.x, p.z - at.z);
    if (d <= range) out.push({ e, d, p });
  }
  return out;
}

/**
 * The hostile a lock along camera `yaw` takes: the one whose direction is nearest the aim, with distance as a smaller
 * part of the score. With no yaw, the nearest. 0 when none is within `lock-range`.
 */
export function lockTarget(world: World, player: Entity, yaw?: number): Entity {
  const p = world.get(player, TpsPlayer);
  if (p === undefined) return 0;
  const at = world.get(player, Transform)!.position;
  let best: Entity = 0, bestScore = Infinity;
  for (const c of candidates(world, player, p.lockRange)) {
    let score = c.d / p.lockRange;
    if (yaw !== undefined) {
      // A camera at `yaw` looks along heading yaw + π.
      score = Math.abs(wrap(headingTo(at, c.p) - (yaw + Math.PI))) + score * 0.5;
    }
    if (score < bestScore) { best = c.e; bestScore = score; }
  }
  return best;
}

/**
 * The next hostile to the right (`step` +1) or left (-1) of the locked one, as a camera at `yaw` sees them, wrapping
 * round. The locked one when it is the only one; 0 when nothing is locked.
 */
export function switchTarget(world: World, player: Entity, yaw: number, step: number): Entity {
  const p = world.get(player, TpsPlayer);
  if (p === undefined || p.target === 0 || !alive(world, p.target)) return 0;
  const at = world.get(player, Transform)!.position;
  // Angle from the aim: a target to the camera's right has a smaller one.
  const angle = (q: Vector3): number => wrap(headingTo(at, q) - (yaw + Math.PI));
  const now = angle(world.get(p.target, Transform)!.position);
  const others = candidates(world, player, p.lockRange).filter((c) => c.e !== p.target)
    .map((c) => ({ e: c.e, a: angle(c.p) }));
  if (others.length === 0) return p.target;
  const right = step > 0;
  const ahead = others.filter((o) => (right ? o.a < now : o.a > now));
  const pool = ahead.length > 0 ? ahead : others;
  // The nearest in angle on that side; with none there, wrap round to the farthest on the other side.
  const pick = right
    ? pool.reduce((b, o) => (o.a > b.a || (o.a === b.a && o.e < b.e) ? o : b))
    : pool.reduce((b, o) => (o.a < b.a || (o.a === b.a && o.e < b.e) ? o : b));
  return pick.e;
}

export const tpsMoveSystem = defineSystem({
  name: 'tps-move',
  stage: 'step',
  run(world, dt) {
    const moves = world.commands(TpsMove);
    const jumps = world.commands(TpsJump);
    const dodges = world.commands(TpsDodge);
    for (const e of world.query(TpsPlayer, CharacterBody, Transform)) {
      const p = world.get(e, TpsPlayer)!;
      const body = world.get(e, CharacterBody)!;
      const tr = world.get(e, Transform)!;
      if (!p.placed) { p.facing = headingOf(world, e); p.placed = true; }
      for (const c of moves) {
        if (c.player !== p.player) continue;
        const length = sameHypot(c.data.x, c.data.z);
        const k = length > 1 ? 1 / length : 1;
        p.dirX = c.data.x * k;
        p.dirZ = c.data.z * k;
      }
      if (dead(world, e)) { body.move.set(0, 0, 0); p.dodging = 0; continue; }
      const m = world.get(e, Melee);
      const swinging = m !== undefined && m.swing >= 0;
      const stunned = m !== undefined && m.stun > 0;
      if (p.rest > 0) p.rest = Math.max(0, p.rest - dt);
      const dodge = dodges.find((c) => c.player === p.player);
      if (dodge !== undefined && p.dodging <= 0 && p.rest <= 0 && !swinging && !stunned && body.grounded) {
        const length = sameHypot(dodge.data.x, dodge.data.z);
        // No direction: straight back from the way it faces.
        const x = length > 0 ? dodge.data.x / length : -sameSin(p.facing);
        const z = length > 0 ? dodge.data.z / length : -sameCos(p.facing);
        p.dodgeX = x;
        p.dodgeZ = z;
        p.dodging = p.dodgeTime;
        p.rest = p.dodgeTime + p.dodgeRest;
        guard(world, e, p.dodgeGuard);
        world.emit(Dodged, { entity: e });
      }
      if (p.dodging > 0) {
        p.dodging = Math.max(0, p.dodging - dt);
        body.move.set(p.dodgeX * p.dodgeSpeed, 0, p.dodgeZ * p.dodgeSpeed);
        setYaw(tr.rotation, p.facing);
        continue;
      }
      const speed = stunned ? 0 : p.speed * (swinging ? p.swingSpeed : 1);
      body.move.set(p.dirX * speed, 0, p.dirZ * speed);
      if (!swinging && !stunned && jumps.some((c) => c.player === p.player) && body.grounded) body.jump = true;
      // Face the locked target, else the way it walks. A swing holds the facing it started with.
      if (!swinging && !stunned) {
        let want = p.facing;
        if (p.target !== 0 && alive(world, p.target)) want = headingTo(tr.position, world.get(p.target, Transform)!.position);
        else if (p.dirX !== 0 || p.dirZ !== 0) want = sameAtan2(p.dirX, p.dirZ);
        const gap = wrap(want - p.facing);
        const step = p.turnRate * dt;
        p.facing = Math.abs(gap) <= step ? want : wrap(p.facing + Math.sign(gap) * step);
      }
      setYaw(tr.rotation, swinging ? m.aim : p.facing);
    }
  },
});

export const tpsActionsSystem = defineSystem({
  name: 'tps-actions',
  stage: 'step',
  after: ['tps-move'],
  run(world) {
    const attacks = world.commands(TpsAttack);
    const locks = world.commands(TpsLock);
    if (attacks.length === 0 && locks.length === 0) return;
    for (const e of world.query(TpsPlayer, Transform)) {
      const p = world.get(e, TpsPlayer)!;
      if (dead(world, e)) continue;
      const lock = locks.find((c) => c.player === p.player);
      if (lock !== undefined) {
        if (lock.data.step !== 0 && p.target !== 0) p.target = switchTarget(world, e, lock.data.yaw, lock.data.step);
        else if (lock.data.step !== 0) p.target = lockTarget(world, e, lock.data.yaw);
        else p.target = p.target !== 0 ? 0 : lockTarget(world, e, lock.data.yaw);
      }
      if (!attacks.some((c) => c.player === p.player)) continue;
      // A locked player swings straight at its target.
      if (p.target !== 0 && alive(world, p.target)) {
        p.facing = headingTo(world.get(e, Transform)!.position, world.get(p.target, Transform)!.position);
      }
      if (meleeAttack(world, e, p.facing)) setYaw(world.get(e, Transform)!.rotation, p.facing);
    }
  },
});

/** Lets go of a dead or distant target; with `relock`, a dead one's place goes to the next nearest. */
export const tpsLockSystem = defineSystem({
  name: 'tps-lock',
  stage: 'after',
  run(world) {
    for (const e of world.query(TpsPlayer, Transform)) {
      const p = world.get(e, TpsPlayer)!;
      if (p.target === 0) continue;
      if (dead(world, e)) { p.target = 0; continue; }
      const gone = !alive(world, p.target);
      const far = !gone && world.get(p.target, Transform)!.position.distanceTo(world.get(e, Transform)!.position)
        > p.lockRange * 1.5;
      if (!gone && !far) continue;
      p.target = gone && p.relock ? lockTarget(world, e) : 0;
    }
  },
});

export const tpsDeathsSystem = defineSystem({
  name: 'tps-deaths',
  stage: 'after',
  run(world) {
    for (const ev of world.events(Died)) {
      if (world.get(ev.entity, TpsPlayer) !== undefined) world.emit(PlayerDied, { entity: ev.entity });
    }
  },
});
