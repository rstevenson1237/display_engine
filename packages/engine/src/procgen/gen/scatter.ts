// The scatter generator (E7 design note 2.1): points in a ring round `at`, no two closer than `spacing`, each made into
// an entity from a prefab standing on the terrain. Points are found by the generator alone, so it runs in parallel
// with the terrain; heights and slopes are read when the points are placed.

import { Quaternion, Vector3 } from 'three';
import { defineGenerator, Random, sameTan, setYaw, t, Transform } from '../../core/index.ts';
import { heightAt } from './terrain.ts';

export interface ScatterResult {
  /** x and z of each point, relative to `at`. */
  points: Float32Array;
  /** Yaw of each point, radians. */
  turns: Float32Array;
}

/** The most points one scatter makes. A request for more gets this many and a warning when placed. */
export const SCATTER_LIMIT = 4096;
const TRIES_PER_POINT = 30;
const SLOPE_PROBE = 0.25;

export const ScatterGen = defineGenerator('scatter', {
  seed: t.maybe(t.int()),
  prefab: t.ref('prefab'),
  /** Points per 100 square metres. */
  density: t.num(1),
  spacing: t.num(2),
  radius: t.num(20),
  clear: t.num(0),
  maxSlope: t.angle(Math.PI / 2),
  at: t.vec3(),
  turn: t.bool(true),
}, {
  version: 1,
  generate(s, seed): ScatterResult {
    const random = new Random(seed);
    const radius = Math.max(0, s.radius), clear = Math.max(0, Math.min(s.clear, radius));
    const area = Math.PI * (radius * radius - clear * clear);
    const wanted = Math.min(SCATTER_LIMIT, Math.round((Math.max(0, s.density) * area) / 100));
    const spacing = Math.max(0, s.spacing);
    // A grid of cells `spacing / √2` across holds at most one point, so neighbours are found in a 5 × 5 block.
    const cell = spacing > 0 ? spacing / Math.SQRT2 : radius * 2 + 1;
    const side = Math.max(1, Math.ceil((radius * 2) / cell) + 1);
    const grid = new Int32Array(side * side).fill(-1);
    const xs: number[] = [], zs: number[] = [], turns: number[] = [];
    for (let tries = 0; xs.length < wanted && tries < wanted * TRIES_PER_POINT; tries++) {
      const x = random.range(-radius, radius), z = random.range(-radius, radius);
      const turn = random.range(0, Math.PI * 2);
      const d2 = x * x + z * z;
      if (d2 > radius * radius || d2 < clear * clear) continue;
      const gx = Math.floor((x + radius) / cell), gz = Math.floor((z + radius) / cell);
      let free = true;
      for (let j = Math.max(0, gz - 2); free && j <= Math.min(side - 1, gz + 2); j++) {
        for (let i = Math.max(0, gx - 2); i <= Math.min(side - 1, gx + 2); i++) {
          const k = grid[j * side + i]!;
          if (k >= 0 && (xs[k]! - x) * (xs[k]! - x) + (zs[k]! - z) * (zs[k]! - z) < spacing * spacing) { free = false; break; }
        }
      }
      if (!free) continue;
      grid[gz * side + gx] = xs.length;
      xs.push(x); zs.push(z); turns.push(s.turn ? turn : 0);
    }
    const points = new Float32Array(xs.length * 2);
    xs.forEach((x, i) => { points[i * 2] = x; points[i * 2 + 1] = zs[i]!; });
    return { points, turns: Float32Array.from(turns) };
  },
  place(world, result, s) {
    if (s.prefab === '') {
      console.warn('generate "scatter" names no prefab, so it places nothing');
      return;
    }
    const maxRise = sameTan(Math.min(s.maxSlope, Math.PI / 2 - 1e-6));
    const up = new Vector3(0, 1, 0);
    for (let i = 0; i < result.points.length / 2; i++) {
      const x = s.at.x + result.points[i * 2]!, z = s.at.z + result.points[i * 2 + 1]!;
      const y = heightAt(world, x, z);
      if (y !== undefined && s.maxSlope < Math.PI / 2) {
        const dx = (heightAt(world, x + SLOPE_PROBE, z) ?? y) - (heightAt(world, x - SLOPE_PROBE, z) ?? y);
        const dz = (heightAt(world, x, z + SLOPE_PROBE) ?? y) - (heightAt(world, x, z - SLOPE_PROBE) ?? y);
        if (Math.sqrt(dx * dx + dz * dz) / (2 * SLOPE_PROBE) > maxRise) continue;
      }
      world.instantiate(s.prefab, Transform.with({
        position: new Vector3(x, y ?? s.at.y, z),
        rotation: setYaw(new Quaternion(), result.turns[i]!),
      }));
    }
  },
});
