// The skirmish's strategy module and its computer opponent follow their contracts. They are the engine's own, so this is
// also the test that `kit-rts` and `kit-rts-opponent` do (docs/design/E29-strategy-contract.md section 4).

import { describe, it } from 'vitest';
import { strategyChecks } from 'display-engine/contracts/strategy/checks';
import { strategyOpponentChecks } from 'display-engine/contracts/strategy-opponent/checks';
import { opponent, strategy } from './strategy.ts';

describe('the skirmish\'s strategy module', () => {
  for (const c of strategyChecks) it(`${c.rule} ${c.name}`, () => c.run(strategy), 60_000);
});

describe('the skirmish\'s computer opponent', () => {
  for (const c of strategyOpponentChecks) it(`${c.rule} ${c.name}`, () => c.run(opponent), 60_000);
});
