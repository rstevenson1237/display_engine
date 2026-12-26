// The opponent's checks have teeth (docs/design/E29-strategy-contract.md section 4): each broken copy of the engine's
// opponent below, playing on an unbroken copy of the strategy kit, fails the check for the rule it breaks.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { brokenKit, type Change } from '../../broken.testkit.ts';
import { type StrategySim } from '../../strategy/sim/index.ts';
import { type StrategyOpponent } from '../sim/index.ts';
import { strategyOpponentChecks } from './index.ts';

const kit = brokenKit('kit-rts/sim');
const player = brokenKit('kit-rts-opponent/sim');

/** The rule it breaks, and the changes: the file, the text to change and what to put there. */
const BROKEN: [rule: string, ...changes: Change[]][] = [
  ['N1', ['plugin.ts', "name: 'strategy-opponent'", "name: 'my-opponent'"]],
  ['P1', ['opponent.ts', "if ((world.get(e, m.Side) as { ai: string }).ai !== '' && ", 'if ('],
    ['opponent.ts', "if (side.ai === '' ||", "if (side.ai === '') side.ai = 'normal';\n      if ("]],
  ['P2', ['opponent.ts', 'm.defeated(world, side.team) || ', '']],
  ['P3', ['opponent.ts', 'memory.wait + content.get(RtsAiKind, side.ai).think', 'memory.wait + 1']],
  ['P4', ['opponent.ts', '{ m.train(world, b, type); break; }', "{ m.train(world, b, type); (world.get(world.query(m.Side).entities().find((e) => world.get(e, m.Side)!['team'] === team)!, m.Side) as any).stock[0].amount += 50; break; }"]],
  ['E1', ['opponent.ts', 'if (!idle(world, m, e)) continue;', 'if (!idle(world, m, e) || world.tick > 30) continue;']],
  ['E2', ['opponent.ts', 'if (f.workers.length < ai.workers) {', '{']],
  ['E3', ['opponent.ts', 'if (have >= line.count) continue;', '']],
  ['E4', ['opponent.ts', '|| building.has(site)) continue;', '|| true) continue;']],
  ['E5', ['opponent.ts', '(memory.next + k) % ai.trains.length', 'k']],
  ['A1', ['opponent.ts', 'nearestEnemy(world, m.Unit, team, bp.x, bp.z)', 'nearestEnemy(world, m.Building, team, bp.x, bp.z)']],
  ['A2', ['opponent.ts', 'waiting.length >= Math.max(1, ai.attackAt)', 'waiting.length >= 1']],
  ['A3', ['opponent.ts', 'f.army.length < ai.regroup', 'f.army.length < 0']],
  ['R1', ['opponent.ts', 'interface Forces {', 'let calls = 0;\ninterface Forces {'],
    ['opponent.ts', 'const first = Math.max(sizeX, sizeZ) + 3;', 'const first = Math.max(sizeX, sizeZ) + 3 + (calls++ % 5);']],
  ['R2', ['opponent.ts', 'interface Forces {', 'const waits = new WeakMap<object, number>();\ninterface Forces {'],
    ['opponent.ts', '      memory.wait -= dt;\n      if (memory.wait > 1e-9) continue;', '      waits.set(memory, (waits.get(memory) ?? 0) - dt);\n      if (waits.get(memory)! > 1e-9) continue;'],
    ['opponent.ts', 'memory.wait = Math.max(0, memory.wait +', 'waits.set(memory, waits.get(memory)! +'],
  ],
  ['R3', ['opponent.ts', "m.order(world, team, waiting, { order: 'attack-move', x: ep.x, z: ep.z });\n  }\n}", "m.order(world, team, waiting, { order: 'attack-move', x: ep.x + Math.sin(ep.z), z: ep.z });\n  }\n}"]],
];

const clear = (): void => { kit.clear(); player.clear(); };
beforeAll(clear);
afterAll(clear);

describe('the strategy opponent checks', () => {
  for (const [rule, ...changes] of BROKEN) {
    it(`${rule} fails an opponent that breaks it`, async () => {
      const { kitRtsModule } = await import(/* @vite-ignore */ kit.copy('whole', [])) as { kitRtsModule: StrategySim };
      const { rtsOpponent } = await import(/* @vite-ignore */ player.copy(rule, changes)) as { rtsOpponent(s: StrategySim): StrategyOpponent };
      const found = strategyOpponentChecks.filter((c) => c.rule === rule);
      expect(found).toHaveLength(1);
      const failure = await found[0]!.run(rtsOpponent(kitRtsModule)).then(() => undefined, (e: unknown) => e);
      expect(failure).toBeInstanceOf(Error);
      // The check's own words, not a crash.
      expect((failure as Error).name).toBe('Error');
    }, 60_000);
  }

  it('each have a broken opponent here, except the whole match', () => {
    expect(strategyOpponentChecks.map((c) => c.rule).filter((r) => r !== 'W1')).toEqual(BROKEN.map((b) => b[0]));
  });
});
