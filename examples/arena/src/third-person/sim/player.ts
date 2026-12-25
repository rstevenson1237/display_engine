// The player's body, moved by commands: walking, turning, jumping, dodging, the lock and asking for swings.

import { defineSystem, sameAtan2, sameCos, sameHypot, sameSin, setYaw, Transform, type Entity, type World } from 'display-engine/core';
import { CharacterBody } from 'display-engine/physics';
import { alive, guard } from 'display-engine/kit-common/sim';
import { Dodged, TpsAttack, TpsDodge, TpsJump, TpsLock, TpsMove } from 'display-engine/contracts/third-person/sim';
import { Melee, TpsPlayer } from './components.ts';
import { headingOf, headingTo, ticksOf, turnTowards } from './ground.ts';
import { changeLock, keepLock } from './lock.ts';
import { attack, dodging, doing, fighter, maySwing } from './melee.ts';

/** The heading to the locked target, or undefined with none held. */
function targetHeading(world: World, e: Entity): number | undefined {
  const at = world.get(world.get(e, TpsPlayer)!.target, Transform)?.position;
  return at === undefined ? undefined : headingTo(world.get(e, Transform)!.position, at);
}

/** The heading it walks, or undefined while it stands. */
function walkHeading(world: World, e: Entity): number | undefined {
  const p = world.get(e, TpsPlayer)!;
  return p.dirX === 0 && p.dirZ === 0 ? undefined : sameAtan2(p.dirX, p.dirZ);
}

function dodge(world: World, e: Entity, x: number, z: number): void {
  const p = world.get(e, TpsPlayer)!;
  const length = sameHypot(x, z);
  if (length > 1e-6) {
    p.dodgeX = x / length;
    p.dodgeZ = z / length;
  } else {
    const facing = headingOf(world, e);
    p.dodgeX = -sameSin(facing);
    p.dodgeZ = -sameCos(facing);
  }
  p.dodgeEnd = world.tick + ticksOf(world, p.dodgeTime);
  p.dodgeReady = p.dodgeEnd + ticksOf(world, p.dodgeRest);
  p.queued = false;
  guard(world, e, p.dodgeGuard);
  world.emit(Dodged, { entity: e });
}

/**
 * An attack asked for a moment too early, while the last swing is past its window, cooling down, or during a dodge, is
 * kept and starts as soon as it may. Earlier in a swing, or while staggered, it is ignored.
 */
function askSwing(world: World, e: Entity): void {
  const f = fighter(world, e);
  if (f === undefined || f.doing === 'staggered' || f.threatens) return;
  world.get(e, TpsPlayer)!.queued = true;
}

/** Where the body turns to now, or undefined to keep its heading. */
function wantedHeading(world: World, e: Entity): number | undefined {
  if (doing(world, e) === 'swinging') return world.get(e, Melee)!.aim;
  if (doing(world, e) === 'staggered' || dodging(world, e)) return undefined;
  return targetHeading(world, e) ?? walkHeading(world, e);
}

export const playerSystem = defineSystem({
  name: 'tps-player',
  stage: 'step',
  run(world, dt) {
    const moves = world.commands(TpsMove), locks = world.commands(TpsLock), jumps = world.commands(TpsJump);
    const attacks = world.commands(TpsAttack), dodges = world.commands(TpsDodge);
    for (const e of world.query(TpsPlayer, CharacterBody, Transform)) {
      const p = world.get(e, TpsPlayer)!;
      const body = world.get(e, CharacterBody)!;
      const mine = (c: { player: number }): boolean => c.player === p.player;
      if (!alive(world, e)) {
        p.dirX = p.dirZ = 0;
        p.target = 0;
        p.queued = false;
        p.dodgeEnd = 0;
        body.move.set(0, 0, 0);
        body.jump = false;
        continue;
      }
      for (const c of moves) {
        if (!mine(c)) continue;
        const k = 1 / Math.max(1, sameHypot(c.data.x, c.data.z));
        p.dirX = c.data.x * k;
        p.dirZ = c.data.z * k;
      }
      keepLock(world, e);
      for (const c of locks) if (mine(c)) changeLock(world, e, c.data.yaw, c.data.step);

      const asked = dodges.find(mine);
      const busy = (): boolean => doing(world, e) === 'swinging' || doing(world, e) === 'staggered' || dodging(world, e);
      if (asked !== undefined && !busy() && world.tick >= p.dodgeReady && body.grounded) {
        dodge(world, e, asked.data.x, asked.data.z);
      }
      if (attacks.some(mine)) askSwing(world, e);
      if (p.queued && maySwing(world, e)) {
        p.queued = false;
        // At the target, or the way it is turning to walk, even when the body has not finished turning there.
        attack(world, e, targetHeading(world, e) ?? walkHeading(world, e));
      }
      if (jumps.some(mine) && !busy() && body.grounded) body.jump = true;

      const now = doing(world, e);
      if (now === 'staggered') {
        body.move.set(0, 0, 0);
      } else if (dodging(world, e)) {
        body.move.set(p.dodgeX * p.dodgeSpeed, 0, p.dodgeZ * p.dodgeSpeed);
      } else {
        const speed = p.speed * (now === 'swinging' ? p.swingSpeed : 1);
        body.move.set(p.dirX * speed, 0, p.dirZ * speed);
      }
      const wanted = wantedHeading(world, e);
      if (wanted !== undefined) {
        setYaw(world.get(e, Transform)!.rotation, turnTowards(headingOf(world, e), wanted, p.turnRate * dt));
      }
    }
  },
});
