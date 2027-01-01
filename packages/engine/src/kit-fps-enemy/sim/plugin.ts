// The kit's enemy plugin (docs/design/E11-first-person-kit.md section 3.2): content configs list `kitFpsEnemyContent`; sims and
// pages list `kitFpsEnemy` after `kitCommon`.

import { type Plugin } from '../../core/index.ts';
import { type FpsEnemySim } from '../../contracts/fps-enemy/sim/names.ts';
import { FpsEnemy, fpsEnemyAlarmSystem, fpsEnemyMachine, fpsEnemyNoiseSystem } from './enemy.ts';

export const kitFpsEnemyContent: Plugin = { name: 'fps-enemy', components: [FpsEnemy] };

export const kitFpsEnemy: Plugin = {
  ...kitFpsEnemyContent,
  requires: ['kit-common', 'physics', 'nav', 'ai'],
  systems: [fpsEnemyAlarmSystem, fpsEnemyMachine, fpsEnemyNoiseSystem],
};

/** The kit's enemies as the contract describes them (docs/design/E33-first-person-modules.md). */
export const kitFpsEnemyModule: FpsEnemySim = { content: kitFpsEnemyContent, plugin: kitFpsEnemy, Enemy: FpsEnemy };
