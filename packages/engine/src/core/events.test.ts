import { describe, expect, it } from 'vitest';
import { createSim } from './sim.ts';
import { defineComponent, defineEvent, t } from './schema.ts';
import { defineSystem } from './schedule.ts';

const Ping = defineEvent('ping', { n: t.int(), who: t.entity() });
const Other = defineEvent('other', { n: t.int() });

describe('events', () => {
  it('reach a reader before the source and a reader after it, each event exactly once (7.1 test 7)', () => {
    const early: number[] = [];
    const late: number[] = [];
    let n = 0;
    const sim = createSim({
      plugins: [{
        name: 'p',
        events: [Ping],
        systems: [
          defineSystem({ name: 'early', stage: 'step', run: (w) => { for (const e of w.events(Ping)) early.push(e.n); } }),
          defineSystem({
            name: 'source', stage: 'step', after: ['early'],
            run: (w) => {
              const count = (w.tick % 3) + 1; // 1, 2 or 3 a tick
              for (let i = 0; i < count && n < 1000; i++) w.emit(Ping, { n: n++ });
            },
          }),
          defineSystem({ name: 'late', stage: 'step', after: ['source'], run: (w) => { for (const e of w.events(Ping)) late.push(e.n); } }),
        ],
      }],
    });
    while (n < 1000) sim.tick();
    sim.tick(2);
    const all = Array.from({ length: 1000 }, (_, i) => i);
    expect(early).toEqual(all);
    expect(late).toEqual(all);
  });

  it('are kept for two ticks, then dropped', () => {
    const seen: number[][] = [];
    let readFrom = 99;
    const sim = createSim({
      plugins: [{
        name: 'p',
        events: [Ping],
        systems: [
          defineSystem({ name: 'source', stage: 'step', run: (w) => { if (w.tick === 0) w.emit(Ping, { n: 7 }); } }),
          defineSystem({
            name: 'lazy', stage: 'after',
            run: (w) => { if (w.tick >= readFrom) seen.push(w.events(Ping).map((e) => e.n)); },
          }),
        ],
      }],
    });
    readFrom = 1;
    sim.tick(3);
    expect(seen).toEqual([[7], []]);
    const again = createSim({ plugins: [{ name: 'p', events: [Ping] }] });
    again.world.emit(Ping, { n: 1 });
    expect(again.world.eventLog.save().kept).toHaveLength(1);
    again.tick(2);
    expect(again.world.eventLog.save().kept).toHaveLength(0);
  });

  it('go to listeners after each tick, in raise order across types, and only that tick\'s events', () => {
    const heard: string[] = [];
    const Marker = defineComponent('Marker', {});
    const sim = createSim({
      plugins: [{
        name: 'p',
        components: [Marker],
        events: [Ping, Other],
        systems: [defineSystem({
          name: 'source', stage: 'step',
          run: (w) => { w.emit(Ping, { n: w.tick }); w.emit(Other, { n: w.tick }); w.emit(Ping, { n: w.tick + 100 }); },
        })],
      }],
    });
    sim.on(Ping, (e) => heard.push(`ping ${e.n}`));
    const stop = sim.on(Other, (e) => heard.push(`other ${e.n}`));
    sim.tick();
    expect(heard).toEqual(['ping 0', 'other 0', 'ping 100']);
    stop();
    sim.tick();
    expect(heard.slice(3)).toEqual(['ping 1', 'ping 101']);
    sim.on(Ping, () => { sim.world.spawn(Marker); });
    expect(() => sim.tick()).toThrow(/an event listener: it must not change the world/);
  });

  it('cannot be read outside a system', () => {
    const sim = createSim({ plugins: [{ name: 'p', events: [Ping] }] });
    expect(() => sim.world.events(Ping)).toThrow(/only for systems: outside one, use sim.on/);
    expect(() => createSim().on(Ping, () => {})).toThrow(/not registered/);
  });
});
