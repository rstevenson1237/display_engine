// A scripted first-person player that crosses a level (docs/design/E12-levels-from-maps.md section 7): the E11 crypt
// bot's moves (walk, shoot any enemy it sees, use doors) along a path the nav grid finds to a goal, so it crosses a
// level it has never seen, such as a dungeon built from a map. It is a command source like the page's controls: it
// reads the world and sends the kit's commands, and keeps no clock and no random numbers, so the same world gives the
// same commands. Tests run it every tick, a page once a frame. It sees a module only through the contract, so it plays any
// module that follows it, and it shoots at whatever is hostile, so it fights any enemies
// (docs/design/E33-first-person-modules.md section 2).

import { Vector3 } from 'three';
import {
  sameAtan2, sameHypot, Transform, type CommandType, type Entity, type Schema, type World,
} from '../../../core/index.ts';
import { findByName, LevelAnchors, LevelState } from '../../../content/index.ts';
import { physicsOf } from '../../../physics/index.ts';
import { navOf, type GridPoint } from '../../../nav/index.ts';
import { alive, Armed, Door, Health, hostile } from '../../../kit-common/sim/index.ts';
import { FpsFire, FpsMove, FpsUse, type FpsPlayerSim } from './names.ts';

export type BotSend = <S extends Schema>(type: CommandType<S>, data: Record<string, unknown>) => void;

export interface FpsBotOptions {
  /** The player's name. Default `player`. */
  player?: string;
  /** The anchor it walks to. Default `far`. */
  goal?: string;
  /** Metres from a waypoint that count as there. Default 0.35. */
  near?: number;
  /** Metres within which it shoots an enemy it can see; 0 never shoots. Default 12. */
  sight?: number;
  /** Ticks between new paths. Default 30. */
  replan?: number;
}

export type BotState = 'walking' | 'opening' | 'fighting' | 'arrived' | 'lost';

const CHEST = 1.1;
const eye = new Vector3();
const to = new Vector3();
const dir = new Vector3();

export class FirstPersonBot {
  state: BotState = 'walking';
  /** The last aim, which a page turns its camera to. */
  yaw = 0;
  pitch = 0;
  /** Doors it has used, so it uses each once. */
  readonly used = new Set<Entity>();
  readonly #m: FpsPlayerSim;
  readonly #o: Required<FpsBotOptions>;
  #path: GridPoint[] = [];
  #at = 0;
  #planned = -1;
  #level = '';
  #goal = new Vector3();
  #move = [Number.NaN, Number.NaN];

  constructor(module: FpsPlayerSim, options: FpsBotOptions = {}) {
    this.#m = module;
    this.#o = { player: 'player', goal: 'far', near: 0.35, sight: 12, replan: 30, ...options };
  }

  /** Walks to another anchor from the next step. */
  goTo(anchor: string): void {
    this.#o.goal = anchor;
    this.#planned = -1;
    this.state = 'walking';
  }

  /** Reads the world and sends this tick's commands. */
  step(world: World, send: BotSend): void {
    const player = findByName(world, this.#o.player);
    if (player === 0 || !alive(world, player) || !world.has(player, this.#m.Player)) {
      this.#walk(send, 0, 0);
      return;
    }
    const at = world.get(player, Transform)!.position;
    eye.copy(at).setY(at.y + this.#m.eyeHeight(world, player));

    // Shoot first: any enemy in sight.
    const target = this.#o.sight > 0 ? this.#visibleEnemy(world, player) : 0;
    if (target !== 0) {
      this.state = 'fighting';
      this.#aimAt(world.get(target, Transform)!.position, CHEST);
      this.#walk(send, 0, 0);
      if (world.get(player, Armed)?.wait === 0) send(FpsFire, { yaw: this.yaw, pitch: this.pitch });
      return;
    }

    const goal = world.resource(LevelAnchors).get(this.#o.goal);
    if (goal === undefined) { this.state = 'lost'; this.#walk(send, 0, 0); return; }
    const level = world.resource(LevelState).level;
    if (this.#planned < 0 || level !== this.#level || !goal.equals(this.#goal) || world.tick - this.#planned >= this.#o.replan) {
      this.#plan(world, at, goal);
      this.#level = level;
    }
    if (sameHypot(goal.x - at.x, goal.z - at.z) <= this.#o.near * 2) {
      this.state = 'arrived';
      this.#walk(send, 0, 0);
      return;
    }

    // A shut door in the way: use it, then wait while it rises.
    const door = this.#doorAhead(world, player, at);
    if (door !== 0) {
      this.state = 'opening';
      this.#walk(send, 0, 0);
      if (!this.used.has(door)) {
        this.#aimAt(world.get(door, Transform)!.position, 1.2);
        send(FpsUse, { yaw: this.yaw, pitch: this.pitch });
        this.used.add(door);
      }
      return;
    }

    while (this.#at < this.#path.length) {
      const p = this.#path[this.#at]!;
      if (sameHypot(p.x - at.x, p.z - at.z) <= this.#o.near) { this.#at++; continue; }
      this.state = 'walking';
      this.#walkTo(send, at, p.x, p.z);
      return;
    }
    if (this.#path.length === 0) { this.state = 'lost'; this.#walk(send, 0, 0); return; }
    this.#walkTo(send, at, goal.x, goal.z);
  }

  #plan(world: World, at: Vector3, goal: Vector3): void {
    this.#planned = world.tick;
    this.#goal.copy(goal);
    const grid = navOf(world).gridAt(at.x, at.z);
    this.#path = grid?.findPath(at.x, at.z, goal.x, goal.z) ?? [];
    this.#at = 0;
  }

  /** A door that is not open, within two metres along the way it walks. */
  #doorAhead(world: World, player: Entity, at: Vector3): Entity {
    const next = this.#path[this.#at];
    if (next === undefined) return 0;
    dir.set(next.x - at.x, 0, next.z - at.z);
    if (dir.lengthSq() < 1e-6) return 0;
    dir.normalize();
    const hit = physicsOf(world).ray(eye.clone().setY(at.y + 1), dir, 2, { exclude: player });
    if (!hit || hit.entity === 0) return 0;
    const door = world.get(hit.entity, Door);
    if (door === undefined || (door.open && door.amount > 0.95)) return 0;
    return hit.entity;
  }

  #aimAt(p: Vector3, lift: number): void {
    to.copy(p).setY(p.y + lift).sub(eye);
    this.yaw = sameAtan2(-to.x, -to.z);
    this.pitch = sameAtan2(to.y, sameHypot(to.x, to.z));
  }

  #walkTo(send: BotSend, at: Vector3, x: number, z: number): void {
    const dx = x - at.x, dz = z - at.z;
    const d = sameHypot(dx, dz);
    if (d < 1e-6) { this.#walk(send, 0, 0); return; }
    this.yaw = sameAtan2(-dx, -dz);
    this.pitch = 0;
    this.#walk(send, dx / d, dz / d);
  }

  /** Sends a walking direction when it changes, rounded as the page's controls round it. */
  #walk(send: BotSend, x: number, z: number): void {
    const rx = Math.round(x * 1000) / 1000, rz = Math.round(z * 1000) / 1000;
    if (rx === this.#move[0] && rz === this.#move[1]) return;
    this.#move = [rx, rz];
    send(FpsMove, { x: rx, z: rz });
  }

  /** The nearest living hostile with a clear line from the eye to its chest, within sight, or 0. */
  #visibleEnemy(world: World, player: Entity): Entity {
    let best: Entity = 0, bestD = this.#o.sight;
    for (const e of world.query(Health, Transform)) {
      if (!alive(world, e) || !hostile(world, player, e)) continue;
      const p = world.get(e, Transform)!.position;
      to.copy(p).setY(p.y + CHEST).sub(eye);
      const d = to.length();
      if (d >= bestD) continue;
      const hit = physicsOf(world).ray(eye, to.normalize(), d + 0.5, { exclude: player });
      if (hit?.entity === e) { best = e; bestD = d; }
    }
    return best;
  }
}
