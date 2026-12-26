// The contract's checks have teeth (docs/design/E28-first-person-contract.md section 6): each broken copy of the kit
// below fails the check for the rule it breaks. A copy is the kit's own source with a line or a few changed, so a check
// that passes anything shows up here.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { brokenKit, type Change } from '../../broken.testkit.ts';
import { type FirstPersonSim } from '../sim/index.ts';
import { firstPersonChecks } from './index.ts';

const kit = brokenKit('kit-fps/sim');

/** The rule it breaks, and the changes that break it. */
const BROKEN: [rule: string, ...changes: Change[]][] = [
  ['N1', ['plugin.ts', "name: 'kit-fps'", "name: 'my-kit'"]],
  ['N2', ['player.ts', '...FPS_PLAYER_FIELDS,', '...FPS_PLAYER_FIELDS, speed: t.num(4),']],
  ['P1', ['player.ts', 'const k = length > 1 ? 1 / length : 1;', 'const k = 1;']],
  ['P2', ['player.ts', 'uses.find((c) => c.player === p.player)', 'uses[0]']],
  ['P3', ['player.ts', '&& body.grounded) body.jump = true;', ') { body.jump = true; body.grounded = true; }']],
  ['P4', ['player.ts', 'if (dead(world, e)) continue;', '']],
  ['P5', ['player.ts', 'setYaw(tr.rotation, yaw + Math.PI);', 'setYaw(tr.rotation, yaw);']],
  ['A1', ['player.ts', 'tr.position.y + eyeHeight(world, e)', 'tr.position.y + 1.6']],
  ['A2', ['player.ts', 'fireWeapon(world, e, eye, aim);', 'world.get(e, Armed)!.wait = 0; fireWeapon(world, e, eye, aim);'],
    ['player.ts', '  carriedWeapons, Died,', '  Armed, carriedWeapons, Died,']],
  ['A3', ['player.ts', 'makeNoise(world, at, loudness, shot.shooter);', 'makeNoise(world, shot.point, loudness, shot.shooter);']],
  ['A4', ['player.ts', '[c.data.slot - 1]', '[c.data.slot]']],
  ['U1', ['player.ts', 'p.reach, { exclude: e }', '9, { exclude: e }']],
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
  ['E9', ['enemy.ts', 'if (seen !== 0) { en.target', 'if (seen !== 0 && w.get(c.entity, NavAgent) !== undefined) { en.target']],
  ['R1', ['enemy.ts', 'const UP = ', 'let calls = 0;\nconst UP = '],
    ['enemy.ts', 'en.aimError * w.random()', 'en.aimError * ((calls++ % 7) / 7)']],
  ['R2', ['player.ts', 'const UP = ', 'const ways = new WeakMap<object, [number, number]>();\nconst UP = '],
    ['player.ts', '        p.dirX = c.data.x * k;\n        p.dirZ = c.data.z * k;\n', '        ways.set(p, [c.data.x * k, c.data.z * k]);\n'],
    ['player.ts', 'body.move.set(p.dirX * p.speed, 0, p.dirZ * p.speed);', 'const [x, z] = ways.get(p) ?? [0, 0];\n      body.move.set(x * p.speed, 0, z * p.speed);']],
  ['R3', ['enemy.ts', 'setYaw(self.rotation, sameAtan2(', 'setYaw(self.rotation, Math.atan2(']],
];

beforeAll(kit.clear);
afterAll(kit.clear);

describe('the first-person checks', () => {
  for (const [rule, ...changes] of BROKEN) {
    it(`${rule} fails a kit that breaks it`, async () => {
      const entry = kit.copy(rule, changes);
      const { kitFpsModule } = await import(/* @vite-ignore */ entry) as { kitFpsModule: FirstPersonSim };
      const found = firstPersonChecks.filter((c) => c.rule === rule);
      expect(found).toHaveLength(1);
      const failure = await found[0]!.run(kitFpsModule).then(() => undefined, (e: unknown) => e);
      expect(failure).toBeInstanceOf(Error);
      // The check's own words, not a crash.
      expect((failure as Error).name).toBe('Error');
    }, 60_000);
  }

  it('each have a broken kit here, except the whole game', () => {
    expect(firstPersonChecks.map((c) => c.rule).filter((r) => r !== 'W1')).toEqual(BROKEN.map((b) => b[0]));
  });
});
