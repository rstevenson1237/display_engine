// E16 tests in Node (docs/design/E16-effects-and-performance.md section 5): effect and particle records, the spawn-effect
// action, palettes and team rows (which kit-common sets), and budgets. Here because the team rows are kit-common's;
// drawing is covered by tests/accept/effects.spec.ts.

import { describe, expect, it } from 'vitest';
import { createSim } from '../../core/index.ts';
import { findByName, loadLevel } from '../../content/index.ts';
import { compileOrThrow } from '../../content/fixtures.ts';
import { BudgetKind, PaletteKind, QualityKind, Recolor, scenePlugin } from '../../scene/index.ts';
import { kitCommonContent } from './plugin.ts';
import { teamColorsSystem } from './health.ts';
import { EffectKind, EffectRequested, Effects, ParticlesKind, effectsContent } from '../../effects/sim/index.ts';

const files = {
  'game.kdl': 'game title="Effects"',
  'look.kdl': `
particles "sparks" count=24 max=512 life=0.5 speed=4 spread=60 gravity=-9 size=0.12 size-end=0.02 color="#ffd080" color-end="#ff4020"
effect "muzzle" particles="sparks" anchor="muzzle" {
    offset 0 0 0.2
}
effect "flicker" loop=#true every=0.5 particles="sparks"
palette "teams" {
    key "#b8bcc8" "#d8c890"
    row "blue" "#4a8cff" "#5a9cff"
    row "red" "#ff5a4a" "#ff7a6a"
}
budget "default" calls=300 tick-ms=6
budget "hall" calls=120
`,
  'levels.kdl': `
prefab "gun" {
    effects {
        on "fired" "muzzle"
        always "flicker"
    }
    recolor "teams"
    team "red"
}
level "hall" {
    spawn "gun" name="gun"
    on "level-loaded" {
        spawn-effect "muzzle" entity="gun"
        spawn-effect "muzzle" {
            at 1 2 3
        }
    }
}
`,
};

const plugins = [scenePlugin, effectsContent, kitCommonContent];

describe('effects in the sim', () => {
  it('reads particles and effects, and spawn-effect raises effect-requested at an entity or a point', () => {
    const content = compileOrThrow(files, plugins);
    const sparks = content.get(ParticlesKind, 'sparks');
    expect(sparks.count).toBe(24);
    expect(sparks.spread).toBeCloseTo(Math.PI / 3);
    expect(sparks.blend).toBe('add');
    expect(content.get(EffectKind, 'muzzle').offset.z).toBeCloseTo(0.2);
    const sim = createSim({ content, plugins, seed: 1 });
    const asked: string[] = [];
    sim.on(EffectRequested, (e) => asked.push(`${e.effect} ${e.entity === 0 ? 'point' : 'gun'} ${e.at.x},${e.at.y},${e.at.z}`));
    loadLevel(sim.world, 'hall');
    sim.tick();
    expect(asked).toEqual(['muzzle gun 0,0,0', 'muzzle point 1,2,3']);
    const fx = sim.world.get(findByName(sim.world, 'gun'), Effects)!;
    expect(fx.on).toEqual([{ event: 'fired', effect: 'muzzle', field: '', at: '' }]);
    expect(fx.always).toEqual(['flicker']);
  });
});

describe('palettes and budgets', () => {
  it('reads keys and rows, and an entity with no row takes its team', () => {
    const content = compileOrThrow(files, plugins);
    const p = content.get(PaletteKind, 'teams');
    expect(p.keys).toEqual([0xb8bcc8, 0xd8c890]);
    expect(p.rows.map((r) => r.name)).toEqual(['blue', 'red']);
    expect(p.rows[1]!.colors).toEqual([0xff5a4a, 0xff7a6a]);
    const sim = createSim({ content, plugins: [...plugins, { name: 'colours', systems: [teamColorsSystem] }], seed: 1 });
    loadLevel(sim.world, 'hall');
    const gun = findByName(sim.world, 'gun');
    expect(sim.world.get(gun, Recolor)!.row).toBe('');
    sim.tick();
    expect(sim.world.get(gun, Recolor)!.row).toBe('red');
  });

  it('reads budgets by level, with defaults for what a record leaves out', () => {
    const content = compileOrThrow(files, plugins);
    expect(content.get(BudgetKind, 'hall').calls).toBe(120);
    expect(content.get(BudgetKind, 'hall').tickMs).toBe(8);
    expect(content.get(BudgetKind, 'default').tickMs).toBe(6);
    expect(content.has(QualityKind, 'medium')).toBe(false);
  });
});
