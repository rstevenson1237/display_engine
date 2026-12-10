// The E12 level format (docs/design/E12-levels-from-maps.md section 2): data files, hand anchors, glTF scenes,
// keeping entities through a level change, and `load-level … at`.

import { describe, expect, it } from 'vitest';
import { Quaternion, Vector3 } from 'three';
import { createSim, defineKind, Name, t, Transform, type Plugin } from '../core/index.ts';
import { compileOrThrow, gameLayer, standIns } from './fixtures.ts';
import { compileContent } from './compile.ts';
import { findByName, LevelAnchors, LevelState, loadLevel, memoryFiles, Persist } from './index.ts';
import { scenePlacements } from './scene.ts';

/** A small glTF binary: a JSON chunk only, as the compiler reads it. */
function glb(json: object): Uint8Array {
  let text = JSON.stringify(json);
  while (text.length % 4 !== 0) text += ' ';
  const body = new TextEncoder().encode(text);
  const out = new Uint8Array(20 + body.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, 0x46546c67, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, out.length, true);
  view.setUint32(12, body.length, true);
  view.setUint32(16, 0x4e4f534a, true);
  out.set(body, 20);
  return out;
}

const hall = glb({
  asset: { version: '2.0' },
  scene: 0,
  scenes: [{ nodes: [0, 3] }],
  nodes: [
    { name: 'room', translation: [10, 0, 0], children: [1, 2] },
    { name: '@warden.001', translation: [1, 0, 2], extras: { name: 'boss' } },
    { name: 'block', mesh: 0, translation: [0, 0, -4], scale: [2, 1, 1], extras: { prefab: 'crate' } },
    { name: 'scenery', mesh: 0 },
  ],
  meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
  accessors: [{ min: [-0.5, 0, -0.5], max: [0.5, 1, 0.5] }],
});

const ModelKind = defineKind('model', { file: t.str() });
const withModels: Plugin = { ...standIns, kinds: [...(standIns.kinds ?? []), ModelKind] };
const PREFABS = 'prefab "warden" {\n    health max=10\n}\nprefab "crate" {\n    tags "box"\n}';

describe('data files', () => {
  it('reports a missing file and a file that is not valid', () => {
    const missing = compileContent(gameLayer({ 'l.kdl': 'level "a" {\n    scene "nope"\n}\nmodel "nope" file="x.glb"' }), [withModels], { files: memoryFiles({}) });
    expect(missing.errors.map((e) => e.code)).toContain('E-MISSING-FILE');
    const bad = compileContent(gameLayer({ 'l.kdl': 'level "a" {\n    scene "bad"\n}\nmodel "bad" file="x.glb"' }), [withModels],
      { files: memoryFiles({ 'models/x.glb': 'not a glb' }) });
    expect(bad.errors[0]!.message).toMatch(/cannot be read/);
  });
});

describe('glTF scenes', () => {
  it('finds prefab nodes with transforms composed through their parents', () => {
    const p = scenePlacements(JSON.parse(new TextDecoder().decode(hall.subarray(20))));
    expect(p.map((x) => x.prefab)).toEqual(['warden', 'crate']);
    expect(p[0]!.position).toEqual([11, 0, 2]);
    expect(p[0]!.name).toBe('boss');
    expect(p[1]!.scale).toEqual([2, 1, 1]);
    expect(p[1]!.bounds).toEqual({ min: [-0.5, 0, -0.5], max: [0.5, 1, 0.5] });
  });

  it('spawns them in the level, turned with the scene, and adds the scene model', () => {
    const content = compileOrThrow({
      'm.kdl': 'model "hall" file="scenes/hall.glb"\n' + PREFABS,
      'l.kdl': `level "hall" {
    scene "hall" facing=90 {
        at 0 1 0
    }
}`,
    }, [withModels], { files: memoryFiles({ 'models/scenes/hall.glb': hall }) });
    const sim = createSim({ content, plugins: [withModels], seed: 1 });
    loadLevel(sim.world, 'hall');
    sim.tick(1);
    const boss = findByName(sim.world, 'boss');
    const at = sim.world.get(boss, Transform)!.position;
    // (11, 0, 2) turned 90 degrees about y is (2, 0, -11), then raised by 1.
    expect(at.x).toBeCloseTo(2, 5);
    expect(at.y).toBeCloseTo(1, 5);
    expect(at.z).toBeCloseTo(-11, 5);
    const facing = sim.world.get(boss, Transform)!.rotation;
    expect(facing.angleTo(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 2))).toBeLessThan(1e-5);
    const level = content.level('hall')!;
    expect(level.spawns.at(-1)!.components['ArtModel']).toEqual({ model: 'hall' });
  });
});

describe('anchors and moving between levels', () => {
  const content = compileOrThrow({
    'p.kdl': `prefab "hero" {
    persist
}
${PREFABS}`,
    'l.kdl': `level "one" {
    anchor "gate" {
        at 4 0 4
    }
    spawn "hero" name="hero" anchor="gate"
    spawn "warden" name="w1"
    on "level-loaded" {
        load-level "two" at="arrive"
    }
}
level "two" {
    anchor "arrive" {
        at -7 0 3
    }
    spawn "hero" name="hero" {
        at 50 0 50
    }
    spawn "warden" name="w2"
}
level "three" {
    spawn "hero" name="hero" {
        at 1 0 1
    }
}`,
  });

  it('spawns at a hand anchor, keeps a persisting entity through load-level, and stands it at the anchor', () => {
    const sim = createSim({ content, plugins: [standIns], seed: 1 });
    loadLevel(sim.world, 'one');
    const hero = findByName(sim.world, 'hero');
    expect(sim.world.get(hero, Transform)!.position.toArray()).toEqual([4, 0, 4]);
    sim.tick(1);
    expect(sim.world.resource(LevelState).level).toBe('two');
    expect(sim.world.isAlive(hero)).toBe(true);
    expect(sim.world.has(hero, Persist)).toBe(true);
    // Not made twice, and stood at the anchor, not at the spawn's place.
    expect(sim.world.query(Name).entities().filter((e) => sim.world.get(e, Name)!.value === 'hero').length).toBe(1);
    expect(sim.world.get(hero, Transform)!.position.toArray()).toEqual([-7, 0, 3]);
    expect(findByName(sim.world, 'w1')).toBe(0);
    expect(findByName(sim.world, 'w2')).not.toBe(0);
    expect(sim.world.resource(LevelAnchors).get('arrive')).toBeDefined();
  });

  it('without at, moves a persisting entity to the spawn that names it', () => {
    const sim = createSim({ content, plugins: [standIns], seed: 1 });
    loadLevel(sim.world, 'two');
    sim.tick(1);
    const hero = findByName(sim.world, 'hero');
    loadLevel(sim.world, 'three');
    sim.tick(1);
    expect(findByName(sim.world, 'hero')).toBe(hero);
    expect(sim.world.get(hero, Transform)!.position.toArray()).toEqual([1, 0, 1]);
  });

  it('publishes hand anchors again after a restore', () => {
    const sim = createSim({ content, plugins: [standIns], seed: 1 });
    loadLevel(sim.world, 'three');
    sim.tick(1);
    const other = createSim({ content, plugins: [standIns], seed: 1 });
    loadLevel(other.world, 'two');
    other.tick(1);
    const snap = other.snapshot();
    sim.restore(snap);
    expect(sim.world.resource(LevelAnchors).get('arrive')?.toArray()).toEqual([-7, 0, 3]);
  });
});
