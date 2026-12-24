// What generators.spec.ts runs in Node and in the browser: terrain maps and dungeons from many seeds, each as a hash.

import { loadData, type SaveValue } from 'display-engine/core';
import { DungeonGen, encodeResult, hashBytes, TerrainMapGen } from 'display-engine/procgen/gen';

/** Terrain maps and dungeons from seeds 1 to `count`. `map` is an artgen `map.json`, whose own seed is replaced. */
export function generatedHashes(map: object, count: number): { maps: string[]; dungeons: string[] } {
  const maps: string[] = [], dungeons: string[] = [];
  for (let seed = 1; seed <= count; seed++) {
    const land = loadData(TerrainMapGen.schema, {}, 'terrain-map');
    land.map = { path: 'test.map.json', data: { ...map, seed } as unknown as SaveValue };
    maps.push(hashBytes(encodeResult(TerrainMapGen.generate!(land, seed))));
    const rooms = loadData(DungeonGen.schema, { caves: 0.4, round: 0.3 }, 'dungeon');
    dungeons.push(hashBytes(encodeResult(DungeonGen.generate!(rooms, seed))));
  }
  return { maps, dungeons };
}
