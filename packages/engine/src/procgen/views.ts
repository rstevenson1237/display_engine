// Drawing generated worlds (E7 design note 3.5): a mesh for each terrain and instanced blocks for each dungeon, built
// from the results store when the view is made and freed with it.

import {
  BoxGeometry, BufferAttribute, BufferGeometry, Color, InstancedMesh, Matrix4, Mesh, MeshLambertMaterial, Object3D,
} from 'three';
import { Generated } from '../content/index.ts';
import { type ViewType } from '../render/index.ts';
import { DungeonMap, type DungeonResult } from './gen/dungeon.ts';
import { Terrain, type TerrainResult } from './gen/terrain.ts';

/** A terrain's mesh: the heightfield's grid, split as Rapier splits it, coloured from low to high. */
export function terrainGeometry(r: TerrainResult, low: number, high: number): BufferGeometry {
  const n = r.cells + 1;
  const step = r.size / r.cells;
  const positions = new Float32Array(n * n * 3);
  const colors = new Float32Array(n * n * 3);
  let top = 0;
  for (const h of r.heights) top = Math.max(top, h);
  const a = new Color(low), b = new Color(high), c = new Color();
  for (let z = 0; z < n; z++) {
    for (let x = 0; x < n; x++) {
      const i = z * n + x;
      const h = r.heights[i]!;
      positions.set([x * step - r.size / 2, h, z * step - r.size / 2], i * 3);
      c.copy(a).lerp(b, top > 0 ? h / top : 0);
      colors.set([c.r, c.g, c.b], i * 3);
    }
  }
  const index = new Uint32Array(r.cells * r.cells * 6);
  let k = 0;
  for (let z = 0; z < r.cells; z++) {
    for (let x = 0; x < r.cells; x++) {
      const p00 = z * n + x, p10 = p00 + 1, p01 = p00 + n, p11 = p01 + 1;
      index.set([p00, p01, p10, p10, p01, p11], k);
      k += 6;
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(positions, 3));
  g.setAttribute('color', new BufferAttribute(colors, 3));
  g.setIndex(new BufferAttribute(index, 1));
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

export const terrainView: ViewType = {
  name: 'terrain',
  needs: [Terrain],
  create(ctx, e) {
    const data = ctx.world.get(e, Terrain)!;
    const result = ctx.world.resource(Generated).get(data.key) as TerrainResult | undefined;
    const object = new Object3D();
    object.name = 'terrain';
    if (result === undefined) {
      ctx.warn(`terrain:${data.key}`, `terrain ${data.key} has no heights in the results store, so it is not drawn`);
      return { object, dispose() {} };
    }
    const geometry = terrainGeometry(result, data.low, data.high);
    const material = new MeshLambertMaterial({ vertexColors: true });
    const mesh = new Mesh(geometry, material);
    mesh.receiveShadow = true;
    object.add(mesh);
    return {
      object,
      dispose() {
        geometry.dispose();
        material.dispose();
      },
    };
  },
};

/** Floor tiles and wall blocks for a dungeon: a wall on every rock cell that touches floor, corners included. */
export function dungeonBlocks(r: Pick<DungeonResult, 'cols' | 'rows' | 'cells'>): { floors: number[]; walls: number[] } {
  const floors: number[] = [], walls: number[] = [];
  const floorAt = (x: number, y: number): boolean =>
    x >= 0 && y >= 0 && x < r.cols && y < r.rows && r.cells[y * r.cols + x]! >= 0;
  for (let y = 0; y < r.rows; y++) {
    for (let x = 0; x < r.cols; x++) {
      if (floorAt(x, y)) { floors.push(y * r.cols + x); continue; }
      let near = false;
      for (let dy = -1; dy <= 1 && !near; dy++) for (let dx = -1; dx <= 1; dx++) if (floorAt(x + dx, y + dy)) { near = true; break; }
      if (near) walls.push(y * r.cols + x);
    }
  }
  return { floors, walls };
}

const FLOOR_THICKNESS = 0.1;

export const dungeonView: ViewType = {
  name: 'dungeon',
  needs: [DungeonMap],
  create(ctx, e) {
    const data = ctx.world.get(e, DungeonMap)!;
    const result = ctx.world.resource(Generated).get(data.key) as DungeonResult | undefined;
    const object = new Object3D();
    object.name = 'dungeon';
    if (result === undefined) {
      ctx.warn(`dungeon:${data.key}`, `dungeon ${data.key} has no cells in the results store, so it is not drawn`);
      return { object, dispose() {} };
    }
    const { floors, walls } = dungeonBlocks(result);
    const box = new BoxGeometry(1, 1, 1);
    const floorMaterial = new MeshLambertMaterial({ color: data.floor });
    const wallMaterial = new MeshLambertMaterial({ color: data.wall });
    const m = new Matrix4();
    const place = (mesh: InstancedMesh, cells: number[], height: number, y: number): void => {
      cells.forEach((c, i) => {
        const x = c % result.cols, z = Math.floor(c / result.cols);
        m.makeScale(data.cell, height, data.cell)
          .setPosition((x + 0.5 - result.cols / 2) * data.cell, y, (z + 0.5 - result.rows / 2) * data.cell);
        mesh.setMatrixAt(i, m);
      });
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
    };
    const floorMesh = new InstancedMesh(box, floorMaterial, Math.max(1, floors.length));
    floorMesh.count = floors.length;
    place(floorMesh, floors, FLOOR_THICKNESS, -FLOOR_THICKNESS / 2);
    floorMesh.receiveShadow = true;
    const wallMesh = new InstancedMesh(box, wallMaterial, Math.max(1, walls.length));
    wallMesh.count = walls.length;
    place(wallMesh, walls, data.wallHeight, data.wallHeight / 2);
    wallMesh.castShadow = wallMesh.receiveShadow = true;
    object.add(floorMesh, wallMesh);
    return {
      object,
      dispose() {
        floorMesh.dispose();
        wallMesh.dispose();
        box.dispose();
        floorMaterial.dispose();
        wallMaterial.dispose();
      },
    };
  },
};
