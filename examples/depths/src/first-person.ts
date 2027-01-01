// The first-person package: this game's modules, joined. To change one, change its own file.

import { firstPersonOf } from 'display-engine/contracts/first-person/sim';
import { fpsPlayer } from './fps-player.ts';
import { fpsEnemy } from './fps-enemy.ts';

export const firstPerson = firstPersonOf(fpsPlayer, fpsEnemy);
