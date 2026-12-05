import { describe, expect, it } from 'vitest';
import { createSim, Transform, defineSystem, type Plugin } from '../core/index.ts';
import { compileContent, loadContent } from '../content/index.ts';
import { formatError } from '../content/errors.ts';
import { readFileSync } from 'node:fs';
import {
  Animator, ArtModel, ArtSprite, DisplayKind, Light, ModelKind, QualityKind, RenderSettingsKind, Shape, scenePlugin,
  setAnimation, Environment,
} from './index.ts';

const GAME = `
pack "main" pixels-per-metre=24 normals=#true
model "orc" height=1.8
model "warden" height=1.6
sprite "ghoul" pack="main" kind="creature" facings=8 {
    states "idle" "walk"
    size 32 32
}
prefab "crate" {
    shape "box" color="#806040" {
        size 1 0.5 1
    }
}
prefab "warden" {
    art-model "warden" scale=0.8
    animator state="walk"
}
prefab "ghoul" {
    art-sprite "ghoul" lit=#true
}
prefab "lamp" {
    light "spot" color="#ffc890" intensity=2.6 range=6 angle=45 cast-shadow=#true
}
level "yard" {
    environment background="#06070c" {
        fog "#06070c" near=2.5 far=9
        sky top="#101828" bottom="#06070c"
        sun "#fff0d0" intensity=1.2 {
            direction -0.4 -1 -0.3
        }
    }
}
`;

const GENERATED = `
model "warden" file="warden.rigged.glb" rigged=#true height=1.686 {
    bounds {
        min -0.37 -0.06 -0.2
        max 0.37 1.62 0.18
    }
    clip "idle" duration=2 loop=#true
    clip "walk" duration=0.5 loop=#true
    lods 0 6.74 20.23
}
`;

function compile(generated = GENERATED) {
  const layers = [
    // The engine content layer itself, as packages/engine/content holds it.
    { name: 'engine', files: [{ path: 'engine/render.kdl', text: readFileSync(new URL('../../content/render.kdl', import.meta.url), 'utf8') }] },
    { name: 'game', files: [{ path: 'content/game.kdl', text: GAME }] },
    { name: 'art', files: [{ path: 'art.gen/art.kdl', text: generated }] },
  ];
  return compileContent(layers, [scenePlugin]);
}

describe('scene data', () => {
  it('decodes every scene component and kind, and the engine layer compiles (test 1)', () => {
    const result = compile();
    expect(result.errors.map(formatError)).toEqual([]);
    const content = loadContent(result.content!);
    const prefabs = result.content!.kinds['prefab'] as Record<string, { components: Record<string, any> }>;
    expect(prefabs['crate']!.components['Shape']).toEqual({ kind: 'box', size: [1, 0.5, 1], color: 0x806040 });
    expect(prefabs['warden']!.components['ArtModel']).toEqual({ model: 'warden', scale: 0.8 });
    expect(prefabs['ghoul']!.components['ArtSprite']).toEqual({ sprite: 'ghoul', lit: true });
    expect(prefabs['lamp']!.components['Light']).toMatchObject({ kind: 'spot', range: 6, castShadow: true });
    expect(prefabs['lamp']!.components['Light'].angle).toBeCloseTo(Math.PI / 4);
    const level = result.content!.kinds['level']!['yard'] as { blocks: Record<string, any> };
    expect(level.blocks['environment']).toMatchObject({
      background: 0x06070c, fog: { near: 2.5, far: 9 }, sun: { intensity: 1.2, direction: [-0.4, -1, -0.3] },
    });
    expect(content.get(DisplayKind, 'pixel').internalHeight).toBe(200);
    expect(content.get(QualityKind, 'high').shadowMapSize).toBe(2048);
    expect(content.get(RenderSettingsKind, 'default').quality).toBe('medium');
    expect(Environment.name).toBe('environment');
  });

  it('lets the generated layer replace a stand-in model whole (test 2)', () => {
    const content = loadContent(compile().content!);
    const warden = content.get(ModelKind, 'warden');
    expect(warden.file).toBe('warden.rigged.glb');
    expect(warden.clips.map((c) => c.state)).toEqual(['idle', 'walk']);
    expect(warden.bounds.max.y).toBeCloseTo(1.62);
    expect(content.get(ModelKind, 'orc')).toMatchObject({ file: '', height: 1.8 });
  });

  it('fails the check when a prefab names a model that does not exist', () => {
    const layers = [{ name: 'game', files: [{ path: 'a.kdl', text: 'prefab "a" {\n  art-model "nope"\n}\n' }] }];
    const result = compileContent(layers, [scenePlugin]);
    expect(result.errors.map((e) => e.code)).toEqual(['E-MISSING-REF']);
  });

  it('writes Animator.since only when the state changes, and keeps it across save and restore (test 3)', () => {
    const content = loadContent(compile().content!);
    const walker = defineSystem({
      name: 'walker',
      stage: 'step',
      run(world) {
        for (const e of world.query(Animator)) setAnimation(world, e, world.tick < 10 ? 'idle' : 'walk');
      },
    });
    const game: Plugin = { name: 'game', requires: ['scene'], systems: [walker] };
    const make = () => createSim({ plugins: [scenePlugin, game], content, seed: 3, tickRate: 30 });
    const sim = make();
    const e = sim.world.spawn(Animator, Transform, ArtModel.with({ model: 'warden' }));
    sim.tick(5);
    expect(sim.world.get(e, Animator)!.since).toBe(0);
    sim.tick(10);
    expect(sim.world.get(e, Animator)).toMatchObject({ state: 'walk', since: 10 });
    const saved = sim.snapshot();
    const other = make();
    other.restore(saved);
    expect(other.world.get(e, Animator)).toMatchObject({ state: 'walk', since: 10 });
    other.tick(20);
    sim.tick(20);
    expect(other.hash()).toBe(sim.hash());
    expect(Shape.args).toEqual(['kind']);
    expect(Light.args).toEqual(['kind']);
    expect(ArtSprite.args).toEqual(['sprite']);
  });
});
