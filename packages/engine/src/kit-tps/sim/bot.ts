// A scripted third-person player (docs/design/E13-third-person-kit.md section 4): a command source like the page's
// controls. It locks the nearest enemy, closes in, swings when in reach, and steps back out of reach of any enemy whose
// swing has started and whose arc it stands in. It keeps no clock and no random numbers, so the same world gives the
// same commands; tests run it every tick, a page once a frame.

import { Transform, type CommandType, type Entity, type Schema, type World } from '../../core/index.ts';
import { findByName } from '../../content/index.ts';
import { CharacterBody } from '../../physics/index.ts';
import { alive, Health } from '../../kit-common/sim/index.ts';
import { attackOf, headingTo, Melee, swingThreatens } from './melee.ts';
import { TpsAttack, TpsLock, TpsMove, TpsPlayer } from './player.ts';
import { TpsEnemy } from './enemy.ts';

export type TpsBotSend = <S extends Schema>(type: CommandType<S>, data: Record<string, unknown>) => void;

export interface TpsBotOptions {
  /** The player's name. Default `player`. */
  player?: string;
  /** Metres beyond an enemy's reach it backs off to when that enemy swings. Default 0.9. */
  margin?: number;
  /** Where it waits between waves, as x and z. Default the origin. */
  home?: [number, number];
  /** Seconds into an enemy's swing before it reacts, as a person would. Default 0.15. */
  react?: number;
}

export type TpsBotState = 'waiting' | 'closing' | 'attacking' | 'dodging' | 'dead';

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

export class TpsBot {
  state: TpsBotState = 'waiting';
  /** The camera yaw it would have: behind the player, looking at its target. A page turns its camera to it. */
  yaw = 0;
  /** What it did, for checks: locks sent, swings started and steps away from a swing. */
  readonly counts = { locks: 0, attacks: 0, dodges: 0 };
  readonly #o: Required<TpsBotOptions>;
  #move = [Number.NaN, Number.NaN];
  #lockedAt = -100;
  #dodging = false;

  constructor(options: TpsBotOptions = {}) {
    this.#o = { player: 'player', margin: 0.9, home: [0, 0], react: 0.15, ...options };
  }

  /** Reads the world and sends this tick's commands. */
  step(world: World, send: TpsBotSend): void {
    const player = findByName(world, this.#o.player);
    if (player === 0 || !alive(world, player) || world.get(player, TpsPlayer) === undefined) {
      this.state = 'dead';
      this.#walk(send, 0, 0);
      return;
    }
    const p = world.get(player, TpsPlayer)!;
    const at = world.get(player, Transform)!.position;
    const radius = world.get(player, CharacterBody)?.radius ?? 0.3;

    // Step away from the swings that can still land: away from all of them at once.
    let ax = 0, az = 0, threats = 0;
    for (const e of world.query(TpsEnemy, Melee, Transform)) {
      if (!alive(world, e) || !swingThreatens(world, e) || world.get(e, Melee)!.swing < this.#o.react) continue;
      const a = attackOf(world, e)!;
      const q = world.get(e, Transform)!.position;
      const dx = at.x - q.x, dz = at.z - q.z;
      const d = Math.hypot(dx, dz);
      if (d - radius > a.reach + this.#o.margin) continue;
      const off = Math.abs(wrap(Math.atan2(dx, dz) - world.get(e, Melee)!.aim));
      if (off > a.arc / 2 + 0.6) continue;
      ax += dx / Math.max(d, 1e-3);
      az += dz / Math.max(d, 1e-3);
      threats++;
    }
    if (threats > 0 && Math.hypot(ax, az) > 1e-3) {
      if (!this.#dodging) this.counts.dodges++;
      this.#dodging = true;
      this.state = 'dodging';
      const length = Math.hypot(ax, az);
      this.#walk(send, ax / length, az / length);
      return;
    }
    this.#dodging = false;

    const nearest = this.#nearestEnemy(world, player);
    if (nearest === 0) {
      this.state = 'waiting';
      const [hx, hz] = this.#o.home;
      const d = Math.hypot(hx - at.x, hz - at.z);
      if (d > 0.5) this.#walk(send, (hx - at.x) / d, (hz - at.z) / d);
      else this.#walk(send, 0, 0);
      return;
    }
    // Lock on when nothing is locked; the lock lands in the next tick.
    if ((p.target === 0 || !alive(world, p.target)) && world.tick - this.#lockedAt > 3) {
      const q = world.get(nearest, Transform)!.position;
      this.yaw = headingTo(at, q) - Math.PI;
      send(TpsLock, { yaw: this.yaw });
      this.#lockedAt = world.tick;
      this.counts.locks++;
    }
    const target = p.target !== 0 && alive(world, p.target) ? p.target : nearest;
    const q = world.get(target, Transform)!.position;
    this.yaw = headingTo(at, q) - Math.PI;
    const d = Math.hypot(q.x - at.x, q.z - at.z);
    const reach = attackOf(world, player)?.reach ?? 1.5;
    const targetRadius = world.get(target, CharacterBody)?.radius ?? 0;
    if (d - targetRadius > reach * 0.75) {
      this.state = 'closing';
      this.#walk(send, (q.x - at.x) / d, (q.z - at.z) / d);
      return;
    }
    this.state = 'attacking';
    this.#walk(send, 0, 0);
    const m = world.get(player, Melee);
    if (m !== undefined && m.swing < 0 && m.stun === 0 && m.wait === 0 && p.target === target) {
      send(TpsAttack, {});
      this.counts.attacks++;
    }
  }

  /** The nearest living enemy, or 0. */
  #nearestEnemy(world: World, player: Entity): Entity {
    const at = world.get(player, Transform)!.position;
    let best: Entity = 0, bestD = Infinity;
    for (const e of world.query(TpsEnemy, Transform)) {
      if (!alive(world, e) || world.get(e, Health)?.dead === true) continue;
      const q = world.get(e, Transform)!.position;
      const d = Math.hypot(q.x - at.x, q.z - at.z);
      if (d < bestD) { best = e; bestD = d; }
    }
    return best;
  }

  /** Sends a walking direction when it changes, rounded as the page's controls round it. */
  #walk(send: TpsBotSend, x: number, z: number): void {
    const rx = Math.round(x * 1000) / 1000, rz = Math.round(z * 1000) / 1000;
    if (rx === this.#move[0] && rz === this.#move[1]) return;
    this.#move = [rx, rz];
    send(TpsMove, { x: rx, z: rz });
  }
}
