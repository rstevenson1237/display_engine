// The crypt's first-person modules follow their contracts (docs/design/E33-first-person-modules.md).

import { describe, it } from 'vitest';
import { firstPersonChecks } from 'display-engine/contracts/first-person/checks';
import { fpsEnemyChecks } from 'display-engine/contracts/fps-enemy/checks';
import { fpsPlayerChecks } from 'display-engine/contracts/fps-player/checks';
import { firstPerson } from './first-person.ts';
import { fpsEnemy } from './fps-enemy.ts';
import { fpsPlayer } from './fps-player.ts';

describe('the crypt\'s player module', () => {
  for (const c of fpsPlayerChecks) it(`${c.rule} ${c.name}`, () => c.run(fpsPlayer), 60_000);
});

describe('the crypt\'s enemy module', () => {
  for (const c of fpsEnemyChecks) it(`${c.rule} ${c.name}`, () => c.run(fpsEnemy), 60_000);
});

describe('the crypt\'s first-person package', () => {
  for (const c of firstPersonChecks) it(`${c.rule} ${c.name}`, () => c.run(firstPerson), 60_000);
});
