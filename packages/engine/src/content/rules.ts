// Level rules (data contract 5.5): reading `on` nodes and their actions, the core actions, and the system that runs
// rules in the `rules` stage.

import { type Node } from '@bgotink/kdl';
import {
  defineSystem, kebab, loadData, type Action, type ActionContext, type Component, type Entity, type EventType,
  type Field, type Registry, type Schema, type World, t,
} from '../core/index.ts';
import { decodeFields, decodeScalar, isMulti, kdlNames, placeOf, resolveEntities, type DecodeContext, type Partial } from './decode.ts';
import { suggest, type Place } from './errors.ts';
import { type ActionRecord, type ComponentsRecord, type RuleRecord, type SpawnRecord } from './kinds.ts';
import { decodeSpawn, LevelState, loadLevel, spawnFromRecord } from './level.ts';
import { componentsByNode, decodeComponentNode } from './prefab.ts';
import { contentOf, findByName, loadComponent } from './store.ts';

/**
 * Defines a level-rule action for a plugin's `actions`. Its node is decoded with `schema`, with the fields in `args`
 * as arguments. `run` gets the data in memory units, except entity fields, which hold names for `context.entity`.
 * An action that only changes what the player sees or hears should raise an event for the browser side.
 */
export function defineAction<S extends Schema>(
  name: string, schema: S, run: (world: World, data: Record<string, unknown>, context: ActionContext) => void,
  options: { args?: string[] } = {},
): Action {
  const args = options.args ?? [];
  for (const a of args) if (!(a in schema)) throw new Error(`action ${name}: args names "${a}", which is not a field`);
  return { type: 'action', name, schema, args, run };
}

/** Action data in memory units, with entity fields left as names. */
export function actionData(schema: Schema, json: Partial): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, field] of Object.entries(schema)) {
    const value = json[key];
    if (field.kind === 'entity') out[key] = value ?? '';
    else out[key] = value === undefined ? field.create() : field.load(value, `action field ${key}`);
  }
  return out;
}

function componentByName(registry: Registry, name: string): Component {
  const c = registry.components.find((x) => x.name === name);
  if (c === undefined) throw new Error(`component ${name} is not registered`);
  return c;
}

/** Writes or attaches the components an action names onto an entity. */
function applyComponents(world: World, e: Entity, components: ComponentsRecord, context: ActionContext, attach: boolean):
void {
  const { registry } = contentOf(world);
  const resolve = (name: string): Entity => context.entity(name);
  for (const [name, partial] of Object.entries(components)) {
    const c = componentByName(registry, name);
    if (attach) {
      world.add(e, c, loadComponent(c, partial, resolve));
      continue;
    }
    const live = world.get(e, c) as Record<string, unknown> | undefined;
    if (live === undefined) {
      console.warn(`set: entity ${e} has no ${kebab(name)}, so the action does nothing`);
      continue;
    }
    const loaded = loadData(c.schema, resolveEntities(c.schema, partial, resolve), name) as Record<string, unknown>;
    for (const key of Object.keys(partial)) live[key] = loaded[key];
  }
}

/** The actions the core provides (data contract 5.5). `after` is run by the rules system itself. */
export const CORE_ACTIONS: Action[] = [
  defineAction('spawn', {
    prefab: t.ref('prefab'), name: t.maybe(t.str()), count: t.int(1), anchor: t.maybe(t.str()), columns: t.int(0),
    spacing: t.num(0),
  },
    (world, data) => { spawnFromRecord(world, data['spawn'] as SpawnRecord, -1); }, { args: ['prefab'] }),
  defineAction('despawn', { entity: t.entity() },
    (world, data, context) => { world.despawn(context.entity(data['entity'] as string)); }, { args: ['entity'] }),
  defineAction('set', { entity: t.entity() }, (world, data, context) => {
    const e = context.entity(data['entity'] as string);
    if (world.isAlive(e)) applyComponents(world, e, data['components'] as ComponentsRecord, context, false);
  }, { args: ['entity'] }),
  defineAction('add', { entity: t.entity() }, (world, data, context) => {
    const e = context.entity(data['entity'] as string);
    if (world.isAlive(e)) applyComponents(world, e, data['components'] as ComponentsRecord, context, true);
  }, { args: ['entity'] }),
  defineAction('remove', { entity: t.entity(), component: t.str() }, (world, data, context) => {
    const e = context.entity(data['entity'] as string);
    if (world.isAlive(e)) world.remove(e, componentByName(contentOf(world).registry, data['component'] as string));
  }, { args: ['entity', 'component'] }),
  defineAction('emit', { event: t.str() }, (world, data, context) => {
    const type = contentOf(world).registry.events.get(data['event'] as string)!;
    const fields = resolveEntities(type.schema, data['fields'] as Partial, (n) => context.entity(n));
    world.emit(type, loadData(type.schema, fields, `event ${type.name}`));
  }, { args: ['event'] }),
  defineAction('after', { seconds: t.num() }, () => { /* the rules system schedules it */ }, { args: ['seconds'] }),
  defineAction('enable', { rule: t.str() }, (world, data) => { setEnabled(world, data['rule'] as string, true); }, { args: ['rule'] }),
  defineAction('disable', { rule: t.str() }, (world, data) => { setEnabled(world, data['rule'] as string, false); }, { args: ['rule'] }),
  defineAction('load-level', { level: t.ref('level'), at: t.str() }, (world, data) => {
    const state = world.resource(LevelState);
    state.request = data['level'] as string;
    state.requestAt = (data['at'] as string | undefined) ?? '';
  }, { args: ['level'] }),
];

function setEnabled(world: World, rule: string, on: boolean): void {
  const state = world.resource(LevelState);
  const level = contentOf(world).content.level(state.level);
  level?.rules.forEach((r, i) => { if (r.name === rule) state.enabled[i] = on; });
}

// ---------------------------------------------------------------------------------------------------------------
// Reading rules

/** What a level's rules need checked once the whole level is read. */
export interface RuleNames {
  /** Rule names, with where each was written. */
  defined: Map<string, Place>;
  /** Rule names that `enable` and `disable` use. */
  used: { name: string; at: Place }[];
}

function checkEntityName(value: unknown, at: Place, event: EventType, ctx: DecodeContext): void {
  if (typeof value !== 'string' || !value.startsWith('@')) return;
  const field = value.slice(1);
  const entityFields = Object.keys(event.schema).filter((k) => event.schema[k]!.kind === 'entity');
  if (!entityFields.includes(field)) {
    ctx.report.error(at, 'E-FILTER',
      `"${value}" names no entity field of event ${event.name}.${suggest(field, entityFields)}`);
  }
}

/** Reads an `on "<event>"` node. */
export function decodeRule(node: Node, registry: Registry, ctx: DecodeContext, names: RuleNames): RuleRecord | undefined {
  const eventName = node.getArgument(0);
  const at = placeOf(ctx.file, node);
  if (typeof eventName !== 'string') {
    ctx.report.error(at, 'E-TYPE', 'on needs an event name as its first argument: on "damaged" { … }');
    return undefined;
  }
  const event = registry.events.get(eventName);
  if (event === undefined) {
    ctx.report.error(placeOf(ctx.file, node.getArgumentEntry(0)!.value), 'E-UNKNOWN-EVENT',
      `no event named "${eventName}".${suggest(eventName, [...registry.events.keys()])}`);
    return undefined;
  }
  if (node.getArgumentEntries().length > 1) {
    ctx.report.error(placeOf(ctx.file, node.getArgumentEntry(1)!), 'E-EXTRA-ARG', 'on takes one argument, the event name');
  }
  const rule: RuleRecord = { event: eventName, name: null, once: false, enabled: true, filters: {}, actions: [] };
  const fields = kdlNames(event.schema);
  for (const entry of node.getPropertyEntries()) {
    const prop = entry.getName()!;
    const value = entry.getValue();
    const place = placeOf(ctx.file, entry);
    if (prop === 'once' || prop === 'enabled') {
      if (typeof value !== 'boolean') ctx.report.error(place, 'E-TYPE', `${prop} on a rule must be #true or #false`);
      else rule[prop] = value;
      continue;
    }
    if (prop === 'name') {
      if (typeof value !== 'string') { ctx.report.error(place, 'E-TYPE', 'name on a rule must be text'); continue; }
      if (names.defined.has(value)) ctx.report.error(place, 'E-DUPLICATE', `two rules in this level are named "${value}"`);
      names.defined.set(value, place);
      rule.name = value;
      continue;
    }
    const key = fields.get(prop);
    if (key === undefined) {
      ctx.report.error(place, 'E-FILTER',
        `${prop} is not a field of event ${eventName}, so it cannot filter.${suggest(prop, ['once', 'name', 'enabled', ...fields.keys()])}`);
      continue;
    }
    const field = event.schema[key]!;
    if (isMulti(field)) {
      ctx.report.error(place, 'E-FILTER', `${prop} of event ${eventName} holds ${field.kind} values, which a rule cannot compare`);
      continue;
    }
    const v = decodeScalar(field, value, entry.value.representation, placeOf(ctx.file, entry.value), ctx, `filter ${prop}`);
    if (v !== undefined) rule.filters[key] = v;
  }
  rule.actions = decodeActions(node, registry, ctx, event, names);
  return rule;
}

function decodeActions(node: Node, registry: Registry, ctx: DecodeContext, event: EventType, names: RuleNames):
ActionRecord[] {
  const out: ActionRecord[] = [];
  for (const child of node.children?.nodes ?? []) {
    const a = decodeAction(child, registry, ctx, event, names);
    if (a !== undefined) out.push(a);
  }
  return out;
}

function decodeAction(node: Node, registry: Registry, ctx: DecodeContext, event: EventType, names: RuleNames):
ActionRecord | undefined {
  const name = node.getName();
  const at = placeOf(ctx.file, node);
  const action = registry.actions.get(name);
  if (action === undefined) {
    ctx.report.error(at, 'E-UNKNOWN-ACTION', `no action named "${name}".${suggest(name, [...registry.actions.keys()])}`);
    return undefined;
  }
  const firstArg = (what: string): string | undefined => {
    const v = node.getArgument(0);
    if (typeof v !== 'string') {
      ctx.report.error(at, 'E-TYPE', `${name} needs ${what} as its first argument`);
      return undefined;
    }
    checkEntityName(v, placeOf(ctx.file, node.getArgumentEntry(0)!), event, ctx);
    return v;
  };
  switch (name) {
    case 'spawn':
      return { action: name, data: { spawn: decodeSpawn(node, registry, ctx) } };
    case 'set':
    case 'add': {
      const entity = firstArg('an entity name');
      const byNode = componentsByNode(registry);
      const components: ComponentsRecord = {};
      for (const child of node.children?.nodes ?? []) {
        if (!decodeComponentNode(child, byNode, components, ctx, name)) {
          ctx.report.error(placeOf(ctx.file, child), 'E-UNKNOWN-NODE',
            `unknown node "${child.getName()}" in ${name}: it is no component.${suggest(child.getName(), [...byNode.keys()], false)}`);
        }
      }
      return entity === undefined ? undefined : { action: name, data: { entity, components } };
    }
    case 'remove': {
      const entity = firstArg('an entity name');
      const component = node.getArgument(1);
      const byNode = componentsByNode(registry);
      if (typeof component !== 'string' || !byNode.has(component)) {
        ctx.report.error(placeOf(ctx.file, node.getArgumentEntry(1) ?? node), 'E-UNKNOWN-NODE',
          `remove needs a component as its second argument.${typeof component === 'string' ? suggest(component, [...byNode.keys()], false) : ''}`);
        return undefined;
      }
      return entity === undefined ? undefined : { action: name, data: { entity, component: byNode.get(component)!.name } };
    }
    case 'emit': {
      const evName = node.getArgument(0);
      const type = typeof evName === 'string' ? registry.events.get(evName) : undefined;
      if (type === undefined) {
        ctx.report.error(at, 'E-UNKNOWN-EVENT',
          `emit names no registered event.${typeof evName === 'string' ? suggest(evName, [...registry.events.keys()]) : ''}`);
        return undefined;
      }
      const fields = decodeFields(node, type.schema, [], 1, ctx, `emit "${type.name}"`);
      for (const entry of node.getPropertyEntries()) checkEntityName(entry.getValue(), placeOf(ctx.file, entry), event, ctx);
      return { action: name, data: { event: type.name, fields } };
    }
    case 'after': {
      const seconds = node.getArgument(0);
      if (typeof seconds !== 'number' || !(seconds >= 0)) {
        ctx.report.error(at, 'E-TYPE', 'after needs a number of seconds, 0 or more, as its first argument: after 2.0 { … }');
        return undefined;
      }
      return { action: name, data: { seconds, actions: decodeActions(node, registry, ctx, event, names) } };
    }
    default: {
      const data = decodeFields(node, action.schema, action.args, 0, ctx, name);
      for (const [key, field] of Object.entries(action.schema) as [string, Field<unknown>][]) {
        if (field.kind !== 'entity' || data[key] === undefined) continue;
        const entry = node.entries.find((e) => e.getValue() === data[key]);
        checkEntityName(data[key], entry === undefined ? at : placeOf(ctx.file, entry), event, ctx);
      }
      if (name === 'enable' || name === 'disable') {
        const rule = data['rule'];
        if (typeof rule === 'string') names.used.push({ name: rule, at });
      }
      return { action: name, data };
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Running rules

type Bindings = ReadonlyMap<string, Entity>;

function contextFor(world: World, bind: Bindings): ActionContext {
  return { entity: (name) => (name.startsWith('@') ? bind.get(name.slice(1)) ?? 0 : findByName(world, name)) };
}

function runActions(world: World, list: readonly ActionRecord[], rule: number, path: readonly number[], bind: Bindings):
void {
  const { registry } = contentOf(world);
  const context = contextFor(world, bind);
  list.forEach((a, i) => {
    if (a.action === 'after') {
      const ticks = Math.round((a.data['seconds'] as number) / world.dt);
      world.resource(LevelState).timers.push({
        due: world.tick + ticks, rule, path: [...path, i],
        bind: [...bind].map(([field, entity]) => ({ field, entity })),
      });
      return;
    }
    const action = registry.actions.get(a.action)!;
    const data = CORE_ACTIONS.includes(action) ? a.data : actionData(action.schema, a.data as Partial);
    action.run(world, data as Record<string, unknown>, context);
  });
}

/** The action list an `after` timer points at. */
function actionsAt(rule: RuleRecord, path: readonly number[]): readonly ActionRecord[] {
  let list: readonly ActionRecord[] = rule.actions;
  for (const i of path) list = (list[i]?.data['actions'] as ActionRecord[] | undefined) ?? [];
  return list;
}

function matches(world: World, type: EventType, rule: RuleRecord, event: Record<string, unknown>): boolean {
  for (const [key, want] of Object.entries(rule.filters)) {
    const got = event[key];
    if (type.schema[key]!.kind === 'entity') {
      if (got !== findByName(world, want as string)) return false;
    } else if (got !== want) {
      return false;
    }
  }
  return true;
}

function bindingsOf(type: EventType, event: Record<string, unknown>): Map<string, Entity> {
  const out = new Map<string, Entity>();
  for (const [key, field] of Object.entries(type.schema)) if (field.kind === 'entity') out.set(key, event[key] as Entity);
  return out;
}

/** Runs the current level's rules against this tick's events, then any `after` actions that are due. */
export const rulesSystem = defineSystem({
  name: 'rules',
  stage: 'rules',
  run(world) {
    const { content, registry } = contentOf(world);
    const state = world.resource(LevelState);
    const level = state.level === '' ? undefined : content.level(state.level);
    if (level === undefined) return;

    const due = state.timers.filter((tm) => tm.due <= world.tick);
    state.timers = state.timers.filter((tm) => tm.due > world.tick);
    for (const tm of due) {
      const rule = level.rules[tm.rule];
      if (rule === undefined) continue;
      const bind = new Map(tm.bind.map((b) => [b.field, b.entity] as [string, Entity]));
      runActions(world, actionsAt(rule, tm.path), tm.rule, tm.path, bind);
    }

    const events = new Map<string, readonly Record<string, unknown>[]>();
    for (const r of level.rules) {
      if (!events.has(r.event)) events.set(r.event, world.events(registry.events.get(r.event)!) as readonly Record<string, unknown>[]);
    }
    level.rules.forEach((rule, i) => {
      const type = registry.events.get(rule.event)!;
      for (const ev of events.get(rule.event)!) {
        if (state.enabled[i] === false || (rule.once && state.fired[i] === true)) return;
        if (!matches(world, type, rule, ev)) continue;
        state.fired[i] = true;
        runActions(world, rule.actions, i, [], bindingsOf(type, ev));
      }
    });
  },
});

/** Loads the level that a `load-level` action asked for, at the end of the rules stage. */
export const levelChangeSystem = defineSystem({
  name: 'level-change',
  stage: 'rules',
  after: ['rules'],
  run(world) {
    const state = world.resource(LevelState);
    if (state.request !== '') loadLevel(world, state.request, state.requestAt === '' ? {} : { at: state.requestAt });
  },
});
