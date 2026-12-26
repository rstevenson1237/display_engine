// The names of the sprite contract (docs/design/E27-asset-contracts.md). The rules are in contracts/sprite/SKILL.md.

import { type SpriteMaker } from '../../makers/index.ts';

/** The contract's version. It rises when a sprite that passed may now fail. */
export const SPRITE_CONTRACT = 1;

/** What a game hands over: a maker for each kind of record that it makes sprites from. */
export type SpriteMakers = readonly SpriteMaker[];

export { defineSpriteMaker, type MadeSprite, type SpriteMaker, type SpriteState } from '../../makers/index.ts';
