// Makers (docs/design/E27-asset-contracts.md): code that makes a game's assets from their records and the theme, and the files that the
// engine turns them into.

export {
  type Bone, type Clip, type MadeModel, type MadePicture, type MadeSprite, type ModelPart, type Pixels, type Skin, type Socket, type SpriteState,
  type Surface, type Track,
} from './types.ts';
export {
  assetSources, defineModelMaker, definePictureMaker, defineSpriteMaker, makersPlugin, type AssetSource, type Maker, type ModelMaker, type PictureMaker,
  type SpriteMaker,
} from './maker.ts';
export { modelProblems, pictureProblems, spriteProblems } from './problems.ts';
export { modelFacts, modelFile, type ModelFacts } from './glb.ts';
export { MADE_PACK, packSprites, type SpriteInPack } from './pack.ts';
