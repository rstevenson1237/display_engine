// The crypt's first-person module follows the contract (docs/design/E28-first-person-contract.md).

import { describe, it } from 'vitest';
import { firstPersonChecks } from 'display-engine/contracts/first-person/checks';
import { firstPerson } from './first-person.ts';

describe('the crypt\'s first-person module', () => {
  for (const c of firstPersonChecks) it(`${c.rule} ${c.name}`, () => c.run(firstPerson), 60_000);
});
