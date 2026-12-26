// A scripted strategy player: a command source like the page's controls. It sends idle gatherers to the nearest node, has
// one building put up, trains fighters there and sends them at the enemy in groups. It keeps no clock and no random
// numbers, so the same world gives the same commands; tests run it every tick, a page once a frame. It sees a module
// only through the contract, so it plays any module that follows it (E29).

import { Transform, type CommandType, type Entity, type Schema, type World } from '../../../core/index.ts';
import { contentOf } from '../../../content/index.ts';
import { alive, Team } from '../../../kit-common/sim/index.ts';
import { RtsBuild, RtsOrder, RtsTrain, RtsTypeKind, type StrategySim } from './names.ts';

export type StrategyBotSend = <S extends Schema>(type: CommandType<S>, data: Record<string, unknown>) => void;

export interface StrategyBotOptions {
  /** The command player it plays as; its commands must be sent as that player. Default 0. */
  player?: number;
  /** The building type it wants one of. Default `barracks`. */
  build?: string;
  /** The unit type it trains there. Default `soldier`. */
  train?: string;
  /** How many waiting fighters it sends to attack. Default 4. */
  army?: number;
  /** Ticks between two looks at the game. Default 15. */
  every?: number;
}

export class StrategyBot {
  /** What it did, for checks. */
  readonly counts = { gathers: 0, builds: 0, trains: 0, attacks: 0 };
  readonly #m: StrategySim;
  readonly #o: Required<StrategyBotOptions>;

  constructor(module: StrategySim, options: StrategyBotOptions = {}) {
    this.#m = module;
    this.#o = { player: 0, build: 'barracks', train: 'soldier', army: 4, every: 15, ...options };
  }

  /** Reads the world and sends this tick's commands. */
  step(world: World, send: StrategyBotSend): void {
    if (world.tick % this.#o.every !== 0) return;
    const m = this.#m;
    const side = world.query(m.Side).entities().find((e) => world.get(e, m.Side)!['player'] === this.#o.player);
    if (side === undefined || m.match(world).over) return;
    const team = world.get(side, m.Side)!['team'] as string;
    const own = (e: Entity): boolean => alive(world, e) && world.get(e, Team)?.name === team;
    const units = world.query(m.Unit, Transform).entities().filter(own);
    const buildings = world.query(m.Building, Transform).entities().filter(own);
    const idle = (e: Entity): boolean => { const u = m.unit(world, e)!; return u.orders === 0 && u.doing === 'idle'; };

    for (const e of units) {
      if (!world.has(e, m.Gatherer) || !idle(e)) continue;
      const node = this.#nearest(world, e, world.query(m.ResourceNode, Transform).entities());
      if (node === 0) break;
      send(RtsOrder, { units: [e], order: 'gather', target: node });
      this.counts.gathers++;
    }

    const wanted = buildings.filter((e) => world.get(e, m.Building)!['type'] === this.#o.build);
    if (wanted.length === 0 && this.#pays(world, team, this.#o.build)) {
      const builder = units.find((e) => (world.get(e, m.Builder)?.['types'] as string[] | undefined)?.includes(this.#o.build));
      const near = buildings[0] ?? builder;
      const spot = builder === undefined || near === undefined ? undefined : this.#spot(world, near);
      if (spot !== undefined) {
        send(RtsBuild, { units: [builder!], type: this.#o.build, x: spot.x, z: spot.z });
        this.counts.builds++;
      }
    }

    for (const e of buildings) {
      const types = world.get(e, m.Producer)?.['types'] as string[] | undefined;
      const b = m.building(world, e)!;
      const room = m.limit(world, team);
      if (types?.includes(this.#o.train) !== true || !b.done || b.queue.length > 0 || room.used >= room.most
        || !this.#pays(world, team, this.#o.train)) continue;
      send(RtsTrain, { building: e, type: this.#o.train });
      this.counts.trains++;
      break;
    }

    const waiting = units.filter((e) => world.has(e, m.Armed) && !world.has(e, m.Gatherer) && idle(e));
    if (waiting.length < this.#o.army) return;
    const foe = (e: Entity): boolean => alive(world, e) && !own(e) && world.has(e, Team);
    const targets = world.query(m.Building, Transform).entities().filter(foe);
    const enemy = this.#nearest(world, waiting[0]!, targets.length > 0 ? targets : world.query(m.Unit, Transform).entities().filter(foe));
    if (enemy === 0) return;
    const at = world.get(enemy, Transform)!.position;
    send(RtsOrder, { units: waiting, order: 'attack-move', x: at.x, z: at.z });
    this.counts.attacks++;
  }

  #pays(world: World, team: string, type: string): boolean {
    const content = contentOf(world).content;
    return content.has(RtsTypeKind, type)
      && content.get(RtsTypeKind, type).costs.every((c) => this.#m.stock(world, team, c.resource) >= c.amount);
  }

  /** The entity of `list` nearest to `from`, or 0. */
  #nearest(world: World, from: Entity, list: readonly Entity[]): Entity {
    const at = world.get(from, Transform)!.position;
    let best: Entity = 0, bestD = Infinity;
    for (const e of list) {
      const p = world.get(e, Transform)!.position;
      const d = (p.x - at.x) * (p.x - at.x) + (p.z - at.z) * (p.z - at.z);
      if (d < bestD) { best = e; bestD = d; }
    }
    return best;
  }

  /** A free spot on growing squares round an entity. */
  #spot(world: World, near: Entity): { x: number; z: number } | undefined {
    const at = world.get(near, Transform)!.position;
    for (let r = 6; r <= 30; r += 3) {
      for (const [dx, dz] of [[r, 0], [0, r], [-r, 0], [0, -r], [r, r], [-r, r], [r, -r], [-r, -r]] as const) {
        const spot = this.#m.canPlace(world, this.#o.build, at.x + dx, at.z + dz);
        if (spot.ok) return { x: spot.x, z: spot.z };
      }
    }
    return undefined;
  }
}
