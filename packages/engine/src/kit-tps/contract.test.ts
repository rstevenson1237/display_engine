// The engine's own third-person kit follows the contract, though the arena no longer plays on it
// (docs/design/E23-contract-trial.md section 4).

import { describe, it } from 'vitest';
import { thirdPersonChecks } from '../contracts/third-person/checks/index.ts';
import { kitTpsModule } from './sim/index.ts';

describe('kit-tps follows the third-person contract', () => {
  for (const c of thirdPersonChecks) it(`${c.rule} ${c.name}`, () => c.run(kitTpsModule), 60_000);
});
