import { describe, expect, it } from 'vitest';
import { registerPlugins } from './plugin.ts';
import { createSim } from './sim.ts';
import { defineComponent, defineEvent, t } from './schema.ts';
import { defineSystem } from './schedule.ts';

describe('plugins', () => {
  it('fail start-up on a name defined twice, naming both owners', () => {
    const A = defineComponent('Health', { hp: t.num() });
    const B = defineComponent('Health', { hp: t.num() });
    expect(() => registerPlugins([{ name: 'one', components: [A] }, { name: 'two', components: [B] }]))
      .toThrow('component "Health" is defined by both plugin "one" and plugin "two"');
    const run = () => {};
    expect(() => createSim({
      plugins: [{ name: 'a', systems: [defineSystem({ name: 's', stage: 'step', run })] },
        { name: 'b', systems: [defineSystem({ name: 's', stage: 'step', run })] }],
    })).toThrow(/system "s" is defined by both plugin "a" and plugin "b"/);
  });

  it('fail when a plugin is installed twice or a required plugin is missing', () => {
    expect(() => createSim({ plugins: [{ name: 'core' }] })).toThrow(/installed twice/);
    expect(() => createSim({ plugins: [{ name: 'fps', requires: ['physics'] }] })).toThrow(/requires plugin "physics"/);
  });

  it('keep plugin order and call setup in that order', () => {
    const log: string[] = [];
    const E = defineEvent('e', {});
    const sim = createSim({
      plugins: [{ name: 'a', events: [E], setup: () => { log.push('a'); } }, { name: 'b', setup: () => { log.push('b'); } }],
    });
    expect(log).toEqual(['a', 'b']);
    expect(sim.registry.plugins.map((p) => p.name)).toEqual(['core', 'a', 'b']);
    expect(sim.registry.components.map((c) => c.name)).toEqual(['Transform', 'Parent', 'Name', 'Origin']);
  });
});
