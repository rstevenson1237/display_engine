// The contract's checks have teeth (docs/design/E33-first-person-modules.md section 6): each broken copy of the kit below
// fails the check for the rule it breaks. A copy is the kit's own source with a line or a few changed, so a check that
// passes anything shows up here.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { brokenKit, type Change } from '../../broken.testkit.ts';
import { type FpsPlayerSim } from '../sim/index.ts';
import { fpsPlayerChecks } from './index.ts';

const kit = brokenKit('kit-fps-player/sim');

/** The rule it breaks, and the changes that break it. */
const BROKEN: [rule: string, ...changes: Change[]][] = [
  ['N1', ['plugin.ts', "name: 'fps-player'", "name: 'my-kit'"]],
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
  ['A3', ['player.ts', ' || !world.has(shot.shooter, FpsPlayer)', '']],
  ['A4', ['player.ts', '[c.data.slot - 1]', '[c.data.slot]']],
  ['U1', ['player.ts', 'p.reach, { exclude: e }', '9, { exclude: e }']],
  ['R1', ['player.ts', 'const UP = ', 'let calls = 0;\nconst UP = '],
    ['player.ts', 'p.dirZ = c.data.z * k;', 'p.dirZ = c.data.z * k * (1 + (calls++ % 7) / 1000);']],
  ['R2', ['player.ts', 'const UP = ', 'const ways = new WeakMap<object, [number, number]>();\nconst UP = '],
    ['player.ts', '        p.dirX = c.data.x * k;\n        p.dirZ = c.data.z * k;\n', '        ways.set(p, [c.data.x * k, c.data.z * k]);\n'],
    ['player.ts', 'body.move.set(p.dirX * p.speed, 0, p.dirZ * p.speed);', 'const [x, z] = ways.get(p) ?? [0, 0];\n      body.move.set(x * p.speed, 0, z * p.speed);']],
  ['R3', ['player.ts', 'sameHypot(c.data.x', 'Math.hypot(c.data.x']],
];

beforeAll(kit.clear);
afterAll(kit.clear);

describe('the player checks', () => {
  for (const [i, [rule, ...changes]] of BROKEN.entries()) {
    it(`${rule} fails a kit that breaks it (${i + 1})`, async () => {
      const entry = kit.copy(`${rule}-${i}`, changes);
      const { kitFpsPlayerModule } = await import(/* @vite-ignore */ entry) as { kitFpsPlayerModule: FpsPlayerSim };
      const found = fpsPlayerChecks.filter((c) => c.rule === rule);
      expect(found).toHaveLength(1);
      const failure = await found[0]!.run(kitFpsPlayerModule).then(() => undefined, (e: unknown) => e);
      expect(failure).toBeInstanceOf(Error);
      // The check's own words, not a crash.
      expect((failure as Error).name).toBe('Error');
    }, 60_000);
  }

  it('each have a broken kit here, except the whole game', () => {
    expect([...new Set(BROKEN.map((b) => b[0]))]).toEqual(fpsPlayerChecks.map((c) => c.rule).filter((r) => r !== 'W1'));
  });
});
