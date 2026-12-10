// The content module's plugin, and loading compiled content.

import { type Plugin } from '../core/index.ts';
import { CORE_KINDS, type CompiledContent } from './kinds.ts';
import { LevelAnchors, LevelLoaded, LevelState, Persist, publishHandAnchors } from './level.ts';
import { Generated, GenerateStats, republishLevel } from './generate.ts';
import { CORE_ACTIONS, levelChangeSystem, rulesSystem } from './rules.ts';
import { Content, ContentRef, instantiatePrefab } from './store.ts';
import { refreshFromContent } from './reload.ts';

/** What the content module registers: the four core kinds, the core actions, the level state and the rules system. */
export const contentPluginBase: Plugin = {
  name: 'content',
  kinds: CORE_KINDS,
  components: [Persist],
  resources: [ContentRef, LevelState, LevelAnchors, Generated, GenerateStats],
  events: [LevelLoaded],
  actions: CORE_ACTIONS,
  systems: [rulesSystem, levelChangeSystem],
};

/** The plugin a `Content` brings to `createSim`: the base, plus `world.instantiate` bound to that content. */
export function contentPluginFor(content: Content): Plugin {
  return {
    ...contentPluginBase,
    setup(sim) {
      const ref = sim.world.resource(ContentRef);
      ref.content = content;
      ref.registry = sim.registry;
      sim.world.setInstantiator((world, prefab, overrides) => instantiatePrefab(world, prefab, { overrides }));
    },
    restored(sim, report) {
      if (report.contentChanged) refreshFromContent(sim.world);
      sim.world.resource(LevelAnchors).clear();
      publishHandAnchors(sim.world, sim.world.resource(LevelState).level);
      republishLevel(sim.world, sim.world.resource(LevelState).level);
    },
  };
}

/** Wraps compiled content (`content.gen.json`) for `createSim({ content })`. */
export function loadContent(data: CompiledContent): Content {
  return new Content(data, contentPluginFor);
}
