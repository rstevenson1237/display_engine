// The artgen bridge's plugin (docs/design/E3-render-and-art.md section 8.1): its asset loaders and views.

import { type ClientPlugin } from '../render/index.ts';
import { artgenLoaders } from './loaders.ts';
import { artModelView, artSpriteView } from './views.ts';

/** Draws `art-model` and `art-sprite`, and loads artgen packs, models and tiles. List it after `scenePlugin`. */
export function artgenPlugin(): ClientPlugin {
  return {
    name: 'artgen',
    requires: ['scene'],
    views: [artModelView, artSpriteView],
    assets: (env) => artgenLoaders(env),
  };
}
