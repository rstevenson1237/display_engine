import { describe, expect, it } from 'vitest';
import { kebab } from '../core/index.ts';
import { compileRegistry } from './compile.ts';
import { standIns } from './fixtures.ts';
import { contentReference } from './reference.ts';

describe('the generated content reference (test 14)', () => {
  it('lists every registered kind, component, block, generator, event and action', () => {
    const registry = compileRegistry([standIns]);
    const doc = contentReference(registry, 'stand-ins');
    for (const k of registry.kinds.keys()) expect(doc).toContain(`### \`${k}\``);
    for (const c of registry.components) expect(doc).toContain(`### \`${kebab(c.name)}\` (${c.name})`);
    for (const b of registry.levelBlocks.keys()) expect(doc).toContain(`### \`${b}\``);
    for (const g of registry.generators.keys()) expect(doc).toContain(`### \`${g}\``);
    for (const e of registry.events.keys()) expect(doc).toContain(`### \`${e}\``);
    for (const a of registry.actions.keys()) expect(doc).toContain(`### \`${a}\``);
  });

  it('shows names, types, defaults in KDL units, kinds and how each field is written', () => {
    const doc = contentReference(compileRegistry([standIns]));
    expect(doc).toContain('| `hp` | a number | 100 | state | property |');
    expect(doc).toContain('| `step-height` | a number | 0.3 | config | property |');
    expect(doc).toContain('| `tint` | a colour written "#rrggbb" | "#ffffff" | config | property |');
    expect(doc).toContain('| `params` | a list of a child node | (empty) | config | one `param` child node per item |');
    expect(doc).toContain('| `param › name` | text | "" | config | property, or argument 1 |');
    expect(doc).toContain('| `id` | text | "" | config | property, or argument 1 |');
  });
});
