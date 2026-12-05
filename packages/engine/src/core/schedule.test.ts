import { describe, expect, it } from 'vitest';
import { defineSystem, orderSystems, type Stage, type System } from './schedule.ts';
import { createSim } from './sim.ts';

const sys = (name: string, stage: Stage, order: { after?: string[]; before?: string[] } = {}): System =>
  defineSystem({ name, stage, ...order, run() {} });

const names = (list: System[] | undefined) => (list ?? []).map((s) => s.name);

describe('system order', () => {
  it('keeps the given order when nothing constrains it', () => {
    const order = orderSystems([sys('a', 'step'), sys('b', 'step'), sys('c', 'step')]);
    expect(names(order.get('step'))).toEqual(['a', 'b', 'c']);
  });

  it('follows after and before within a stage', () => {
    const order = orderSystems([
      sys('regen', 'step', { after: ['damage'] }),
      sys('damage', 'step'),
      sys('move', 'step', { before: ['damage'] }),
      sys('decide', 'before'),
    ]);
    expect(names(order.get('step'))).toEqual(['move', 'damage', 'regen']);
    expect(names(order.get('before'))).toEqual(['decide']);
  });

  it('stops start-up on an unknown name, naming both systems (7.1 test 6)', () => {
    expect(() => orderSystems([sys('regen', 'step', { after: ['damige'] })]))
      .toThrow('system "regen" runs after "damige", which is not a system');
  });

  it('stops start-up on a cycle, naming the systems in it (7.1 test 6)', () => {
    const run = () => orderSystems([
      sys('a', 'step', { after: ['c'] }), sys('b', 'step', { after: ['a'] }), sys('c', 'step', { after: ['b'] }),
      sys('d', 'step', { after: ['c'] }),
    ]);
    expect(run).toThrow(/cycle: "a" → "b" → "c" → "a"|cycle: "b" → "c" → "a" → "b"|cycle: "c" → "a" → "b" → "c"/);
    expect(() => orderSystems([sys('x', 'step', { before: ['y'] }), sys('y', 'step', { before: ['x'] })]))
      .toThrow(/"x".*"y"|"y".*"x"/);
  });

  it('refuses ordering by name across stages, and the engine-only stages', () => {
    expect(() => orderSystems([sys('a', 'step', { after: ['b'] }), sys('b', 'after')])).toThrow(/by stage, not by name/);
    expect(() => orderSystems([sys('a', 'cleanup')])).toThrow(/belongs to the engine/);
  });

  it('runs the tick stages in order and leaves frame stages to the browser host', () => {
    const log: string[] = [];
    const s = (name: string, stage: Stage) => defineSystem({ name, stage, run: () => { log.push(name); } });
    const sim = createSim({
      plugins: [{ name: 'p', systems: [s('r', 'rules'), s('a', 'after'), s('p', 'physics'), s('st', 'step'), s('b', 'before'), s('u', 'update')] }],
    });
    sim.tick();
    expect(log).toEqual(['b', 'st', 'p', 'a', 'r']);
    sim.runFrameStage('update', 0.016);
    expect(log.at(-1)).toBe('u');
  });
});
