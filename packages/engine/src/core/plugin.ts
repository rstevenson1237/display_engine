// Plugins and the registration checks (data contract 4.10). Every module and every game is a plugin.

import { type CommandType, type Component, type EventType, type Kind, type Resource, type Schema } from './schema.ts';
import { type System } from './schedule.ts';
import { type Sim } from './sim.ts';

/** A level-rule action. The content module (E2) gives actions their behaviour; the core only registers the name. */
export interface Action {
  readonly type: 'action';
  readonly name: string;
  readonly schema: Schema;
}

/** A bundle of components, events, commands, resources, content kinds, actions and systems. */
export interface Plugin {
  name: string;
  /** Plugins that must also be installed. */
  requires?: string[];
  components?: Component<any>[];
  events?: EventType<any>[];
  commands?: CommandType<any>[];
  resources?: Resource<any>[];
  kinds?: Kind<any>[];
  actions?: Action[];
  systems?: System[];
  /** Runs once when the sim is made, after every plugin is registered, in plugin order. */
  setup?(sim: Sim): void;
  /** State the plugin keeps outside the world, such as a physics world. Goes into the snapshot under its name. */
  save?(sim: Sim): unknown;
  /** Reads back what `save` returned. */
  load?(sim: Sim, data: unknown): void;
}

/** Everything the plugins registered, in plugin order then list order. */
export interface Registry {
  readonly plugins: readonly Plugin[];
  readonly components: readonly Component[];
  readonly events: ReadonlyMap<string, EventType>;
  readonly commands: ReadonlyMap<string, CommandType>;
  readonly resources: readonly Resource[];
  readonly kinds: ReadonlyMap<string, Kind>;
  readonly actions: ReadonlyMap<string, Action>;
  readonly systems: readonly System[];
  /** The plugin that registered a system. */
  ownerOf(system: System): string;
}

/** Registers plugins and checks that every name is unique and every required plugin is installed. */
export function registerPlugins(plugins: readonly Plugin[]): Registry {
  const pluginNames = new Set<string>();
  for (const p of plugins) {
    if (pluginNames.has(p.name)) throw new Error(`plugin "${p.name}" is installed twice`);
    pluginNames.add(p.name);
  }
  for (const p of plugins) {
    for (const r of p.requires ?? []) {
      if (!pluginNames.has(r)) throw new Error(`plugin "${p.name}" requires plugin "${r}", which is not installed`);
    }
  }

  const owners = new Map<string, string>();
  const claim = (what: string, name: string, plugin: string) => {
    const key = `${what}:${name}`;
    const before = owners.get(key);
    if (before !== undefined) {
      throw new Error(`${what} "${name}" is defined by both plugin "${before}" and plugin "${plugin}"`);
    }
    owners.set(key, plugin);
  };

  const components: Component[] = [];
  const events = new Map<string, EventType>();
  const commands = new Map<string, CommandType>();
  const resources: Resource[] = [];
  const kinds = new Map<string, Kind>();
  const actions = new Map<string, Action>();
  const systems: System[] = [];
  const systemOwner = new Map<System, string>();

  for (const p of plugins) {
    for (const c of p.components ?? []) { claim('component', c.name, p.name); components.push(c); }
    for (const e of p.events ?? []) { claim('event', e.name, p.name); events.set(e.name, e); }
    for (const c of p.commands ?? []) { claim('command', c.name, p.name); commands.set(c.name, c); }
    for (const r of p.resources ?? []) { claim('resource', r.name, p.name); resources.push(r); }
    for (const k of p.kinds ?? []) { claim('kind', k.name, p.name); kinds.set(k.name, k); }
    for (const a of p.actions ?? []) { claim('action', a.name, p.name); actions.set(a.name, a); }
    for (const s of p.systems ?? []) {
      claim('system', s.name, p.name);
      systems.push(s);
      systemOwner.set(s, p.name);
    }
  }

  return {
    plugins, components, events, commands, resources, kinds, actions, systems,
    ownerOf: (s) => `plugin "${systemOwner.get(s) ?? '?'}"`,
  };
}
