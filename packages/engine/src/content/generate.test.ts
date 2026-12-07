import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSim, defineGenerator, t, type Plugin } from '../core/index.ts';
import { compileOrThrow, standIns } from './fixtures.ts';
import { GenerateStats, levelRequests, requestKey } from './generate.ts';
import { loadLevel } from './level.ts';

let runs = 0;
const Counted = defineGenerator('counted', { seed: t.maybe(t.int()), size: t.int(4), label: t.str('a') }, {
  generate: (s, seed) => { runs += 1; return { size: s.size, seed }; },
});
const Broken = defineGenerator('broken', { seed: t.maybe(t.int()) }, {
  generate: () => { throw new Error('no room'); },
});
const extra: Plugin = { name: 'extra', generators: [Counted, Broken] };

const content = compileOrThrow({
  'game.kdl': 'game title="Keys"',
  'levels.kdl': `
level "a" {
    generate "counted" size=4
    generate "counted"
    generate "counted" seed=9 label="b"
    generate "dungeon" seed=1
}
level "b" {
    generate "counted" label="b" seed=9
    generate "broken"
}
`,
}, [standIns, extra]);

afterEach(() => vi.restoreAllMocks());

describe('request keys', () => {
  it('fill defaults, so a default written out gives the same key; seeds come from the level and game seed', () => {
    const sim = createSim({ content, plugins: [standIns, extra], seed: 3 });
    const [one, two, three] = levelRequests(content, sim.registry, 3, 'a');
    // The fixtures' dungeon has no generate function, so it is not a runnable request.
    expect(levelRequests(content, sim.registry, 3, 'a').length).toBe(3);
    expect(one!.seed).not.toBe(two!.seed);
    expect(three!.seed).toBe(9);
    const [bThree] = levelRequests(content, sim.registry, 3, 'b');
    expect(bThree!.key).toBe(three!.key);
    expect(levelRequests(content, sim.registry, 4, 'a')[2]!.key).toBe(three!.key);
    expect(levelRequests(content, sim.registry, 4, 'a')[0]!.key).not.toBe(one!.key);
  });

  it('change with the name, version, settings and seed, but not the order settings are written in', () => {
    const k = requestKey('x', 1, { a: 1, b: 2 }, 5);
    expect(requestKey('x', 1, { b: 2, a: 1 }, 5)).toBe(k);
    for (const other of [requestKey('y', 1, { a: 1, b: 2 }, 5), requestKey('x', 2, { a: 1, b: 2 }, 5),
      requestKey('x', 1, { a: 1, b: 3 }, 5), requestKey('x', 1, { a: 1, b: 2 }, 6)]) expect(other).not.toBe(k);
  });
});

describe('loading a level', () => {
  it('generates identical requests once, and loads past a generator that throws with a warning', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const sim = createSim({ content, plugins: [standIns, extra], seed: 3 });
    runs = 0;
    loadLevel(sim.world, 'a');
    expect(runs).toBe(3);
    loadLevel(sim.world, 'b');
    expect(runs).toBe(3);
    expect(sim.world.resource(GenerateStats).failed).toBe(1);
    expect(warn.mock.calls.flat().join('\n')).toMatch(/level b: generate "broken" \(key [0-9a-f]{16}\) failed.*no room/);
  });
});
