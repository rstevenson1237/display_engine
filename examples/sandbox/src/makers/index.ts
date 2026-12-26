// Everything that the sandbox makes in code from records and its theme (docs/design/E27-asset-contracts.md): one example for each asset contract.

import { type Maker } from 'display-engine/makers';
import { icons } from './icon/index.ts';
import { models } from './model/index.ts';
import { portraits } from './portrait/index.ts';
import { sprites } from './sprite/index.ts';

export const makers: Maker[] = [...models, ...sprites, ...portraits, ...icons];
