// The simulation half of the procgen module (docs/design/E7-generation.md): the engine's generators, the components
// their entities carry, and the codec that moves results between workers, the cache and the sim. Pure functions of
// their requests, so they run the same in Node, in a page and in a worker.

import { type Generator, type Plugin } from '../../core/index.ts';
import { DungeonGen, DungeonMap } from './dungeon.ts';
import { KitKind, KitPiece } from './kit.ts';
import { DungeonPlans } from './plan.ts';
import { Ground, TerrainMapGen } from './terrain-map.ts';
import { ScatterGen } from './scatter.ts';
import { Grounds, Terrain, TerrainGen } from './terrain.ts';

export { hash2, valueNoise, fbm } from './noise.ts';
export { encodeResult, decodeResult, hashBytes } from './codec.ts';
export {
  Terrain, TerrainGen, Grounds, terrainHeights, sampleTerrain, heightAt, type TerrainResult,
} from './terrain.ts';
export { ScatterGen, SCATTER_LIMIT, type ScatterResult } from './scatter.ts';
export { DungeonGen, DungeonMap, MAPGEN_VERSION, cellCentre, cellPoint, type DungeonResult } from './dungeon.ts';
export { TerrainMapGen, Ground, groundSolidAt, type TerrainMapResult } from './terrain-map.ts';
export {
  KitKind, KitPiece, PIECE_KINDS, pieceKind, piecesOf, greyboxOf, type KitData, type PieceBox,
} from './kit.ts';
export {
  planDungeon, dungeonPlan, snapDoor, DungeonPlans, type DungeonPlan, type PlacedPiece, type PlannedDoor, type SolidBox,
} from './plan.ts';

/** The engine's generators, as a worker serves them. */
export const ENGINE_GENERATORS: readonly Generator<any, any>[] = [TerrainGen, ScatterGen, DungeonGen, TerrainMapGen];

/** What content configs and Node tests list: the generators and their components. The page lists `procgenPlugin()`. */
export const procgenContent: Plugin = {
  name: 'procgen',
  kinds: [KitKind],
  components: [Terrain, DungeonMap, KitPiece, Ground],
  resources: [Grounds, DungeonPlans],
  generators: [...ENGINE_GENERATORS],
};
