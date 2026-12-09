// The artgen bridge's plugin (docs/design/E3-render-and-art.md section 8.1): its asset loaders and views, and models
// generated from recipes while a level loads (E7 design note 9).

import { type AssetStore } from '../assets/index.ts';
import { type ClientPlugin } from '../render/index.ts';
import { type ProcgenPlugin } from '../procgen/plugin.ts';
import { GENERATED_MODEL, ModelGenerator, type GenerationOptions } from './generated.ts';
import { artgenLoaders } from './loaders.ts';
import { artModelView, artSpriteView } from './views.ts';

export interface ArtgenOptions extends GenerationOptions {
  /** Share the procgen plugin's worker pool for `bake="load"` models, instead of making a second pool. */
  procgen?: ProcgenPlugin;
}

export interface ArtgenPlugin extends ClientPlugin {
  /** The model generator of the last engine made with this plugin, for checks. */
  readonly last: ModelGenerator | undefined;
}

/** Draws `art-model` and `art-sprite`, and loads artgen packs, models and tiles. List it after `scenePlugin`. */
export function artgenPlugin(options: ArtgenOptions = {}): ArtgenPlugin {
  let last: ModelGenerator | undefined;
  const { procgen, ...rest } = options;
  const generation: GenerationOptions = procgen === undefined ? rest : { pool: () => procgen.last?.pool, ...rest };
  return {
    name: 'artgen',
    requires: ['scene'],
    views: [artModelView, artSpriteView],
    get last() { return last; },
    assets(env) {
      // Loaders are made before the engine's client parts; the generator joins the engine there, to be disposed.
      let store: AssetStore | undefined;
      const generator = new ModelGenerator(env.base, generation, () => store);
      last = generator;
      return {
        ...artgenLoaders(env),
        [GENERATED_MODEL]: (id, s) => { store = s; return generator.load(id); },
      };
    },
    client() {
      const generator = last;
      return { dispose: () => generator?.dispose() };
    },
  };
}
