// display-engine/procgen: generation at load time for the page (docs/design/E7-generation.md). The generators
// themselves are simulation code in display-engine/procgen/gen.

export { procgenPlugin, defaultWorker, type ProcgenOptions, type ProcgenStats, type ProcgenClient, type ProcgenPlugin } from './plugin.ts';
export { GenCache, type GenCacheOptions, type CacheLike, type StorageLike } from './cache.ts';
export {
  WorkerPool, defaultWorkers, type GenJob, type GeneratorJob, type RecipeJob, type SoundJob, type SoundCheckJob, type GenReply, type GenOutput, type WorkerLike,
} from './pool.ts';
export { serveGenerators } from './serve.ts';
export { terrainView, dungeonView, kitPieceView, terrainGeometry, dungeonBlocks } from './views.ts';
export { KitPieces, KitPieceView, kitModelKey, piecesFromModel } from './kit-view.ts';
export { groundTexture, groundTileKeys, GROUND_MAX } from './ground.ts';
export * from './gen/index.ts';
