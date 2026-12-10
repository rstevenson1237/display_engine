// Navigation meshes through Recast (docs/design/E10-navigation-and-ai.md section 2.5). The compat build embeds its
// WebAssembly, so the same import works in Node and in Vite. Only this file names Recast.

import { Vector3 } from 'three';
import { getNavMeshPositionsAndIndices, init, NavMeshQuery, type NavMesh } from '@recast-navigation/core';
import { generateSoloNavMesh } from '@recast-navigation/generators';
import { sameHypot, type DataOf } from '../core/index.ts';
import { type NavMeshArea } from './components.ts';

/** Loads Recast's WebAssembly. Safe to call more than once. */
export async function loadRecast(): Promise<void> {
  await init();
}

export interface MeshPath {
  points: Vector3[];
  /** False when the path ends short of the goal. */
  complete: boolean;
}

/** A baked mesh and its query object. `dispose` frees Recast's memory. */
export class MeshNav {
  readonly #mesh: NavMesh;
  readonly #query: NavMeshQuery;
  /** Polygon edges as pairs of points, for the debug drawing. */
  readonly edges: Float32Array;
  /** The box the mesh was baked in. */
  readonly min: Vector3;
  readonly max: Vector3;

  private constructor(mesh: NavMesh, min: Vector3, max: Vector3) {
    this.#mesh = mesh;
    this.#query = new NavMeshQuery(mesh);
    this.min = min;
    this.max = max;
    const [pos, idx] = getNavMeshPositionsAndIndices(mesh);
    const edges: number[] = [];
    for (let k = 0; k < idx.length; k += 3) {
      for (let e = 0; e < 3; e++) {
        const i = idx[k + e]!, j = idx[k + ((e + 1) % 3)]!;
        edges.push(pos[i * 3]!, pos[i * 3 + 1]!, pos[i * 3 + 2]!, pos[j * 3]!, pos[j * 3 + 1]!, pos[j * 3 + 2]!);
      }
    }
    this.edges = new Float32Array(edges);
  }

  /** Builds a mesh from triangles, or returns the error Recast gave. */
  static build(positions: readonly number[], indices: readonly number[], area: DataOf<(typeof NavMeshArea)['schema']>,
    min: Vector3, max: Vector3): MeshNav | string {
    if (indices.length === 0) return 'no solid colliders inside the area';
    const result = generateSoloNavMesh(positions, indices, {
      cs: area.cell,
      ch: area.cellHeight,
      walkableRadius: Math.ceil(area.radius / area.cell),
      walkableHeight: Math.ceil(area.height / area.cellHeight),
      walkableClimb: Math.floor(area.climb / area.cellHeight),
      walkableSlopeAngle: (area.maxSlope * 180) / Math.PI,
      bounds: [[min.x, min.y, min.z], [max.x, max.y, max.z]],
    });
    if (!result.success) return result.error;
    return new MeshNav(result.navMesh, min, max);
  }

  /** A straight path from `from` to `to`, not including `from`. Null when neither end is near the mesh. */
  findPath(from: Vector3, to: Vector3, arrive: number): MeshPath | null {
    const result = this.#query.computePath(from, to);
    if (!result.success || result.path.length === 0) return null;
    const points = result.path.map((p) => new Vector3(p.x, p.y, p.z));
    const last = points[points.length - 1]!;
    const complete = sameHypot(last.x - to.x, last.z - to.z) <= arrive && Math.abs(last.y - to.y) <= 1;
    // Detour starts the path at the start point itself.
    if (points.length > 1 && points[0]!.distanceTo(from) < 1e-3) points.shift();
    return { points, complete };
  }

  /** The nearest point on the mesh, or null when none is near. */
  closest(p: Vector3): Vector3 | null {
    const r = this.#query.findClosestPoint(p);
    return r.success ? new Vector3(r.point.x, r.point.y, r.point.z) : null;
  }

  dispose(): void {
    this.#query.destroy();
    this.#mesh.destroy();
  }
}
