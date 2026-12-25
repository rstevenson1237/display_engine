// A scripted third-person player: a command source like the page's controls. It locks the nearest enemy, closes in,
// swings when in reach, and steps back out of reach of any enemy whose swing has started and whose arc it stands in. It
// keeps no clock and no random numbers, so the same world gives the same commands; tests run it every tick, a page once
// a frame. It sees a module only through the contract, so it plays any module that follows it (E23).

import {
  sameAtan2, sameHypot, Transform, wrapAngle as wrap, type CommandType, type Entity, type Schema, type World,
} from '../../../core/index.ts';
import { contentOf, findByName } from '../../../content/index.ts';
import { CharacterBody } from '../../../physics/index.ts';
import { alive } from '../../../kit-common/sim/index.ts';
import { MeleeAttackKind, TpsAttack, TpsLock, TpsMove, type ThirdPersonSim } from './names.ts';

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

/** The heading from one point to another on the ground: 0 along +z. */
const headingTo = (from: { x: number; z: number }, to: { x: number; z: number }): number =>
  sameAtan2(to.x - from.x, to.z - from.z);

export class ThirdPersonBot {
  state: TpsBotState = 'waiting';
  /** The camera yaw it would have: behind the player, looking at its target. A page turns its camera to it. */
  yaw = 0;
  /** What it did, for checks: locks sent, swings started and steps away from a swing. */
  readonly counts = { locks: 0, attacks: 0, dodges: 0 };
  readonly #m: ThirdPersonSim;
  readonly #o: Required<TpsBotOptions>;
  #move = [Number.NaN, Number.NaN];
  #lockedAt = -100;
  #dodging = false;

  constructor(module: ThirdPersonSim, options: TpsBotOptions = {}) {
    this.#m = module;
    this.#o = { player: 'player', margin: 0.9, home: [0, 0], react: 0.15, ...options };
  }

  /** Reads the world and sends this tick's commands. */
  step(world: World, send: TpsBotSend): void {
    const player = findByName(world, this.#o.player);
    if (player === 0 || !alive(world, player) || !world.has(player, this.#m.Player)) {
      this.state = 'dead';
      this.#walk(send, 0, 0);
      return;
    }
    const held = this.#m.target(world, player);
    const at = world.get(player, Transform)!.position;
    const radius = world.get(player, CharacterBody)?.radius ?? 0.3;

    // Step away from the swings that can still land: away from all of them at once.
    let ax = 0, az = 0, threats = 0;
    for (const e of world.query(this.#m.Enemy, this.#m.Melee, Transform)) {
      const f = this.#m.fighter(world, e);
      const a = this.#attack(world, e);
      if (!alive(world, e) || f === undefined || a === undefined || !f.threatens || f.seconds < this.#o.react) continue;
      const q = world.get(e, Transform)!.position;
      const dx = at.x - q.x, dz = at.z - q.z;
      const d = sameHypot(dx, dz);
      if (d - radius > a.reach + this.#o.margin) continue;
      const off = Math.abs(wrap(sameAtan2(dx, dz) - f.aim));
      if (off > a.arc / 2 + 0.6) continue;
      ax += dx / Math.max(d, 1e-3);
      az += dz / Math.max(d, 1e-3);
      threats++;
    }
    if (threats > 0 && sameHypot(ax, az) > 1e-3) {
      if (!this.#dodging) this.counts.dodges++;
      this.#dodging = true;
      this.state = 'dodging';
      const length = sameHypot(ax, az);
      this.#walk(send, ax / length, az / length);
      return;
    }
    this.#dodging = false;

    const nearest = this.#nearestEnemy(world, player);
    if (nearest === 0) {
      this.state = 'waiting';
      const [hx, hz] = this.#o.home;
      const d = sameHypot(hx - at.x, hz - at.z);
      if (d > 0.5) this.#walk(send, (hx - at.x) / d, (hz - at.z) / d);
      else this.#walk(send, 0, 0);
      return;
    }
    // Lock on when nothing is locked; the lock lands in the next tick.
    if ((held === 0 || !alive(world, held)) && world.tick - this.#lockedAt > 3) {
      const q = world.get(nearest, Transform)!.position;
      this.yaw = headingTo(at, q) - Math.PI;
      send(TpsLock, { yaw: this.yaw });
      this.#lockedAt = world.tick;
      this.counts.locks++;
    }
    const target = held !== 0 && alive(world, held) ? held : nearest;
    const q = world.get(target, Transform)!.position;
    this.yaw = headingTo(at, q) - Math.PI;
    const d = sameHypot(q.x - at.x, q.z - at.z);
    const reach = this.#attack(world, player)?.reach ?? 1.5;
    const targetRadius = world.get(target, CharacterBody)?.radius ?? 0;
    if (d - targetRadius > reach * 0.75) {
      this.state = 'closing';
      this.#walk(send, (q.x - at.x) / d, (q.z - at.z) / d);
      return;
    }
    this.state = 'attacking';
    this.#walk(send, 0, 0);
    if (this.#m.fighter(world, player)?.doing === 'free' && held === target) {
      send(TpsAttack, {});
      this.counts.attacks++;
    }
  }

  /** The attack record a fighter holds. */
  #attack(world: World, e: Entity) {
    const id = (world.get(e, this.#m.Melee) as { attack: string } | undefined)?.attack ?? '';
    return id === '' ? undefined : contentOf(world).content.get(MeleeAttackKind, id);
  }

  /** The nearest living enemy, or 0. */
  #nearestEnemy(world: World, player: Entity): Entity {
    const at = world.get(player, Transform)!.position;
    let best: Entity = 0, bestD = Infinity;
    for (const e of world.query(this.#m.Enemy, Transform)) {
      if (!alive(world, e)) continue;
      const q = world.get(e, Transform)!.position;
      const d = sameHypot(q.x - at.x, q.z - at.z);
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
