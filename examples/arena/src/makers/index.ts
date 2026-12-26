// Everything that the arena makes from records and its theme.

import { models } from './raider.ts';
import { icons } from './icon.ts';
import { sprites } from './hound.ts';
import { portraits } from './portrait.ts';

export const makers = [...models, ...sprites, ...portraits, ...icons];
