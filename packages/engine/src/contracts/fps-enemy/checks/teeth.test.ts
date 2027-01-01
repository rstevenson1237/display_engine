// The contract's checks have teeth (docs/design/E33-first-person-modules.md section 6): each broken copy of the kit below
// fails the check for the rule it breaks. A copy is the kit's own source with a line or a few changed, so a check that
// passes anything shows up here.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { brokenKit, type Change } from '../../broken.testkit.ts';
import { type FpsEnemySim } from '../sim/index.ts';
import { fpsEnemyChecks } from './index.ts';

const kit = brokenKit('kit-fps-enemy/sim');

/** The rule it breaks, and the changes that break it. */
const BROKEN: [rule: string, ...changes: Change[]][] = [
  ['N1', ['plugin.ts', "name: 'fps-enemy'", "name: 'my-kit'"]],
  ['N2', ['enemy.ts', '...FPS_ENEMY_FIELDS,', '...FPS_ENEMY_FIELDS, alert: t.num(8),']],
  ['E1', ['enemy.ts', 'en.retarget = en.repath;', 'en.retarget = 0;']],
  ['E2', ['enemy.ts', "!sees(w, c.entity, en.target) || distance", 'distance'],
    ['enemy.ts', 'if (seen && distance(', 'if (distance(']],
  ['E3', ['enemy.ts', 'if (alive(w, h.heard) && hostile(w, c.entity, h.heard))', 'if (alive(w, h.heard))']],
  ['E4', ['enemy.ts', '      en.provoked = true;\n    }\n  },', '    }\n  },']],
  ['E5', ['enemy.ts', '|| distance(world, e, other) > en.alert) continue;', ') continue;']],
  ['E6', ['enemy.ts', "if (en.unseen >= en.giveUp) return 'idle';", '']],
  ['E7', ['enemy.ts', '(w.get(c.entity, Armed)?.eye ?? 1.5)', '0.5']],
  ['E8', ['enemy.ts', "      tick(c) {\n        if (isDead(c)) return 'dead';\n        const en = enemy(c);\n        const w = c.world;\n        if (!alive(w, en.target)) return 'idle';\n        if (!sees",
    '      tick(c) {\n        const en = enemy(c);\n        const w = c.world;\n        if (!sees']],
  ['E8', ['enemy.ts', "        if (!alive(w, en.target)) return 'idle';\n        const seen", "        if (w.get(en.target, Health)!.dead) return 'idle';\n        const seen"]],
  ['E9', ['enemy.ts', 'if (seen !== 0) { en.target', 'if (seen !== 0 && w.get(c.entity, NavAgent) !== undefined) { en.target']],
  ['E10', ['enemy.ts', 'makeNoise(world, at, loudness', 'makeNoise(world, shot.point, loudness']],
  ['E10', ['enemy.ts', ' || !world.has(shot.shooter, FpsEnemy)', '']],
  ['R1', ['enemy.ts', 'const UP = ', 'let calls = 0;\nconst UP = '],
    ['enemy.ts', 'en.aimError * w.random()', 'en.aimError * ((calls++ % 7) / 7)']],
  ['R2', ['enemy.ts', 'const UP = ', 'const gone = new WeakMap<object, number>();\nconst UP = '],
    ['enemy.ts', 'en.unseen = seen ? 0 : en.unseen + c.dt;', 'gone.set(en, seen ? 0 : (gone.get(en) ?? 0) + c.dt);'],
    ['enemy.ts', 'en.unseen >= en.giveUp', '(gone.get(en) ?? 0) >= en.giveUp']],
  ['R3', ['enemy.ts', 'setYaw(self.rotation, sameAtan2(', 'setYaw(self.rotation, Math.atan2(']],
];

beforeAll(kit.clear);
afterAll(kit.clear);

describe('the enemy checks', () => {
  for (const [i, [rule, ...changes]] of BROKEN.entries()) {
    it(`${rule} fails a kit that breaks it (${i + 1})`, async () => {
      const entry = kit.copy(`${rule}-${i}`, changes);
      const { kitFpsEnemyModule } = await import(/* @vite-ignore */ entry) as { kitFpsEnemyModule: FpsEnemySim };
      const found = fpsEnemyChecks.filter((c) => c.rule === rule);
      expect(found).toHaveLength(1);
      const failure = await found[0]!.run(kitFpsEnemyModule).then(() => undefined, (e: unknown) => e);
      expect(failure).toBeInstanceOf(Error);
      // The check's own words, not a crash.
      expect((failure as Error).name).toBe('Error');
    }, 60_000);
  }

  it('each have a broken kit here', () => {
    expect([...new Set(BROKEN.map((b) => b[0]))]).toEqual(fpsEnemyChecks.map((c) => c.rule));
  });
});
