// The terrain generator (E7 design note 2.1): a square heightfield of value-noise hills, with an optional level patch
// in the middle. Its entity carries the key; the heights stay in the results store and are never saved.

import { Vector3 } from 'three';
import { defineComponent, defineGenerator, defineResource, Origin, t, Transform, type Entity, type World } from '../../core/index.ts';
import { Generated } from '../../content/index.ts';
import { fbm } from './noise.ts';

/** What the terrain generator makes. `heights` has `(cells + 1)²` values, along x then z; the lowest is 0. */
export interface TerrainResult {
  cells: number;
  size: number;
  heights: Float32Array;
}

/** A generated terrain: a square `size` metres across, centred on the entity, its heights in the results store. */
export const Terrain = defineComponent('Terrain', {
  key: t.str(),
  size: t.num(64),
  cells: t.int(64),
  low: t.color('#4b6b3a'),
  high: t.color('#9a8f6a'),
});

/** The terrains of the level now loaded, by key: where each stands. Filled by `publish`, so `heightAt` works at once. */
export const Grounds = defineResource('Grounds', () => new Map<string, { at: Vector3; result: TerrainResult }>());

export const TerrainGen = defineGenerator('terrain', {
  seed: t.maybe(t.int()),
  size: t.num(64),
  cells: t.int(64),
  height: t.num(6),
  feature: t.num(24),
  octaves: t.int(4),
  roughness: t.num(0.5),
  flat: t.num(0),
  at: t.vec3(),
  colors: t.struct({ low: t.color('#4b6b3a'), high: t.color('#9a8f6a') }),
}, {
  version: 1,
  generate(s, seed): TerrainResult {
    const cells = Math.max(1, Math.min(1024, Math.floor(s.cells)));
    const n = cells + 1;
    const step = s.size / cells;
    const feature = Math.max(0.001, s.feature);
    const raw = new Float64Array(n * n);
    for (let z = 0; z < n; z++) {
      for (let x = 0; x < n; x++) {
        const wx = x * step - s.size / 2, wz = z * step - s.size / 2;
        raw[z * n + x] = fbm(seed, wx / feature, wz / feature, s.octaves, s.roughness);
      }
    }
    if (s.flat > 0) {
      const level = fbm(seed, 0, 0, s.octaves, s.roughness);
      for (let z = 0; z < n; z++) {
        for (let x = 0; x < n; x++) {
          const wx = x * step - s.size / 2, wz = z * step - s.size / 2;
          const d = Math.sqrt(wx * wx + wz * wz);
          const f = Math.min(1, Math.max(0, (d - s.flat) / s.flat));
          const k = f * f * (3 - 2 * f);
          raw[z * n + x] = level + (raw[z * n + x]! - level) * k;
        }
      }
    }
    let lo = Infinity, hi = -Infinity;
    for (const v of raw) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
    const scale = hi > lo ? s.height / (hi - lo) : 0;
    const heights = new Float32Array(n * n);
    for (let i = 0; i < raw.length; i++) heights[i] = (raw[i]! - lo) * scale;
    return { cells, size: s.size, heights };
  },
  place(world, result, s, ctx) {
    world.spawn(
      Transform.with({ position: s.at.clone() }),
      Origin.with({ spawn: -1, seed: ctx.seed }),
      Terrain.with({ key: ctx.key, size: result.size, cells: result.cells, low: s.colors.low, high: s.colors.high }),
    );
  },
  publish(world, result, s, ctx) {
    const grounds = world.resource(Grounds);
    const store = world.resource(Generated);
    for (const key of [...grounds.keys()]) if (!store.has(key)) grounds.delete(key);
    grounds.set(ctx.key, { at: s.at.clone(), result });
  },
});

/** A terrain entity's heights, or undefined when its result is not in the store. */
export function terrainHeights(world: World, e: Entity): TerrainResult | undefined {
  const terrain = world.get(e, Terrain);
  if (terrain === undefined) return undefined;
  return world.resource(Generated).get(terrain.key) as TerrainResult | undefined;
}

/**
 * The height of a terrain at a point in its own frame (metres from its centre), on the two triangles of each cell
 * split from (x1, z0) to (x0, z1), as Rapier's heightfield and the terrain view split them. Undefined outside it.
 */
export function sampleTerrain(r: TerrainResult, x: number, z: number): number | undefined {
  const half = r.size / 2;
  const step = r.size / r.cells;
  const fx = (x + half) / step, fz = (z + half) / step;
  if (fx < 0 || fz < 0 || fx > r.cells || fz > r.cells) return undefined;
  const x0 = Math.min(r.cells - 1, Math.floor(fx)), z0 = Math.min(r.cells - 1, Math.floor(fz));
  const u = fx - x0, v = fz - z0;
  const n = r.cells + 1;
  const h00 = r.heights[z0 * n + x0]!, h10 = r.heights[z0 * n + x0 + 1]!;
  const h01 = r.heights[(z0 + 1) * n + x0]!, h11 = r.heights[(z0 + 1) * n + x0 + 1]!;
  return u + v <= 1
    ? h00 + (h10 - h00) * u + (h01 - h00) * v
    : h11 + (h01 - h11) * (1 - u) + (h10 - h11) * (1 - v);
}

/** The highest generated terrain under a world point, or undefined when none is. */
export function heightAt(world: World, x: number, z: number): number | undefined {
  const store = world.resource(Generated);
  let best: number | undefined;
  for (const [key, g] of world.resource(Grounds)) {
    if (!store.has(key)) continue;
    const h = sampleTerrain(g.result, x - g.at.x, z - g.at.z);
    if (h !== undefined && (best === undefined || g.at.y + h > best)) best = g.at.y + h;
  }
  return best;
}
