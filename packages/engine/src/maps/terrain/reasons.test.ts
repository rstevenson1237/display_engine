// What `map check` says of an unmet requirement, rock and deep water where the height or the sea would not make them, and the positions facts report (#110).
import { describe, expect, test } from 'vitest';
import { checkRequirements, generateMap, mapFacts, newMap, type MapSpec, type Requirement } from './index.ts';

const HERE = { circle: [20, 15, 5] as [number, number, number] };
const make = (sea: number, require: Requirement[], over: Partial<MapSpec> = {}) => newMap('t', 'regional', { cols: 40, rows: 30, seed: 3, topo: { ...newMap('t', 'regional').topo, maxElevation: 2500, interval: 100, unit: 'ft' }, gen: { ...newMap('t', 'regional').gen, sea, rivers: 0 }, require, ...over });
const why = (m: MapSpec) => Object.fromEntries(checkRequirements(m).map(r => [r.id, r.why]));

describe('#110 why a requirement is unmet', () => {
  test('a terrain asked for at a height it is not found at names the height, and what came out', () => {
    const m = make(0.3, [{ id: 'wood', kind: 'terrain', terrain: 'forest', area: HERE, share: 0.8 }, { id: 'low', kind: 'height', area: HERE, low: 0, high: 80 }]), [wood, low] = checkRequirements(m);
    expect(wood!.why).toMatch(/^it came out as sand \d+%.*; low asks for 0 to 80 ft here, and forest is found at 88 to 1600 ft$/);
    expect(wood!.text).toBe('wood terrain forest 0.00 < 0.80 unmet');
    expect(low!.met).toBe(true);
    expect(low).not.toHaveProperty('why');
  });
  test('water on raised ground, an edit painted over, a later requirement, a patch too small', () => {
    expect(why(make(0.3, [{ id: 'lake', kind: 'terrain', terrain: 'water', area: HERE, share: 0.8 }, { id: 'up', kind: 'height', area: HERE, low: 400, high: 800 }])).lake).toContain('up asks for 400 to 800 ft here, and water is found at 0');
    expect(why(make(0.3, [{ id: 'wood', kind: 'terrain', terrain: 'forest', area: HERE, share: 0.8 }], { edits: [{ op: 'paint', terrain: 'desert', shape: HERE }] })).wood).toBe('it came out as desert 100%; a paint edit lays desert over it');
    expect(why(make(0.3, [{ id: 'a', kind: 'terrain', terrain: 'forest', area: HERE, share: 0.8 }, { id: 'b', kind: 'terrain', terrain: 'desert', area: HERE, share: 0.8 }])).a).toContain('b, later in the list, asks for desert here');
    expect(why(make(0.3, [{ id: 'crag', kind: 'terrain', terrain: 'rock', area: { circle: [20, 15, 0.4] }, share: 0.8, blend: 0.1 }])).crag).toContain('the area is smaller than the least patch gen.simplify');
  });
  test('a height that another requirement keeps from its ground', () => {
    const m = make(0.3, [{ id: 'hill', kind: 'height', area: HERE, low: 1000, high: 1400 }, { id: 'vale', kind: 'height', area: HERE, low: 100, high: 300 }]);
    expect(why(m).hill).toMatch(/^the ground here is at \d+ to \d+ ft; vale, later in the list, asks for 100 to 300 ft here$/);
  });
});

describe('#110 rock and deep water where they are asked for', () => {
  test('rock with a low height is a reef at the waterline', () => {
    const area = { circle: [8, 24, 2.5] as [number, number, number] };
    const m = make(0.9, [{ id: 'reef', kind: 'terrain', terrain: 'rock', area, share: 0.8 }, { id: 'low', kind: 'height', area, low: 0, high: 50 }]);
    expect(checkRequirements(m).map(r => r.met)).toEqual([true, true]);
    // rock to the water's edge, with no beach or marsh round it
    const around = mapFacts(m, { areas: [[3, 19, 13, 19, 13, 29, 3, 29]] }).areas![0];
    expect(around!.terrain.map(s => s.terrain).filter(t => !['water', 'deep'].includes(t))).toEqual(['rock']);
    expect(around!.highest.height).toBeLessThanOrEqual(100);
  });
  test('rock with no height asked for rises as it did', () => {
    const m = make(0.9, [{ id: 'crag', kind: 'terrain', terrain: 'rock', area: HERE, share: 0.8 }]);
    expect(mapFacts(m, { at: [[20, 15]] }).points![0]!.height).toBeGreaterThan(1500);
  });
  test('deep water lies where it is asked for on a map with no sea', () => {
    for (const sea of [0, 0.02]) expect(checkRequirements(make(sea, [{ id: 'abyss', kind: 'terrain', terrain: 'deep', area: HERE, share: 0.8 }]))[0]!.met, `sea ${sea}`).toBe(true);
  });
});

test('#110 facts report the position that was read, not one rounded to another terrain', () => {
  const m = make(0.3, []), f = generateMap(m), [p] = mapFacts(m, { at: [[14.17, 9.13]] }, f).points!;
  expect(p!.at).toEqual([14.17, 9.13]);
  expect(mapFacts(m, { at: [p!.at] }, f).points![0]).toEqual(p);
  expect(mapFacts(m, { areas: [[1.25, 1.25, 4.75, 1.25, 4.75, 4.75]] }, f).areas![0]!.area[0]).toEqual([1.25, 1.25]);
});
