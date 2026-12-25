// The arena's third-person module follows the contract (docs/design/E23-contract-trial.md).

import { describe, it } from 'vitest';
import { thirdPersonChecks } from 'display-engine/contracts/third-person/checks';
import { thirdPerson } from './third-person.ts';

describe('the arena\'s third-person module', () => {
  for (const c of thirdPersonChecks) it(`${c.rule} ${c.name}`, () => c.run(thirdPerson), 60_000);
});
