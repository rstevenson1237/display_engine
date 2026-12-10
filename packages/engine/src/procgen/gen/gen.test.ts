import { describe, expect, it } from 'vitest';
import { floorGrid, generateDungeon, layoutDungeon, newDungeon } from 'artgen-mapgen/dungeon/index.js';
import { createSim, fnv64, loadData, Origin, Transform, type Plugin } from '../../core/index.ts';
import {
  Generated, GenerateStats, LevelAnchors, levelRequests, loadLevel, type Content,
} from '../../content/index.ts';
import { compileOrThrow } from '../../content/fixtures.ts';
import { scenePlugin } from '../../scene/index.ts';
import {
  decodeResult, DungeonGen, DungeonMap, encodeResult, fbm, heightAt, procgenContent, sampleTerrain, ScatterGen, Terrain,
  TerrainGen, terrainHeights, type DungeonResult, type ScatterResult, type TerrainResult,
} from './index.ts';

const PLUGINS: Plugin[] = [scenePlugin, procgenContent];

const FILES = {
  'game.kdl': 'game title="Procgen"',
  'prefabs.kdl': `
prefab "rock" {
    shape "sphere" {
        size 0.6 0.6 0.6
    }
}
prefab "marker" {
    shape "box"
}
`,
  'levels.kdl': `
level "hills" {
    generate "terrain" size=32 cells=32 height=4 feature=12 flat=4
    generate "scatter" prefab="rock" density=4 spacing=1.5 radius=14 clear=4 max-slope=40
}
level "fixed" {
    generate "terrain" seed=5 size=16 cells=16
}
level "crypt" {
    generate "dungeon" seed=7 rooms=6 cols=32 rows=24 cell=2
    spawn "marker" name="boss" anchor="room-3"
}
level "empty" {
}
`,
};

const content: Content = compileOrThrow(FILES, PLUGINS);
const make = (seed = 1) => createSim({ content, plugins: [...PLUGINS], seed });

/** Settings with defaults, as a level would give them. */
const settingsOf = <G extends { schema: any }>(g: G, over: Record<string, unknown> = {}) =>
  loadData(g.schema, over as never, 'test');

const bytesHash = (r: unknown): string => fnv64(Buffer.from(encodeResult(r)).toString('base64'));

describe('noise', () => {
  it('stays in [0, 1) and repeats exactly', () => {
    const a: number[] = [], b: number[] = [];
    for (let i = 0; i < 500; i++) a.push(fbm(3, i * 0.137, i * -0.291, 4, 0.5));
    for (let i = 0; i < 500; i++) b.push(fbm(3, i * 0.137, i * -0.291, 4, 0.5));
    expect(a).toEqual(b);
    expect(Math.min(...a)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...a)).toBeLessThan(1);
  });
});

describe('the codec', () => {
  it('round-trips nested data and every typed array', () => {
    const value = {
      b: [1, 'two', { c: new Int8Array([-1, 2]) }],
      a: new Float32Array([1.5, -2.25]),
      d: new Float64Array([Math.PI]),
      e: new Uint32Array([4000000000]),
      f: new Int16Array([-300, 300, 7]),
      g: null,
    };
    const back = decodeResult(encodeResult(value)) as typeof value;
    expect([...back.a]).toEqual([1.5, -2.25]);
    expect([...(back.b[2] as { c: Int8Array }).c]).toEqual([-1, 2]);
    expect(back.d[0]).toBe(Math.PI);
    expect(back.e[0]).toBe(4000000000);
    expect([...back.f]).toEqual([-300, 300, 7]);
    expect(back.g).toBeNull();
    expect(back.b.slice(0, 2)).toEqual([1, 'two']);
  });

  it('writes the same bytes whatever order the keys were set in', () => {
    expect(bytesHash({ x: 1, y: new Uint8Array([1]) })).toBe(bytesHash({ y: new Uint8Array([1]), x: 1 }));
  });
});

describe('the generators', () => {
  it('give byte-identical results on two runs, and a fixed result for one request each', () => {
    const terrain = () => TerrainGen.generate!(settingsOf(TerrainGen, { cells: 64, flat: 6 }), 42);
    const scatter = () => ScatterGen.generate!(settingsOf(ScatterGen, { prefab: 'rock', density: 3 }), 42);
    const dungeon = () => DungeonGen.generate!(settingsOf(DungeonGen), 42);
    const hashes = [terrain, scatter, dungeon].map((f) => bytesHash(f()));
    expect([terrain, scatter, dungeon].map((f) => bytesHash(f()))).toEqual(hashes);
    // A change here means a generator's output changed: bump its version.
    expect(hashes).toMatchInlineSnapshot(`
      [
        "fa86596cb078f669",
        "ef5d241625df5a93",
        "36e8a043bef912f5",
      ]
    `);
  });

  it('make terrain with its lowest point at 0, its highest at the height, and a level patch in the middle', () => {
    const r = TerrainGen.generate!(settingsOf(TerrainGen, { size: 40, cells: 40, height: 5, flat: 5 }), 9) as TerrainResult;
    expect(r.heights.length).toBe(41 * 41);
    expect(Math.min(...r.heights)).toBe(0);
    expect(Math.max(...r.heights)).toBeCloseTo(5, 5);
    const middle = sampleTerrain(r, 0, 0)!;
    for (const [x, z] of [[2, 0], [0, -3], [-3, 3], [4.9, 0]]) expect(sampleTerrain(r, x!, z!)).toBeCloseTo(middle, 4);
    expect(sampleTerrain(r, 20.01, 0)).toBeUndefined();
  });

  it('scatter keeps its spacing, its ring and its count', () => {
    const s = settingsOf(ScatterGen, { prefab: 'rock', density: 30, spacing: 1.5, radius: 12, clear: 3 });
    const r = ScatterGen.generate!(s, 4) as ScatterResult;
    const n = r.points.length / 2;
    // 30 per 100 m² of the ring is 127 points, close to as many as 1.5 m spacing allows.
    expect(n).toBeGreaterThan(115);
    expect(n).toBeLessThanOrEqual(127);
    for (let i = 0; i < n; i++) {
      const x = r.points[i * 2]!, z = r.points[i * 2 + 1]!;
      const d = Math.hypot(x, z);
      expect(d).toBeLessThanOrEqual(12 + 1e-4);
      expect(d).toBeGreaterThanOrEqual(3 - 1e-4);
      for (let j = 0; j < i; j++) {
        expect(Math.hypot(x - r.points[j * 2]!, z - r.points[j * 2 + 1]!)).toBeGreaterThanOrEqual(1.5 - 1e-4);
      }
    }
  });

  it('dungeon cells match artgen-mapgen run directly', () => {
    const r = DungeonGen.generate!(settingsOf(DungeonGen, { rooms: 6, cols: 32, rows: 24 }), 7) as DungeonResult;
    let spec = newDungeon('generated', { cols: 32, rows: 24, seed: 7 });
    spec.gen = { ...spec.gen, rooms: 6 };
    spec = generateDungeon(spec);
    const grid = floorGrid(spec, layoutDungeon(spec));
    expect([...r.cells]).toEqual([...grid.cells]);
    expect(r.rooms.length).toBe(6);
    for (const room of r.rooms) {
      expect(r.owners[r.cells[room.y * r.cols + room.x]!]).toBe(`room:${room.id}`);
    }
  });

  it('each run within 50 ms at their larger sizes, so even the main-thread fallback fits a slow frame', () => {
    const cases = [
      () => TerrainGen.generate!(settingsOf(TerrainGen, { cells: 128, size: 128 }), 1),
      () => ScatterGen.generate!(settingsOf(ScatterGen, { prefab: 'rock', density: 2, radius: 80, spacing: 2 }), 1),
      () => DungeonGen.generate!(settingsOf(DungeonGen), 1),
    ];
    for (const run of cases) {
      run();
      const start = performance.now();
      run();
      expect(performance.now() - start).toBeLessThan(50);
    }
  });
});

describe('a level with generators', () => {
  it('places a terrain and stands every rock on it, inside its ring and off steep ground', () => {
    const sim = make();
    loadLevel(sim.world, 'hills');
    const w = sim.world;
    const terrain = w.query(Terrain).first();
    expect(terrainHeights(w, terrain)?.cells).toBe(32);
    const rocks = w.query(Origin).entities().filter((e) => w.get(e, Origin)!.prefab === 'rock');
    expect(rocks.length).toBeGreaterThan(15);
    for (const e of rocks) {
      const p = w.get(e, Transform)!.position;
      expect(p.y).toBeCloseTo(heightAt(w, p.x, p.z)!, 5);
      expect(Math.hypot(p.x, p.z)).toBeGreaterThanOrEqual(4 - 1e-3);
    }
    expect(w.resource(GenerateStats).inSim).toBe(2);
  });

  it('repeats exactly for the same game seed, and changes with it unless the level fixes the seed', () => {
    const hashOf = (seed: number, level: string) => {
      const sim = make(seed);
      loadLevel(sim.world, level);
      sim.tick(300);
      return sim.hash();
    };
    expect(hashOf(1, 'hills')).toBe(hashOf(1, 'hills'));
    const heights = (seed: number, level: string) => {
      const sim = make(seed);
      loadLevel(sim.world, level);
      return [...terrainHeights(sim.world, sim.world.query(Terrain).first())!.heights];
    };
    expect(heights(1, 'hills')).not.toEqual(heights(2, 'hills'));
    expect(heights(1, 'fixed')).toEqual(heights(2, 'fixed'));
  });

  it('uses a result already in the store instead of making it again', () => {
    const first = make();
    loadLevel(first.world, 'hills');
    const second = make();
    for (const r of levelRequests(content, second.registry, second.world.seed, 'hills')) {
      second.world.resource(Generated).set(r.key, first.world.resource(Generated).get(r.key));
    }
    loadLevel(second.world, 'hills');
    expect(second.world.resource(GenerateStats).inSim).toBe(0);
    expect(second.hash()).toBe(first.hash());
  });

  it('keeps only the level now loaded in the store', () => {
    const sim = make();
    loadLevel(sim.world, 'hills');
    expect(sim.world.resource(Generated).size).toBe(2);
    loadLevel(sim.world, 'empty');
    expect(sim.world.resource(Generated).size).toBe(0);
    expect(sim.world.query(Terrain).size).toBe(0);
  });

  it('publishes dungeon anchors before the spawns, so a spawn stands in its room', () => {
    const sim = make();
    loadLevel(sim.world, 'crypt');
    const w = sim.world;
    const anchors = w.resource(LevelAnchors);
    const rooms = [1, 2, 3, 4, 5, 6];
    // E12 added `far` and the rooms by id.
    expect([...anchors.keys()].sort()).toEqual(['entrance', 'far', ...rooms.map((i) => `room-${i}`),
      ...rooms.map((i) => `room:r${i}`)]);
    sim.tick(1);
    const boss = w.query(Origin).entities().find((e) => w.get(e, Origin)!.prefab === 'marker')!;
    expect(w.get(boss, Transform)!.position.toArray()).toEqual(anchors.get('room-3')!.toArray());
    expect(w.query(DungeonMap).size).toBe(1);
  });

  it('comes back after a restore with its anchors and heights, and runs on to the same hash', () => {
    const a = make();
    loadLevel(a.world, 'crypt');
    a.tick(10);
    const snap = a.snapshot();
    const b = make();
    b.restore(snap);
    expect([...b.world.resource(LevelAnchors).entries()].map(([k, v]) => [k, v.toArray()]))
      .toEqual([...a.world.resource(LevelAnchors).entries()].map(([k, v]) => [k, v.toArray()]));
    expect(b.world.resource(Generated).size).toBe(1);
    a.tick(60);
    b.tick(60);
    expect(b.hash()).toBe(a.hash());

    const c = make();
    loadLevel(c.world, 'hills');
    const d = make();
    d.restore(c.snapshot());
    expect(heightAt(d.world, 3, 3)).toBe(heightAt(c.world, 3, 3));
  });
});
