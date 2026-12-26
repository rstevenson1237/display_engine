// The names of the portrait contract (docs/design/E27-asset-contracts.md). The rules are in contracts/portrait/SKILL.md.

import { type PictureMaker } from '../../makers/index.ts';

/** The contract's version. It rises when a portrait that passed may now fail. */
export const PORTRAIT_CONTRACT = 1;

/** What a game hands over: a maker for each kind of record that it makes portraits from. */
export type PortraitMakers = readonly PictureMaker[];

export { definePictureMaker, type MadePicture, type PictureMaker, type Pixels } from '../../makers/index.ts';
