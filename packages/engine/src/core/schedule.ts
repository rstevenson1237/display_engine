// Systems, stages and their order (data contract 4.4).

import { type World } from './world.ts';

/** The stages of one fixed tick, in order. `commands` and `cleanup` belong to the engine. */
export const TICK_STAGES = ['commands', 'before', 'step', 'physics', 'after', 'rules', 'cleanup'] as const;
/** The stages of one frame around the ticks, in order. They run only in the browser and must not change the world. */
export const FRAME_STAGES = ['input', 'update', 'camera', 'sync', 'render', 'ui'] as const;

export type TickStage = (typeof TICK_STAGES)[number];
export type FrameStage = (typeof FRAME_STAGES)[number];
export type Stage = TickStage | FrameStage;

const ENGINE_STAGES = new Set<Stage>(['commands', 'cleanup']);
const ALL_STAGES = new Set<string>([...TICK_STAGES, ...FRAME_STAGES]);

/** A named function that runs in one stage. */
export interface System {
  readonly name: string;
  readonly stage: Stage;
  /** Systems in the same stage that must run before this one. */
  readonly after?: readonly string[];
  /** Systems in the same stage that must run after this one. */
  readonly before?: readonly string[];
  /** For a tick stage, `dt` is the tick length; for a frame stage, the frame time. Both in seconds. */
  run(world: World, dt: number): void;
}

/** Defines a system. */
export function defineSystem(system: System): System {
  return system;
}

/**
 * Orders systems within each stage. A system runs after every system it names in `after` and before every one it
 * names in `before`. Systems with no order between them keep the order given, which is plugin order then list
 * order. An unknown name, a name in another stage, or a cycle throws, naming both systems.
 */
export function orderSystems(systems: readonly System[], owner: (s: System) => string = () => 'a plugin'):
Map<Stage, System[]> {
  const byName = new Map<string, System>();
  for (const s of systems) {
    if (!ALL_STAGES.has(s.stage)) throw new Error(`system "${s.name}" names stage "${s.stage}", which does not exist`);
    if (ENGINE_STAGES.has(s.stage)) {
      throw new Error(`system "${s.name}" from ${owner(s)} is in stage "${s.stage}", which belongs to the engine`);
    }
    byName.set(s.name, s);
  }

  // Edges: from a system to the systems that must run after it.
  const next = new Map<System, Set<System>>();
  for (const s of systems) next.set(s, new Set());
  const link = (from: System, to: System) => next.get(from)!.add(to);
  for (const s of systems) {
    const check = (name: string, word: string): System => {
      const other = byName.get(name);
      if (other === undefined) throw new Error(`system "${s.name}" runs ${word} "${name}", which is not a system`);
      if (other.stage !== s.stage) {
        throw new Error(`system "${s.name}" (stage ${s.stage}) runs ${word} "${name}" (stage ${other.stage}): `
          + 'order systems in different stages by stage, not by name');
      }
      return other;
    };
    for (const name of s.after ?? []) link(check(name, 'after'), s);
    for (const name of s.before ?? []) link(s, check(name, 'before'));
  }

  const out = new Map<Stage, System[]>();
  for (const stage of [...TICK_STAGES, ...FRAME_STAGES]) {
    const members = systems.filter((s) => s.stage === stage);
    if (members.length > 0) out.set(stage, topoSort(members, next));
  }
  return out;
}

function topoSort(members: System[], next: Map<System, Set<System>>): System[] {
  const rank = new Map(members.map((s, i) => [s, i]));
  const incoming = new Map<System, number>(members.map((s) => [s, 0]));
  for (const s of members) for (const to of next.get(s)!) incoming.set(to, incoming.get(to)! + 1);
  const ready = members.filter((s) => incoming.get(s) === 0);
  const order: System[] = [];
  while (ready.length > 0) {
    ready.sort((a, b) => rank.get(a)! - rank.get(b)!);
    const s = ready.shift()!;
    order.push(s);
    for (const to of next.get(s)!) {
      const n = incoming.get(to)! - 1;
      incoming.set(to, n);
      if (n === 0) ready.push(to);
    }
  }
  if (order.length < members.length) {
    const left = new Set(members.filter((s) => !order.includes(s)));
    throw new Error(`systems order each other in a cycle: ${findCycle(left, next).map((s) => `"${s.name}"`).join(' → ')}`);
  }
  return order;
}

/** A path that returns to its start, among systems left over by the sort. Each of them has a leftover predecessor. */
function findCycle(left: Set<System>, next: Map<System, Set<System>>): System[] {
  const prev = (s: System): System => [...left].find((p) => next.get(p)!.has(s))!;
  const path: System[] = [];
  const seen = new Map<System, number>();
  let at: System = [...left][0]!;
  while (!seen.has(at)) {
    seen.set(at, path.length);
    path.push(at);
    at = prev(at);
  }
  const cycle = [...path.slice(seen.get(at)!), at];
  return cycle.reverse();
}
