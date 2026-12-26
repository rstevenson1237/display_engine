// The engine's own first-person kit follows the contract (docs/design/E28-first-person-contract.md section 6).

import { describe, it } from 'vitest';
import { firstPersonChecks } from '../contracts/first-person/checks/index.ts';
import { kitFpsModule } from './sim/index.ts';

describe('kit-fps follows the first-person contract', () => {
  for (const c of firstPersonChecks) it(`${c.rule} ${c.name}`, () => c.run(kitFpsModule), 60_000);
});
