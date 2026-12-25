// Tile maps: a terrain, dungeon or settlement map as a grid of tiles, its tileset, and Tiled and LDtk files.
// `settlementTiles` lays its map out with maths that engines round differently: do not call it in simulation code.
export { dungeonTiles, mapTiles, settlementTiles, tilesetTiles, hexLayout, classAt, classCounts, DUNGEON_CLASSES, type TileGrid, type TileClass, type TileObject, type TileSource, type PropValue } from './grid.ts';
export { bindTiles, buildSheet, resolveTiles, previewTiles, flatTile, hexHeight, type TileBinding, type TileSheet, type SheetTile, type SheetOptions, type TileShape, type PackTileAsset } from './tileset.ts';
export { tiledMap, tiledTileset, tmx, tsx, wangId, objectPixels, TILED_VERSION, type TiledOrientation, type TiledOptions } from './tiled.ts';
export { ldtkProject, stableIid, ldtkIdent, LDTK_VERSION, type LdtkOptions } from './ldtk.ts';
export { exportTilemap, editorJson, type TilemapExport, type TilemapExportOptions, type TilemapFile } from './export.ts';
