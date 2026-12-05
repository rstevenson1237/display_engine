// Levels at run time (data contract 5.4): the level state, `spawn` nodes, and loading a level. The compiler reads
// level files in compile.ts.

import { Vector3 } from 'three';
import { type Node } from '@bgotink/kdl';
import {
  defineEvent, defineResource, Name, Origin, t, Transform, type Entity, type Registry, type SaveValue, type World,
} from '../core/index.ts';
import { decodeFields, placeOf, rotationFromDegrees, type DecodeContext } from './decode.ts';
import { suggest } from './errors.ts';
import { type ComponentsRecord, type SpawnRecord } from './kinds.ts';
import { componentsByNode, decodeComponentNode } from './prefab.ts';
import { contentOf, instantiatePrefab, mergeComponents } from './store.ts';

/** Which level is running, and the state of its rules. Saved, so a restored game continues its rules exactly. */
export const LevelState = defineResource('LevelState', {
  level: t.str().state(),
  /** Per rule, in file order: true once a `once` rule has fired. */
  fired: t.list(t.bool()).state(),
  /** Per rule, in file order: false while the rule is disabled. */
  enabled: t.list(t.bool()).state(),
  /** Pending `after` actions: the tick they run in, the rule, the path to their action list, and `@field` entities. */
  timers: t.list(t.struct({
    due: t.int(),
    rule: t.int(),
    path: t.list(t.int()),
    bind: t.list(t.struct({ field: t.str(), entity: t.entity() })),
  })).state(),
  /** A level that `load-level` asked for, loaded at the end of the rules stage. */
  request: t.str().state(),
});

/**
 * Named places that generators publish, such as `room-3`. Phases E7 and E12 fill and save them; until then a spawn
 * at an anchor that is not here warns and uses the level origin.
 */
export const LevelAnchors = defineResource('LevelAnchors', () => new Map<string, Vector3>());

/** Raised when a level has loaded and its spawns exist. */
export const LevelLoaded = defineEvent('level-loaded', { level: t.str() });

const SPAWN_PROPS = { name: t.maybe(t.str()), count: t.int(1), anchor: t.maybe(t.str()) };

/** Reads a `spawn "<prefab>"` node of a level or a rule. Its body takes `at`, `facing` and component overrides. */
export function decodeSpawn(node: Node, registry: Registry, ctx: DecodeContext): SpawnRecord {
  const prefab = node.getArgument(0);
  const at = placeOf(ctx.file, node);
  if (typeof prefab !== 'string') {
    ctx.report.error(at, 'E-TYPE', 'spawn needs a prefab id as its first argument: spawn "warden"');
  } else {
    ctx.ref('prefab', prefab, placeOf(ctx.file, node.getArgumentEntry(0)!.value));
  }
  const props = decodeFields(node, SPAWN_PROPS, [], 1, ctx, 'spawn', () => true);
  const count = (props['count'] as number | undefined) ?? 1;
  if (count < 1) ctx.report.error(placeOf(ctx.file, node.getPropertyEntry('count')!), 'E-TYPE', `count on spawn must be 1 or more, found ${count}`);

  const byNode = componentsByNode(registry);
  const components: ComponentsRecord = {};
  let position: SaveValue | undefined;
  let rotation: SaveValue | undefined;
  for (const child of node.children?.nodes ?? []) {
    const name = child.getName();
    const place = placeOf(ctx.file, child);
    if (name === 'at' || name === 'facing') {
      const values = child.getArguments();
      const size = name === 'at' ? 3 : 1;
      if (values.length !== size) {
        ctx.report.error(place, 'E-ARITY', `${name} takes ${size === 3 ? '3 numbers: at x y z' : '1 angle in degrees'}, found ${values.length}`);
      } else if (values.some((v) => typeof v !== 'number' || !Number.isFinite(v))) {
        ctx.report.error(place, 'E-TYPE', `${name} takes numbers`);
      } else if (name === 'at') {
        position = values as number[];
      } else {
        rotation = rotationFromDegrees(0, values[0] as number, 0);
      }
      continue;
    }
    if (!decodeComponentNode(child, byNode, components, ctx, 'spawn')) {
      ctx.report.error(place, 'E-UNKNOWN-NODE',
        `unknown node "${name}" in spawn: write at, facing or a component.${suggest(name, ['at', 'facing', ...byNode.keys()], false)}`);
    }
  }
  if (position !== undefined || rotation !== undefined) {
    const tr = { ...components[Transform.name] };
    if (position !== undefined) tr['position'] = position;
    if (rotation !== undefined) tr['rotation'] = rotation;
    components[Transform.name] = tr;
  }
  return {
    prefab: typeof prefab === 'string' ? prefab : '',
    name: (props['name'] as string | null | undefined) ?? null,
    count,
    anchor: (props['anchor'] as string | null | undefined) ?? null,
    components,
  };
}

/**
 * Creates the entities of one spawn record. `spawnIndex` is its place in the level file, or -1 for a rule. `names`
 * holds ids reserved for named spawns, so entities can name each other whatever their order in the file.
 */
export function spawnFromRecord(
  world: World, record: SpawnRecord, spawnIndex: number, names?: ReadonlyMap<string, Entity>,
): Entity[] {
  let overrides: ComponentsRecord = record.components;
  if (record.name !== null) overrides = mergeComponents(overrides, { [Name.name]: { value: record.name } });
  if (record.anchor !== null) {
    const anchor = world.resource(LevelAnchors).get(record.anchor);
    if (anchor === undefined) {
      console.warn(`spawn "${record.prefab}": no anchor "${record.anchor}" in this level, so it uses the level origin`);
    } else {
      const offset = (overrides[Transform.name]?.['position'] as number[] | undefined) ?? [0, 0, 0];
      const position = [anchor.x + offset[0]!, anchor.y + offset[1]!, anchor.z + offset[2]!];
      overrides = mergeComponents(overrides, { [Transform.name]: { position } });
    }
  }
  const out: Entity[] = [];
  for (let i = 0; i < record.count; i++) {
    const reserved = i === 0 && record.name !== null ? names?.get(record.name) : undefined;
    out.push(instantiatePrefab(world, record.prefab, {
      spawn: spawnIndex,
      spawnOverrides: overrides,
      ...(names === undefined ? {} : { names }),
      ...(reserved === undefined ? {} : { into: reserved }),
    }));
  }
  return out;
}

/**
 * Loads a level: despawns every entity made from content, resets the rules, and creates the level's spawns. Inside a
 * system the entity changes are queued like any other. `generate` requests are left to phase E7.
 */
export function loadLevel(world: World, id: string): void {
  const { content } = contentOf(world);
  const level = content.level(id);
  if (level === undefined) throw new Error(`no level "${id}" in the content. Known: ${content.ids('level').join(', ') || '(none)'}`);
  for (const e of world.query(Origin).entities().slice()) world.despawn(e);

  const state = world.resource(LevelState);
  state.level = id;
  state.fired = level.rules.map(() => false);
  state.enabled = level.rules.map((r) => r.enabled);
  state.timers = [];
  state.request = '';

  const names = new Map<string, Entity>();
  for (const s of level.spawns) if (s.name !== null && !names.has(s.name)) names.set(s.name, world.reserve());
  level.spawns.forEach((s, i) => spawnFromRecord(world, s, i, names));
  world.emit(LevelLoaded, { level: id });
}
