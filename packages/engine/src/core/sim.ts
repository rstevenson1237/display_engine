// createSim: the host that runs in Node and in the browser (data contract 4.10). It owns a world, runs fixed ticks,
// takes commands, tells listeners about events, and saves, restores and hashes the game.

import { CORE_COMPONENTS } from './components.ts';
import { type CommandRecord } from './commands.ts';
import { registerPlugins, type Plugin, type Registry } from './plugin.ts';
import { orderSystems, TICK_STAGES, type FrameStage, type Stage, type System } from './schedule.ts';
import { canonicalJson, fnv64, loadWorld, saveWorld, SNAPSHOT_FORMAT, type Snapshot } from './snapshot.ts';
import { loadData, type CommandType, type DataOf, type EventType, type Schema } from './schema.ts';
import { World } from './world.ts';

/** What content the sim was made with. The content module (E2) supplies the rest. */
export interface ContentSource {
  /** The hash of the compiled content. A snapshot only restores into a sim with the same hash. */
  readonly hash: string;
  /** Plugins the content brings, such as the content module's own. Installed just after the core plugin. */
  readonly plugins?: readonly Plugin[];
}

export interface SimOptions {
  plugins?: Plugin[];
  content?: ContentSource;
  /** The game seed. Every random stream is derived from it. Default 0. */
  seed?: number;
  /** Fixed ticks per second. Default 60. */
  tickRate?: number;
}

export interface SendOptions {
  /** The player who sent the command. Default 0. */
  player?: number;
}

/** A running game with no browser: the world, its ticks and its commands. */
export interface Sim {
  readonly world: World;
  readonly registry: Registry;
  readonly tickRate: number;
  /** Runs `n` fixed ticks. Default 1. */
  tick(n?: number): void;
  /** Sends a command. It is delivered in the first tick that starts after this call. */
  send<S extends Schema>(type: CommandType<S>, data: Partial<DataOf<S>>, options?: SendOptions): void;
  /** Calls `listener` after each tick with that tick's events of `type`, in order. Returns a function that stops it. */
  on<S extends Schema>(type: EventType<S>, listener: (event: DataOf<S>) => void): () => void;
  /** The whole game as plain data. Only between ticks. */
  snapshot(): Snapshot;
  /** Replaces the game with a snapshot. */
  restore(snapshot: Snapshot): void;
  /** The FNV-1a 64-bit hash of the snapshot as canonical JSON, as 16 hexadecimal digits. */
  hash(): string;
  /** Every command sent to this sim, as `[tick, player, command name, data]`. */
  recording(): readonly CommandRecord[];
  /** Queues recorded commands for delivery in their ticks. Each tick must not have started yet. */
  replay(records: readonly CommandRecord[]): void;
  /** Runs the systems of one frame stage. They may read the world and must not change it. For the browser host. */
  runFrameStage(stage: FrameStage, dt: number): void;
}

/** The core plugin: the components every world has. It is always installed first. */
export const corePlugin: Plugin = { name: 'core', components: CORE_COMPONENTS };

/** Makes a sim. Start-up fails, with both names in the message, on a duplicate name or a bad system order. */
export function createSim(options: SimOptions = {}): Sim {
  const tickRate = options.tickRate ?? 60;
  if (!(tickRate > 0)) throw new Error(`tickRate must be above 0, not ${tickRate}`);
  const plugins = [corePlugin, ...(options.content?.plugins ?? []), ...(options.plugins ?? [])];
  const registry = registerPlugins(plugins);
  const order = orderSystems(registry.systems, registry.ownerOf);
  // Read each time: reload during development replaces the content and its hash.
  const contentHashNow = (): string => options.content?.hash ?? '';
  const world = new World({
    components: registry.components,
    resources: registry.resources,
    seed: options.seed ?? 0,
    dt: 1 / tickRate,
  });

  const tickStages: (readonly System[])[] = TICK_STAGES.map((s) => order.get(s) ?? []);
  const listeners = new Map<string, ((event: unknown) => void)[]>();
  let inTick = false;

  const notify = (): void => {
    const fresh = world.eventLog.takeFresh();
    if (listeners.size === 0) return;
    world.locked('an event listener', () => {
      for (const { type, data } of fresh) {
        const list = listeners.get(type.name);
        if (list !== undefined) for (const fn of list.slice()) fn(data);
      }
    });
  };

  const runOne = (): void => {
    inTick = true;
    try {
      world.commandQueue.deliver(world.tick);
      for (const systems of tickStages) {
        for (const s of systems) world.runSystem(s.name, () => s.run(world, world.dt));
      }
      world.eventLog.drop(world.tick);
      world.commandQueue.clear();
      world.tick++;
    } finally {
      inTick = false;
    }
    notify();
  };

  const sim: Sim = {
    world,
    registry,
    tickRate,

    tick(n = 1) {
      if (inTick) throw new Error('sim.tick cannot be called during a tick');
      for (let i = 0; i < n; i++) runOne();
    },

    send(type, data, sendOptions = {}) {
      if (!registry.commands.has(type.name)) {
        throw new Error(`command ${type.name} is not registered: add it to a plugin's commands`);
      }
      world.commandQueue.send(type, data, sendOptions.player ?? 0, inTick ? world.tick + 1 : world.tick);
    },

    on(type, listener) {
      if (!registry.events.has(type.name)) throw new Error(`event ${type.name} is not registered: add it to a plugin's events`);
      let list = listeners.get(type.name);
      if (list === undefined) listeners.set(type.name, (list = []));
      const fn = listener as (event: unknown) => void;
      list.push(fn);
      return () => {
        const i = list.indexOf(fn);
        if (i >= 0) list.splice(i, 1);
      };
    },

    snapshot() {
      if (inTick) throw new Error('sim.snapshot is only possible between ticks');
      const snap = saveWorld(world, registry, contentHashNow());
      for (const p of plugins) if (p.save !== undefined) snap.plugins[p.name] = p.save(sim);
      return snap;
    },

    restore(snapshot) {
      if (inTick) throw new Error('sim.restore is only possible between ticks');
      if (snapshot.format !== SNAPSHOT_FORMAT) {
        throw new Error(`cannot restore: snapshot format ${snapshot.format}, this engine reads ${SNAPSHOT_FORMAT}`);
      }
      const contentHash = contentHashNow();
      if (snapshot.content !== contentHash) {
        throw new Error(`cannot restore: the snapshot was made with content ${snapshot.content || '(none)'}, `
          + `this sim runs ${contentHash || '(none)'}`);
      }
      loadWorld(world, registry, snapshot);
      for (const p of plugins) {
        if (p.load !== undefined && snapshot.plugins[p.name] !== undefined) p.load(sim, snapshot.plugins[p.name]);
      }
      for (const p of plugins) p.restored?.(sim);
    },

    hash() {
      return fnv64(canonicalJson(sim.snapshot()));
    },

    recording() {
      return world.commandQueue.recording();
    },

    replay(records) {
      for (const [tick, player, name, json] of records) {
        const type = registry.commands.get(name);
        if (type === undefined) throw new Error(`cannot replay command "${name}": no plugin defines it`);
        const next = inTick ? world.tick + 1 : world.tick;
        if (tick < next) throw new Error(`cannot replay command "${name}" for tick ${tick}: that tick has started`);
        world.commandQueue.send(type, loadData(type.schema, json, `command ${name}`), player, tick);
      }
    },

    runFrameStage(stage, dt) {
      const systems = order.get(stage as Stage) ?? [];
      world.locked(`frame stage ${stage}`, () => {
        for (const s of systems) s.run(world, dt);
      });
    },
  };

  for (const p of plugins) p.setup?.(sim);
  return sim;
}
