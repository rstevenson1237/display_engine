// The names of the icon contract (docs/design/E27-asset-contracts.md). The rules are in contracts/icon/SKILL.md.

import { type PictureMaker } from '../../makers/index.ts';

/** The contract's version. It rises when an icon that passed may now fail. */
export const ICON_CONTRACT = 1;

/** What a game hands over: a maker for each kind of record that it makes icons from. */
export type IconMakers = readonly PictureMaker[];

export { definePictureMaker, type MadePicture, type PictureMaker, type Pixels } from '../../makers/index.ts';
