// Second modules for the first-person contracts (docs/design/E33-first-person-modules.md section 7). A contract that two different
// modules pass is less likely to describe only one of them, and every player must go with every enemy.

import { describe, it } from 'vitest';
import { firstPersonChecks } from 'display-engine/contracts/first-person/checks';
import { firstPersonOf } from 'display-engine/contracts/first-person/sim';
import { fpsEnemyChecks } from 'display-engine/contracts/fps-enemy/checks';
import { fpsPlayerChecks } from 'display-engine/contracts/fps-player/checks';
import { kitFpsEnemyModule } from 'display-engine/kit-fps-enemy/sim';
import { kitFpsPlayerModule } from 'display-engine/kit-fps-player/sim';
import { fpsEnemy } from './fps-enemy.ts';
import { fpsPlayer } from './fps-player.ts';

describe('the player written from the text', () => {
  for (const c of fpsPlayerChecks) it(`${c.rule} ${c.name}`, () => c.run(fpsPlayer), 60_000);
});

describe('the enemies written from the text', () => {
  for (const c of fpsEnemyChecks) it(`${c.rule} ${c.name}`, () => c.run(fpsEnemy), 60_000);
});

describe('any player goes with any enemies', () => {
  for (const [pair, whole] of [
    ['both from the text', firstPersonOf(fpsPlayer, fpsEnemy)],
    ['the player from the text, the kit\'s enemies', firstPersonOf(fpsPlayer, kitFpsEnemyModule)],
    ['the kit\'s player, the enemies from the text', firstPersonOf(kitFpsPlayerModule, fpsEnemy)],
  ] as const) for (const c of firstPersonChecks) it(`${pair}: ${c.rule}`, () => c.run(whole), 60_000);
});
