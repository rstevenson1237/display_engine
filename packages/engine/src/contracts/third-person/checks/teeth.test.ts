// The contract's checks have teeth (docs/design/E23-contract-trial.md section 4): each broken copy of the kit below fails
// the check for the rule it breaks. A copy is the kit's own source with one line changed, so a check that passes
// anything shows up here.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { type ThirdPersonSim } from '../sim/index.ts';
import { thirdPersonChecks } from './index.ts';

const src = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const kit = path.join(src, 'kit-tps/sim');
const out = path.resolve(src, '../../../.session', `teeth-${process.pid}`);

/** The rule it breaks, the file, the text to change and what to put there. */
const BROKEN: [rule: string, file: string, find: string, put: string][] = [
  ['N1', 'plugin.ts', "name: 'kit-tps'", "name: 'my-kit'"],
  ['N2', 'melee.ts', '...MELEE_FIELDS,', '...MELEE_FIELDS, hurt: t.num(1),'],
  ['P1', 'player.ts', 'const k = length > 1 ? 1 / length : 1;', 'const k = 1;'],
  ['P2', 'player.ts', 'if (c.player !== p.player) continue;', ''],
  ['P3', 'player.ts', 'p.facing = Math.abs(gap) <= step ? want', 'p.facing = Math.abs(gap) <= 9 ? want'],
  ['P4', 'player.ts', 'jumps.some((c) => c.player === p.player) && body.grounded) body.jump = true;', 'jumps.length > 0) { body.jump = true; body.grounded = true; }'],
  ['P5', 'player.ts', 'world.emit(PlayerDied, { entity: ev.entity });', '{ world.emit(PlayerDied, { entity: ev.entity }); world.emit(PlayerDied, { entity: ev.entity }); }'],
  ['D1', 'player.ts', 'p.dodging = p.dodgeTime;', 'p.dodging = p.dodgeTime * 2;'],
  ['D2', 'player.ts', 'guard(world, e, p.dodgeGuard);', ''],
  ['D3', 'player.ts', 'p.rest = p.dodgeTime + p.dodgeRest;', 'p.rest = p.dodgeTime;'],
  ['D4', 'player.ts', ': -sameSin(p.facing);', ': sameSin(p.facing);'],
  ['D5', 'player.ts', 'p.rest <= 0 && !swinging && !stunned', 'p.rest <= 0 && !swinging'],
  ['S1', 'melee.ts', 'return found.duration / (rate > 0 ? rate : 1);', 'return found.duration;'],
  ['S2', 'melee.ts', '    m.struck.push(target);\n', ''],
  ['S3', 'melee.ts', 'if (d - radiusOf(world, target) > a.reach) continue;', 'if (d > a.reach) continue;'],
  ['S4', 'melee.ts', 'm.wait = a.cooldown;', ''],
  ['S5', 'player.ts', '(swinging ? p.swingSpeed : 1)', '1'],
  ['S6', 'melee.ts', 'm.swing <= a.hitTo * m.length + EPSILON) strike', 'true) strike'],
  ['S7', 'melee.ts', "restart(world, e, 'hurt');", ''],
  ['G1', 'melee.ts', '  m.swing = -1;\n  m.struck = [];\n  m.stun', '  m.stun'],
  ['G2', 'melee.ts', 'm === undefined || !m.stagger ||', 'm === undefined ||'],
  ['G3', 'melee.ts', 'if (done <= 0) continue;', ''],
  ['L1', 'player.ts', '(yaw + Math.PI))) + score * 0.5', 'yaw)) + score * 0.5'],
  ['L2', 'player.ts', 'const right = step > 0;', 'const right = step < 0;'],
  ['L3', 'player.ts', 'gone && p.relock ?', 'gone ?'],
  ['L4', 'player.ts', '> p.lockRange * 1.5;', '> p.lockRange * 9;'],
  ['L5', 'player.ts', 'p.facing = headingTo(world.get(e, Transform)!', 'headingTo(world.get(e, Transform)!'],
  ['E1', 'enemy.ts', 'if ((d <= en.notice ||', 'if ((d <= 99 ||'],
  ['E2', 'enemy.ts', '      en.provoked = true;\n', ''],
  ['E3', 'enemy.ts', 'return striking < en.crowd;', 'return true;'],
  ['E4', 'enemy.ts', 'staggered ? en.rest * 0.25 :', ''],
  ['E5', 'enemy.ts', "if (!alive(w, en.target)) return 'idle';", ''],
  ['R1', 'enemy.ts', 'const goal = new Vector3();', 'const goal = new Vector3();\nlet calls = 0;'],
  ['R2', 'melee.ts', 'stun: t.num(0).state(),', 'stun: t.num(0).state(), '],
  ['R3', 'melee.ts', 'return sameAtan2(to.x', 'return Math.atan2(to.x'],
];

/** Some faults need more than one change. */
const ALSO: Record<string, [file: string, find: string, put: string][]> = {
  E5: [['enemy.ts', 'if (alive(c.world, en.target)) meleeAttack', 'meleeAttack']],
  R1: [['enemy.ts', 'en.restJitter * c.world.random()', 'en.restJitter * ((calls++ % 7) / 7)']],
  R2: [
    ['melee.ts', 'const FORWARD', 'const waits = new WeakMap<object, number>();\nconst FORWARD'],
    ['melee.ts', 'm.wait = a.cooldown;', 'waits.set(m, a.cooldown + 0.4);'],
    ['melee.ts', 'if (m.wait > 0) m.wait = m.wait - dt < EPSILON ? 0 : m.wait - dt;', 'waits.set(m, (waits.get(m) ?? 0) - dt);'],
    ['melee.ts', 'm.stun > 0 || m.wait > 0) return false;', 'm.stun > 0 || (waits.get(m) ?? 0) > 0) return false;'],
  ],
};

function brokenCopy(rule: string, changes: [file: string, find: string, put: string][]): string {
  const dir = path.join(out, rule);
  mkdirSync(dir, { recursive: true });
  cpSync(kit, dir, { recursive: true });
  for (const name of readdirSync(dir)) {
    if (name.endsWith('.test.ts')) { rmSync(path.join(dir, name)); continue; }
    let text = readFileSync(path.join(dir, name), 'utf8');
    for (const [file, find, put] of changes) {
      if (file !== name) continue;
      if (text.split(find).length !== 2) throw new Error(`${rule}: ${file} must hold this text once, so update the broken copy: ${find}`);
      text = text.replace(find, () => put);
    }
    writeFileSync(path.join(dir, name), text.replaceAll("from '../../", `from '${src}/`));
  }
  return path.join(dir, 'plugin.ts');
}

beforeAll(() => rmSync(out, { recursive: true, force: true }));
afterAll(() => rmSync(out, { recursive: true, force: true }));

describe('the third-person checks', () => {
  for (const [rule, file, find, put] of BROKEN) {
    it(`${rule} fails a kit that breaks it`, async () => {
      const entry = brokenCopy(rule, [[file, find, put], ...(ALSO[rule] ?? [])]);
      const { kitTpsModule } = await import(/* @vite-ignore */ entry) as { kitTpsModule: ThirdPersonSim };
      const found = thirdPersonChecks.filter((c) => c.rule === rule);
      expect(found).toHaveLength(1);
      const failure = await found[0]!.run(kitTpsModule).then(() => undefined, (e: unknown) => e);
      expect(failure).toBeInstanceOf(Error);
      // The check's own words, not a crash.
      expect((failure as Error).name).toBe('Error');
    }, 60_000);
  }

  it('each have a broken kit here, except the whole fight', () => {
    expect(thirdPersonChecks.map((c) => c.rule).filter((r) => r !== 'W1')).toEqual(BROKEN.map((b) => b[0]));
  });
});
