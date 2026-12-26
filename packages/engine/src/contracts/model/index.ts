// The names of the model contract (docs/design/E27-asset-contracts.md). The rules are in contracts/model/SKILL.md.

import { type ModelMaker } from '../../makers/index.ts';

/** The contract's version. It rises when a model that passed may now fail. */
export const MODEL_CONTRACT = 1;

/** What a game hands over: a maker for each kind of record that it makes models from. */
export type ModelMakers = readonly ModelMaker[];

export { defineModelMaker, type Bone, type Clip, type MadeModel, type ModelMaker, type ModelPart, type Skin, type Socket, type Surface, type Track } from '../../makers/index.ts';
