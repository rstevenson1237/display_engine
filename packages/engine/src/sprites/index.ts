// The sprite player: loads the packs `artgen export` writes, picks frames (state, facing, frame, with mirrored facings), resolves autotiles,
// plays effects, and converts isometric and oblique coordinates. It draws nothing itself: an adapter does
// (`display-engine/sprites/three`, `display-engine/sprites/canvas2d`).
export { RUNTIME_VERSION, loadPack, createPack, checkManifest, recolor, frameAt, Pack, ArtSprite, TileSet, EffectPlayer } from './pack.ts';
export type { DecodedImage, LoadOptions, FrameSelect, SpriteOptions, EffectOptions } from './pack.ts';
export { facingAngle, chooseFacing, angleDelta, angleOf } from './facing.ts';
export type { FacingChoice } from './facing.ts';
export { N, NE, E, SE, S, SW, W, NW, BLOB47, neighbourMask, reduceCorners, wang16, blob47, resolveAutotile, cellHash } from './autotile.ts';
export { decodeNormal, shadeTexel, MAX_LIGHTS } from './light.ts';
export type { LightRig, PointLight } from './light.ts';
export { StackSprite, parallaxTiles } from './stack.ts';
export type { StackOptions } from './stack.ts';
export { isoToScreen, screenToIso, depthKey, obliqueToScreen, screenToOblique, obliqueDepth } from './coords.ts';
export type { IsoTile, ObliqueTile } from './coords.ts';
export type { AnchorOf, AssetInfo, AssetRef, AtlasImage, FrameRect, PackAsset, PackFrame, PackManifest, PackStateDef, RuntimeAdapter, StateOf, VariantOf } from './types.ts';
