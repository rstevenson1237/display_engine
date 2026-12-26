// The contract's checks have teeth (docs/design/E29-strategy-contract.md section 4): each broken copy of the kit below
// fails the check for the rule it breaks. A copy is the kit's own source with a line or a few changed, so a check that
// passes anything shows up here.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { brokenKit, type Change } from '../../broken.testkit.ts';
import { type StrategySim } from '../sim/index.ts';
import { strategyChecks } from './index.ts';

const kit = brokenKit('kit-rts/sim');

/** The rule it breaks, and the changes: the file, the text to change and what to put there. */
const BROKEN: [rule: string, ...changes: Change[]][] = [
  ['N1', ['plugin.ts', "name: 'kit-rts'", "name: 'my-kit'"]],
  ['N2', ['components.ts', '...RTS_UNIT_FIELDS,', '...RTS_UNIT_FIELDS, sight: t.num(1),']],
  ['O1', ['orders.ts', 'sideOf(world, e) === team\n    && alive(world, e));', 'alive(world, e));']],
  ['O2', ['combat.ts', "if (mode === 'move' || mode === 'gather'", "if (mode === 'gather'"]],
  ['O3', ['orders.ts', 'if (queue && u.orders.length > 0) {', 'if (u.orders.length > 0) {']],
  ['O4', ['orders.ts', 'speed: units.length > 1 ? speed : 0', 'speed: 0']],
  ['O5', ['combat.ts', "u.busy = 'move'; u.started = false; }", "u.orders = []; u.busy = 'idle'; }"]],
  ['O6', ['orders.ts', 'if (!alive(world, head.target)) popOrder(world, e);', 'if (u.started) popOrder(world, e); u.started = true;']],
  ['O7', ['combat.ts', "if (mode === 'hold' || agent === undefined)", 'if (agent === undefined)'],
    ['combat.ts', "mode === 'hold' ? w.range : u.sight", 'u.sight']],
  ['O8', ['combat.ts', 'setGoal(world, e, goal.copy(u.home));', '']],
  ['O9', ['orders.ts', 'world.emit(RtsOrdered, { side: team, units: own.length, order: request.order });',
    'for (const _ of own) world.emit(RtsOrdered, { side: team, units: own.length, order: request.order });']],
  ['F1', ['combat.ts', 'const amount = w.damage * (world.has(u.target, RtsBuilding) ? w.building : 1);', 'const amount = w.damage;']],
  ['F2', ['common.ts', 'const swap = Math.abs(fx) > Math.abs(fz);', 'const swap = false;']],
  ['F3', ['combat.ts', '|| world.get(e, RtsBuilding)!.done !== true', '']],
  ['F4', ['economy.ts', 'if (p.queue.length === 0 || !alive(world, e) ||', 'if (p.queue.length === 0 ||']],
  ['E1', ['economy.ts', 'const take = Math.min(g.rate * dt, g.carry - g.held, node.amount);', 'const take = Math.min(g.carry - g.held, node.amount);']],
  ['E2', ['economy.ts', '|| world.get(d, RtsBuilding)?.done === false) continue;\n    const takes', ') continue;\n    const takes']],
  ['E3', ['economy.ts', 'head.x, head.z, settings.nextNode)', 'head.x, head.z)']],
  ['E4', ['economy.ts', 'if (hi - lo > MAX_RISE || hi - lo > sameTan(s.slope) * Math.min(size.x, size.z))', 'if (hi - lo > 9)']],
  ['E5', ['economy.ts', "if (!canAfford(world, team, type)) { refuse(world, team, 'cost'); return 0; }", '']],
  ['E6', ['economy.ts', 'h.hp = Math.min(h.max, h.hp + h.max * (1 - siteHealth) * step);', 'h.hp = h.max * (siteHealth + (1 - siteHealth) * b.progress);']],
  ['E7', ['economy.ts', ' || world.get(building, RtsBuilding)?.done === false) return', ') return']],
  ['T1', ['economy.ts', '      p.queue.shift();\n      p.progress = 0;\n', '      p.queue.shift();\n']],
  ['T2', ['economy.ts', "if (p.queue.length >= p.queueLimit) return refuse(world, team, 'queue');", '']],
  ['T3', ['economy.ts', "[{ order: 'move' as const, x: p.rally.x, z: p.rally.z, target: 0, type: '', speed: 0 }]", '[]']],
  ['T4', ['economy.ts', 'pay(world, sideOf(world, building), type, -1);', '']],
  ['T5', ['common.ts', 'if (p !== undefined) for (const q of p.queue) used += limitOf(world, q);', '']],
  ['B1', ['economy.ts', 'if (!alive(world, e) && world.has(e, NavObstacle)) world.remove(e, NavObstacle);', '']],
  ['S1', ['fog.ts', 'const s = sideFog(world, team);\n  return i < 0 || s === undefined || bitAt(s.visible, i);',
    'const s = sideFog(world, team);\n  return i < 0 || s === undefined || bitAt(s.explored, i);']],
  ['S2', ['fog.ts', 'explored[k] = explored[k]! | visible[k]!;', 'explored[k] = visible[k]!;']],
  ['M1', ['victory.ts', "s.lose === 'buildings' ? c.buildings === 0 :", '']],
  ['M2', ['victory.ts', 'if (match.over || sides.length < 2) return;', 'if (sides.length < 2) return;']],
  ['M3', ['victory.ts', "{ match.over = false; match.winner = ''; }", '{ match.over = false; }']],
  ['R1', ['economy.ts', 'const point = new Vector3();', 'const point = new Vector3();\nlet calls = 0;'],
    ['economy.ts', 'const take = Math.min(g.rate * dt,', 'const take = Math.min(g.rate * dt * (1 + (calls++ % 7) / 70),']],
  ['R2', ['combat.ts', 'const goal = new Vector3();', 'const goal = new Vector3();\nconst rests = new WeakMap<object, number>();'],
    ['combat.ts', '      armed.wait = Math.max(0, armed.wait - dt);\n      if (!alive(world, e)) continue;', '      rests.set(armed, Math.max(0, (rests.get(armed) ?? 0) - dt));\n      if (!alive(world, e)) continue;'],
    ['combat.ts', '        if (armed.wait <= 0) {\n          armed.wait = w.cooldown;', '        if ((rests.get(armed) ?? 0) <= 0) {\n          rests.set(armed, w.cooldown);']],
  ['R3', ['combat.ts', 'setYaw(tr.rotation, sameAtan2(tp.x - p.x, tp.z - p.z));', 'setYaw(tr.rotation, Math.atan2(tp.x - p.x, tp.z - p.z));']],
];

beforeAll(kit.clear);
afterAll(kit.clear);

describe('the strategy checks', () => {
  for (const [rule, ...changes] of BROKEN) {
    it(`${rule} fails a kit that breaks it`, async () => {
      const { kitRtsModule } = await import(/* @vite-ignore */ kit.copy(rule, changes)) as { kitRtsModule: StrategySim };
      const found = strategyChecks.filter((c) => c.rule === rule);
      expect(found).toHaveLength(1);
      const failure = await found[0]!.run(kitRtsModule).then(() => undefined, (e: unknown) => e);
      expect(failure).toBeInstanceOf(Error);
      // The check's own words, not a crash.
      expect((failure as Error).name).toBe('Error');
    }, 60_000);
  }

  it('each have a broken kit here, except the whole match', () => {
    expect(strategyChecks.map((c) => c.rule).filter((r) => r !== 'W1')).toEqual(BROKEN.map((b) => b[0]));
  });
});
