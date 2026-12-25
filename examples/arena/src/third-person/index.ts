// The arena's third-person module, page half: what contracts/third-person/SKILL.md asks of a ThirdPersonView.

import { type ThirdPersonView } from 'display-engine/contracts/third-person';
import { controls, findPlayer } from './controls.ts';
import { hud } from './hud.ts';

export const thirdPersonView: ThirdPersonView = { controls, hud, findPlayer };
