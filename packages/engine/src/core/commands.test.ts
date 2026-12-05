import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { createSim } from './sim.ts';
import { defineCommand, t } from './schema.ts';
import { defineSystem } from './schedule.ts';

const Move = defineCommand('move', { to: t.vec3(), tag: t.str() });

describe('commands', () => {
  it('sent in tick N arrive in tick N + 1, by player then send order, and are gone in N + 2 (7.1 test 8)', () => {
    const got: string[][] = [];
    const sim = createSim({
      plugins: [{
        name: 'p',
        commands: [Move],
        systems: [
          defineSystem({
            name: 'reader', stage: 'before',
            run: (w) => { got[w.tick] = w.commands(Move).map((c) => `${c.player}:${c.data.tag}`); },
          }),
          defineSystem({
            name: 'sender', stage: 'step',
            run: (w) => { if (w.tick === 0) sim.send(Move, { tag: 'in-tick' }, { player: 0 }); },
          }),
        ],
      }],
    });
    sim.tick(); // tick 0: the system sends during it
    sim.send(Move, { tag: 'b' }, { player: 2 });
    sim.send(Move, { tag: 'a' }, { player: 1 });
    sim.send(Move, { tag: 'c' }, { player: 2 });
    sim.tick(2);
    expect(got[0]).toEqual([]);
    expect(got[1]).toEqual(['0:in-tick', '1:a', '2:b', '2:c']);
    expect(got[2]).toEqual([]);
  });

  it('copy their data when sent and keep a recording', () => {
    const sim = createSim({ plugins: [{ name: 'p', commands: [Move] }] });
    const to = new Vector3(1, 2, 3);
    sim.send(Move, { to }, { player: 3 });
    to.x = 50;
    expect(sim.recording()).toEqual([[0, 3, 'move', { to: [1, 2, 3], tag: '' }]]);
    expect(() => createSim().send(Move, {})).toThrow(/not registered/);
  });

  it('replay a recording into the right ticks and refuse ticks that have started', () => {
    const seen: number[] = [];
    const plugin = {
      name: 'p',
      commands: [Move],
      systems: [defineSystem({ name: 'r', stage: 'before', run: (w) => { for (const c of w.commands(Move)) seen.push(w.tick, c.data.to.x); } })],
    };
    const sim = createSim({ plugins: [plugin] });
    sim.replay([[3, 0, 'move', { to: [9, 0, 0], tag: '' }]]);
    sim.tick(5);
    expect(seen).toEqual([3, 9]);
    expect(() => sim.replay([[2, 0, 'move', {}]])).toThrow(/has started/);
  });
});
