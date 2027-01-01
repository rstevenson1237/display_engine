// The kit's enemies follow their contract (docs/design/E33-first-person-modules.md section 6).

import { describe, it } from 'vitest';
import { fpsEnemyChecks } from '../contracts/fps-enemy/checks/index.ts';
import { kitFpsEnemyModule } from './sim/index.ts';

describe('kit-fps-enemy follows the fps-enemy contract', () => {
  for (const c of fpsEnemyChecks) it(`${c.rule} ${c.name}`, () => c.run(kitFpsEnemyModule), 60_000);
});
