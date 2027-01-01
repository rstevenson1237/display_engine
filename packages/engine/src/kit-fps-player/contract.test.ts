// The kit's player follows its contract (docs/design/E33-first-person-modules.md section 6).

import { describe, it } from 'vitest';
import { fpsPlayerChecks } from '../contracts/fps-player/checks/index.ts';
import { kitFpsPlayerModule } from './sim/index.ts';

describe('kit-fps-player follows the fps-player contract', () => {
  for (const c of fpsPlayerChecks) it(`${c.rule} ${c.name}`, () => c.run(kitFpsPlayerModule), 60_000);
});
