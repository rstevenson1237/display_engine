// Reload during development (data contract 5.8): apply newly compiled content to a running sim, between ticks.

import { Origin, type Entity, type Sim } from '../core/index.ts';
import { hasEntityField, type Partial } from './decode.ts';
import { type CompiledContent, type ComponentsRecord, type PrefabRecord } from './kinds.ts';
import { LevelState, loadLevel } from './level.ts';
import { contentOf, findByName, loadComponent, mergeComponents } from './store.ts';

/** What a reload did, for the page's log and for tests. */
export interface ReloadResult {
  /** True when a game setting or the set of kinds changed, which needs a page reload instead. */
  needsPageReload: boolean;
  /** True when the running level's file changed, so the level restarted. */
  levelRestarted: boolean;
  /** Entities whose prefab changed and were updated. */
  updated: Entity[];
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/**
 * Replaces the sim's content with `next` and applies the changes to live entities. Call it between ticks. Config
 * fields of changed prefabs are written to every live entity made from them, with the level's spawn overrides applied
 * again; state fields and entity references are left alone; components added to or removed from a prefab are added
 * or removed. A changed level file restarts the level.
 */
export function reloadContent(sim: Sim, next: CompiledContent): ReloadResult {
  const world = sim.world;
  const { content, registry } = contentOf(world);
  const before = content.data;
  const result: ReloadResult = { needsPageReload: false, levelRestarted: false, updated: [] };
  if (!same(before.kinds['game'], next.kinds['game'])) {
    result.needsPageReload = true;
    return result;
  }
  content.replace(next);

  const state = world.resource(LevelState);
  if (state.level !== '' && !same(before.kinds['level']?.[state.level], next.kinds['level']?.[state.level])) {
    if (content.level(state.level) !== undefined) {
      loadLevel(world, state.level);
      result.levelRestarted = true;
    }
    return result;
  }

  const level = state.level === '' ? undefined : content.level(state.level);
  const builtFrom = (prefabs: CompiledContent['kinds'], prefab: string, spawn: number): ComponentsRecord | undefined => {
    const record = prefabs['prefab']?.[prefab] as PrefabRecord | undefined;
    if (record === undefined) return undefined;
    return mergeComponents(record.components, spawn >= 0 ? level?.spawns[spawn]?.components : undefined);
  };

  for (const e of world.query(Origin).entities().slice()) {
    const origin = world.get(e, Origin)!;
    const oldBuilt = builtFrom(before.kinds, origin.prefab, origin.spawn);
    const newBuilt = builtFrom(next.kinds, origin.prefab, origin.spawn);
    if (newBuilt === undefined || same(oldBuilt, newBuilt)) continue;
    result.updated.push(e);
    const resolve = (name: string): Entity => (name === 'self' ? e : findByName(world, name));
    for (const c of registry.components) {
      const was = oldBuilt?.[c.name];
      const now = newBuilt[c.name];
      if (now === undefined) {
        if (was !== undefined && world.has(e, c)) world.remove(e, c);
        continue;
      }
      const live = world.get(e, c) as Record<string, unknown> | undefined;
      if (live === undefined) {
        world.add(e, c, loadComponent(c, now as Partial, resolve));
        continue;
      }
      const fresh = loadComponent(c, now as Partial, () => 0) as Record<string, unknown>;
      for (const [key, field] of Object.entries(c.schema)) {
        if (field.isState) continue;
        if (field.kind === 'struct' || field.kind === 'list' || field.kind === 'maybe') {
          if (hasEntityField({ [key]: field })) continue;
        }
        live[key] = fresh[key];
      }
    }
  }
  return result;
}
