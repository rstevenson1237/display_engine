// display-engine/artgen: the bridge to artgen's exported packs and models (docs/design/E3-render-and-art.md 8), and
// models generated from artgen recipes while a level loads (docs/design/E7-generation.md section 9).

export { artgenPlugin, type ArtgenOptions, type ArtgenPlugin } from './plugin.ts';
export { artgenLoaders, type LoadedModel, type AnyPack } from './loaders.ts';
export { artModelView, artSpriteView, ModelView, SpriteView } from './views.ts';
export {
  GENERATED_MODEL, ModelGenerator, generatedModelKey, parseGeneratedId, variantOf, seedOf, modelRequestOf,
  prefabModelRequest, type ModelRequest, type RecipeBundle, type GenerationOptions, type GenerationStats,
} from './generated.ts';
