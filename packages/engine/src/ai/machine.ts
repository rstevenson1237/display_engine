// State machines (docs/design/E10-navigation-and-ai.md section 3.2). A machine is code; `defineMachine` returns the
// system that runs it for every entity whose `brain` names it.

import { defineComponent, defineSystem, t, type Entity, type Stage, type System, type World } from '../core/index.ts';

/** Which machine runs this entity, the state it is in and the tick it entered that state. */
export const Brain = defineComponent('Brain', {
  machine: t.str(),
  state: t.str().state(),
  since: t.int(0).state(),
}, { args: ['machine'] });

export interface MachineContext {
  readonly world: World;
  readonly entity: Entity;
  /** The tick length in seconds. */
  readonly dt: number;
  /** Ticks since the state was entered. */
  readonly ticks: number;
}

export interface MachineState {
  enter?(c: MachineContext): void;
  /** Returns the next state's name to change state, or nothing to stay. */
  tick?(c: MachineContext): string | undefined | void;
  exit?(c: MachineContext): void;
}

export interface MachineDefinition {
  initial: string;
  states: Record<string, MachineState>;
  /** The stage the machine runs in. Default `before`, so goals it sets are planned in the same tick. */
  stage?: Stage;
  after?: string[];
  before?: string[];
}

/** The most state changes one entity may make in one tick: a machine that loops between states throws. */
const MAX_CHANGES = 8;

/** Returns the system `machine:<name>` that runs a state machine. List it in a plugin's systems. */
export function defineMachine(name: string, def: MachineDefinition): System {
  const state = (s: string): MachineState => {
    const found = def.states[s];
    if (found === undefined) throw new Error(`machine "${name}" has no state "${s}"`);
    return found;
  };
  state(def.initial);
  const system: System = {
    name: `machine:${name}`,
    stage: def.stage ?? 'before',
    ...(def.after === undefined ? {} : { after: def.after }),
    ...(def.before === undefined ? {} : { before: def.before }),
    run(world, dt) {
      for (const entity of world.query(Brain)) {
        const brain = world.get(entity, Brain)!;
        if (brain.machine !== name) continue;
        const context = (): MachineContext => ({ world, entity, dt, ticks: world.tick - brain.since });
        if (brain.state === '') {
          brain.state = def.initial;
          brain.since = world.tick;
          state(brain.state).enter?.(context());
        }
        for (let changes = 0; ; changes++) {
          const next = state(brain.state).tick?.(context());
          if (next === undefined || next === brain.state) break;
          if (changes >= MAX_CHANGES) throw new Error(`machine "${name}" changed state ${MAX_CHANGES} times in one tick`);
          state(next);
          state(brain.state).exit?.(context());
          brain.state = next;
          brain.since = world.tick;
          state(next).enter?.(context());
        }
      }
    },
  };
  return defineSystem(system);
}
