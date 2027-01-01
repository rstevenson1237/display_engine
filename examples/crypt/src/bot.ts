// The crypt's scripted player (docs/design/E11-first-person-kit.md section 5): a command source like the page's
// controls. Each call reads the world and sends the kit's commands: walk in, shoot every keeper it can see, take the
// key, open the vault door and walk out. It keeps no clock and no random numbers, so the same world gives the same
// commands; the Node test runs it every tick, the page once a frame.

import { Vector3 } from 'three';
import { Transform, type CommandType, type Entity, type Schema, type World } from 'display-engine/core';
import { findByName } from 'display-engine/content';
import { physicsOf } from 'display-engine/physics';
import { alive, Armed, Collector, Door, Health } from 'display-engine/kit-common/sim';
import { FpsFire, FpsMove, FpsUse } from 'display-engine/contracts/first-person/sim';
import { firstPerson } from './first-person.ts';

export type Send = <S extends Schema>(type: CommandType<S>, data: Record<string, unknown>) => void;

type Phase = 'enter' | 'fight' | 'loot' | 'door' | 'exit' | 'done';

/** Where the bot walks in each phase, as x and z on the floor. */
const ROUTE: Record<Phase, [number, number][]> = {
  enter: [[0, 9], [0, 3]],
  fight: [],
  loot: [[0, 0], [2.4, -5.5], [5.5, -9.35]],
  door: [[2.4, -9.6], [0, -10.6]],
  exit: [[0, -14], [0, -18]],
  done: [],
};
/** Metres from a waypoint that count as there. */
const NEAR = 0.3;
/** Metres within which the bot shoots at a keeper it can see. */
const SIGHT = 12;
/** The height on a keeper the bot aims at. */
const CHEST = 1.1;
const DOOR_AIM = new Vector3(0, 1.4, -12);

const eye = new Vector3();
const to = new Vector3();

export class CryptBot {
  phase: Phase = 'enter';
  /** The last aim, which the page turns its camera to. */
  yaw = 0;
  pitch = 0;
  #waypoint = 0;
  #move = [Number.NaN, Number.NaN];
  #used = false;

  /** Reads the world and sends this tick's commands. */
  step(world: World, send: Send): void {
    const player = findByName(world, 'player');
    if (player === 0 || !alive(world, player) || !world.has(player, firstPerson.player.Player)) {
      this.#walk(send, 0, 0);
      return;
    }
    const at = world.get(player, Transform)!.position;
    eye.copy(at).setY(at.y + firstPerson.player.eyeHeight(world, player));

    // Shoot first: any keeper in sight, in any phase.
    const target = this.#visibleEnemy(world, player);
    if (target !== 0) {
      if (this.phase === 'enter') this.phase = 'fight';
      this.#aim(world.get(target, Transform)!.position, CHEST);
      this.#walk(send, 0, 0);
      if (world.get(player, Armed)!.wait === 0) send(FpsFire, { yaw: this.yaw, pitch: this.pitch });
      return;
    }
    if (this.phase === 'fight') {
      const left = this.#nearestEnemy(world, at);
      if (left === 0) this.#next('loot');
      else {
        // Out of sight: walk toward it until it shows.
        const p = world.get(left, Transform)!.position;
        this.#walkTo(send, at, p.x, p.z);
        return;
      }
    }
    if (this.phase === 'loot' && world.get(player, Collector)!.items.includes('crypt-key')) this.#next('door');
    if (this.phase === 'door' && this.#used) {
      const door = findByName(world, 'vault-door');
      if (world.get(door, Door)?.open === true) this.#next('exit');
    }
    const route = ROUTE[this.phase];
    while (this.#waypoint < route.length) {
      const [x, z] = route[this.#waypoint]!;
      if (Math.hypot(x - at.x, z - at.z) <= NEAR) { this.#waypoint++; continue; }
      this.#walkTo(send, at, x, z);
      return;
    }
    this.#walk(send, 0, 0);
    if (this.phase === 'enter') this.phase = 'fight';
    if (this.phase === 'door' && !this.#used) {
      this.#aim(DOOR_AIM, 0);
      send(FpsUse, { yaw: this.yaw, pitch: this.pitch });
      this.#used = true;
    }
    if (this.phase === 'exit') this.phase = 'done';
  }

  #next(phase: Phase): void {
    this.phase = phase;
    this.#waypoint = 0;
  }

  /** Points the aim from the eye at a point `lift` metres above `p`. */
  #aim(p: Vector3, lift: number): void {
    to.copy(p).setY(p.y + lift).sub(eye);
    this.yaw = Math.atan2(-to.x, -to.z);
    this.pitch = Math.atan2(to.y, Math.hypot(to.x, to.z));
  }

  #walkTo(send: Send, at: Vector3, x: number, z: number): void {
    const dx = x - at.x, dz = z - at.z;
    const d = Math.hypot(dx, dz);
    this.yaw = Math.atan2(-dx, -dz);
    this.pitch = 0;
    this.#walk(send, dx / d, dz / d);
  }

  /** Sends a walking direction when it changes, rounded as the page's controls round it. */
  #walk(send: Send, x: number, z: number): void {
    const rx = Math.round(x * 1000) / 1000, rz = Math.round(z * 1000) / 1000;
    if (rx === this.#move[0] && rz === this.#move[1]) return;
    this.#move = [rx, rz];
    send(FpsMove, { x: rx, z: rz });
  }

  /** The nearest living keeper with a clear line from the eye to its chest, within `SIGHT` metres, or 0. */
  #visibleEnemy(world: World, player: Entity): Entity {
    let best: Entity = 0, bestD = SIGHT;
    for (const e of world.query(firstPerson.enemy.Enemy, Transform)) {
      if (!alive(world, e) || world.get(e, Health)?.dead === true) continue;
      to.copy(world.get(e, Transform)!.position).setY(world.get(e, Transform)!.position.y + CHEST).sub(eye);
      const d = to.length();
      if (d >= bestD) continue;
      const hit = physicsOf(world).ray(eye, to.normalize(), d + 0.5, { exclude: player });
      if (hit?.entity === e) { best = e; bestD = d; }
    }
    return best;
  }

  #nearestEnemy(world: World, at: Vector3): Entity {
    let best: Entity = 0, bestD = Infinity;
    for (const e of world.query(firstPerson.enemy.Enemy, Transform)) {
      if (!alive(world, e)) continue;
      const d = world.get(e, Transform)!.position.distanceTo(at);
      if (d < bestD) { best = e; bestD = d; }
    }
    return best;
  }
}
