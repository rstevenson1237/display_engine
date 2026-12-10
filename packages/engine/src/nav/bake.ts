// Baking navigation data from the level (docs/design/E10-navigation-and-ai.md sections 2.2 and 2.5). Reads solid
// colliders and generated terrain; writes nothing to the world.

import { Matrix4, Vector3 } from 'three';
import { sameTan, worldTransform, type DataOf, type Entity, type World } from '../core/index.ts';
import { Collider, RigidBody } from '../physics/components.ts';
import { Shape } from '../scene/index.ts';
import { DungeonMap, dungeonPlan, groundSolidAt, heightAt } from '../procgen/gen/index.ts';
import { NavGrid } from './grid.ts';
import { type NavGridArea } from './components.ts';

/** A solid collider as a box in its entity's space: `center` and `half` are local, `matrix` is the entity's world. */
export interface Solid {
  entity: Entity;
  matrix: Matrix4;
  inverse: Matrix4;
  center: Vector3;
  half: Vector3;
  /** A floor plane: walkable, never blocks a grid. */
  plane: boolean;
  /** World-space bounds. */
  min: Vector3;
  max: Vector3;
}

/** What the bake may read: whether the scene's shapes and procgen's terrain are registered in this sim. */
export interface BakeContext {
  hasShape: boolean;
  hasTerrain: boolean;
}

/** Every solid collider that does not move: no sensor, and no body other than a fixed one. In id order. */
export function solids(world: World, ctx: BakeContext): Solid[] {
  const out: Solid[] = [];
  // An entity with no Transform stands at the origin, as physics places it.
  for (const e of world.query(Collider)) {
    const c = world.get(e, Collider)!;
    if (c.sensor) continue;
    const body = world.get(e, RigidBody);
    if (body !== undefined && body.type !== 'fixed') continue;
    let kind: string = c.shape;
    const size = new Vector3().copy(c.size);
    if (kind === 'auto') {
      const shape = ctx.hasShape ? world.get(e, Shape) : undefined;
      kind = shape?.kind ?? 'box';
      if (shape !== undefined) size.copy(shape.size);
    }
    const plane = kind === 'plane';
    const half = plane
      ? new Vector3(size.x / 2, 0.05, size.z / 2)
      : new Vector3(size.x / 2, size.y / 2, (kind === 'box' ? size.z : size.x) / 2);
    const center = plane ? new Vector3(c.offset.x, c.offset.y - 0.05, c.offset.z)
      : new Vector3(c.offset.x, half.y + c.offset.y, c.offset.z);
    const matrix = worldTransform(world, e);
    const min = new Vector3(Infinity, Infinity, Infinity), max = new Vector3(-Infinity, -Infinity, -Infinity);
    const p = new Vector3();
    for (let k = 0; k < 8; k++) {
      p.set(center.x + (k & 1 ? half.x : -half.x), center.y + (k & 2 ? half.y : -half.y),
        center.z + (k & 4 ? half.z : -half.z)).applyMatrix4(matrix);
      min.min(p);
      max.max(p);
    }
    out.push({ entity: e, matrix, inverse: matrix.clone().invert(), center, half, plane, min, max });
  }
  // A dungeon built from a kit: its plan's boxes (E12 design note 3.3).
  if (ctx.hasTerrain) {
    for (const e of world.query(DungeonMap)) {
      const plan = dungeonPlan(world, e);
      if (plan === undefined) continue;
      const matrix = worldTransform(world, e);
      const inverse = matrix.clone().invert();
      for (const b of plan.solids) {
        const center = new Vector3(b.cx, b.cy, b.cz), half = new Vector3(b.hx, b.hy, b.hz);
        const min = new Vector3().subVectors(center, half).applyMatrix4(matrix);
        const max = new Vector3().addVectors(center, half).applyMatrix4(matrix);
        out.push({ entity: e, matrix, inverse, center, half, plane: false, min: min.clone().min(max), max: max.max(min) });
      }
    }
  }
  return out;
}

/** A short text that changes when any solid moves, appears or goes: the bake reruns only when it changes. */
export function solidsKey(list: readonly Solid[]): string {
  let s = `${list.length}`;
  for (const b of list) s += `|${b.entity}:${b.matrix.elements.map((n) => n.toFixed(4)).join(',')}`;
  return s;
}

const a = new Vector3(), b = new Vector3();

/** True when the segment from `p0` to `p1` (world) passes through the solid's box grown by `grow` along x and z. */
function segmentHits(s: Solid, p0: Vector3, p1: Vector3, grow: number): boolean {
  a.copy(p0).applyMatrix4(s.inverse).sub(s.center);
  b.copy(p1).applyMatrix4(s.inverse).sub(s.center);
  let t0 = 0, t1 = 1;
  const lo = [-(s.half.x + grow), -s.half.y, -(s.half.z + grow)];
  const hi = [s.half.x + grow, s.half.y, s.half.z + grow];
  const from = [a.x, a.y, a.z], d = [b.x - a.x, b.y - a.y, b.z - a.z];
  for (let k = 0; k < 3; k++) {
    if (Math.abs(d[k]!) < 1e-12) {
      if (from[k]! < lo[k]! || from[k]! > hi[k]!) return false;
      continue;
    }
    let u = (lo[k]! - from[k]!) / d[k]!, v = (hi[k]! - from[k]!) / d[k]!;
    if (u > v) [u, v] = [v, u];
    t0 = Math.max(t0, u);
    t1 = Math.min(t1, v);
    if (t0 > t1) return false;
  }
  return true;
}

/** Bakes a grid for the area of a `nav-grid` on an entity at `at`. */
export function bakeGrid(world: World, ctx: BakeContext, area: DataOf<(typeof NavGridArea)['schema']>, at: Vector3,
  list: readonly Solid[]): NavGrid {
  const width = Math.max(1, Math.round(area.size.x / area.cell));
  const depth = Math.max(1, Math.round(area.size.y / area.cell));
  const grid = new NavGrid(width, depth, area.cell, at.x - (width * area.cell) / 2, at.z - (depth * area.cell) / 2, at.y);
  const maxRise = sameTan(area.maxSlope) * area.cell;
  const p0 = new Vector3(), p1 = new Vector3();

  if (ctx.hasTerrain) {
    for (let i = 0; i < grid.size; i++) {
      const h = heightAt(world, grid.centerX(i), grid.centerZ(i));
      if (h !== undefined) grid.ground[i] = h;
      // Ground whose tile class blocks movement: deep water, rock (E12 design note 4).
      if (groundSolidAt(world, grid.centerX(i), grid.centerZ(i))) grid.cost[i] = 0;
    }
    for (let i = 0; i < grid.size; i++) {
      const cx = i % width, cz = (i - cx) / width;
      for (const [dx, dz] of [[1, 0], [0, 1]] as const) {
        if (cx + dx >= width || cz + dz >= depth) continue;
        const j = (cz + dz) * width + cx + dx;
        if (Math.abs(grid.ground[i]! - grid.ground[j]!) > maxRise) { grid.cost[i] = 0; grid.cost[j] = 0; }
      }
    }
  }

  const half = area.cell / 2;
  for (const s of list) {
    if (s.plane) continue;
    const cx0 = Math.max(0, Math.floor((s.min.x - area.radius - grid.x0) / area.cell - 0.5));
    const cx1 = Math.min(width - 1, Math.ceil((s.max.x + area.radius - grid.x0) / area.cell));
    const cz0 = Math.max(0, Math.floor((s.min.z - area.radius - grid.z0) / area.cell - 0.5));
    const cz1 = Math.min(depth - 1, Math.ceil((s.max.z + area.radius - grid.z0) / area.cell));
    for (let cz = cz0; cz <= cz1; cz++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        const i = cz * width + cx;
        if (grid.cost[i] === 0) continue;
        const x = grid.x0 + cx * area.cell + half, z = grid.z0 + cz * area.cell + half;
        const ground = grid.ground[i]!;
        p0.set(x, ground + area.climb, z);
        p1.set(x, ground + area.height, z);
        if (segmentHits(s, p0, p1, area.radius)) grid.cost[i] = 0;
      }
    }
  }
  return grid;
}

/** Triangles of the solids and terrain inside a box, for Recast: flat positions and indices. */
export function meshGeometry(world: World, ctx: BakeContext, list: readonly Solid[], min: Vector3, max: Vector3,
  terrainStep: number): { positions: number[]; indices: number[] } {
  const positions: number[] = [], indices: number[] = [];
  const p = new Vector3();
  // Faces of a box by corner bit (x 1, y 2, z 4), wound so their normals face out.
  const faces = [[2, 6, 7, 3], [0, 1, 5, 4], [0, 4, 6, 2], [1, 3, 7, 5], [0, 2, 3, 1], [4, 5, 7, 6]];
  for (const s of list) {
    if (s.max.x < min.x || s.min.x > max.x || s.max.y < min.y || s.min.y > max.y || s.max.z < min.z || s.min.z > max.z) {
      continue;
    }
    const base = positions.length / 3;
    for (let k = 0; k < 8; k++) {
      p.set(s.center.x + (k & 1 ? s.half.x : -s.half.x), s.center.y + (k & 2 ? s.half.y : -s.half.y),
        s.center.z + (k & 4 ? s.half.z : -s.half.z)).applyMatrix4(s.matrix);
      positions.push(p.x, p.y, p.z);
    }
    for (const [q0, q1, q2, q3] of faces) {
      indices.push(base + q0!, base + q1!, base + q2!, base + q0!, base + q2!, base + q3!);
    }
  }
  if (ctx.hasTerrain) {
    const nx = Math.max(1, Math.round((max.x - min.x) / terrainStep));
    const nz = Math.max(1, Math.round((max.z - min.z) / terrainStep));
    const index = new Int32Array((nx + 1) * (nz + 1)).fill(-1);
    for (let iz = 0; iz <= nz; iz++) {
      for (let ix = 0; ix <= nx; ix++) {
        const x = min.x + ((max.x - min.x) * ix) / nx, z = min.z + ((max.z - min.z) * iz) / nz;
        const h = heightAt(world, x, z);
        if (h === undefined) continue;
        index[iz * (nx + 1) + ix] = positions.length / 3;
        positions.push(x, h, z);
      }
    }
    for (let iz = 0; iz < nz; iz++) {
      for (let ix = 0; ix < nx; ix++) {
        const i00 = index[iz * (nx + 1) + ix]!, i10 = index[iz * (nx + 1) + ix + 1]!;
        const i01 = index[(iz + 1) * (nx + 1) + ix]!, i11 = index[(iz + 1) * (nx + 1) + ix + 1]!;
        if (i00 < 0 || i10 < 0 || i01 < 0 || i11 < 0) continue;
        indices.push(i00, i01, i11, i00, i11, i10);
      }
    }
  }
  return { positions, indices };
}
