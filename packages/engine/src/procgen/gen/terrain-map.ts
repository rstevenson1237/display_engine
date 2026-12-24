// The terrain-map builder (docs/design/E12-levels-from-maps.md section 4): an artgen terrain map (`map.json`) run
// through artgen-mapgen into E7 terrain, so physics, `heightAt` and navigation treat it as any terrain, plus the map's
// tile grid, which the view draws as the ground's picture and navigation reads for ground that blocks (deep water,
// rock).

import { Vector3 } from 'three';
import { generateMap, parseMap, type MapField } from 'artgen-mapgen/map/index.js';
import { mapTiles } from 'artgen-mapgen/tilemap/index.js';
import { defineComponent, defineGenerator, Origin, t, Transform, type World } from '../../core/index.ts';
import { Generated, LevelAnchors } from '../../content/index.ts';
import { Grounds, sampleTerrain, Terrain, type TerrainResult } from './terrain.ts';
import { MAPGEN_VERSION } from './dungeon.ts';

/** A terrain map's result: E7 terrain on a square of the map's longer side, and its tile grid on the same square. */
export interface TerrainMapResult extends TerrainResult {
  tiles: {
    /** Cells per side of the square; one per map unit. */
    side: number;
    /** `side²` cells, row by row: a class index + 1, or 0 off the map. */
    cells: Uint8Array;
    classes: { id: string; color: string; solid: boolean }[];
  };
  /** The map's labels and symbols, in metres from the centre. */
  marks: { kind: 'label' | 'symbol'; text: string; x: number; z: number }[];
}

/** Ground drawn from a tile grid: the result's key, and the picture of each class. */
export const Ground = defineComponent('Ground', {
  key: t.str(),
  /** Per tile class: a tile sprite drawn in each cell, or a flat colour. */
  tiles: t.list(t.struct({ class: t.str(), sprite: t.str(), color: t.maybe(t.color()) }, { args: ['class'] }), { each: 'tile' }),
  /** Colour of the square outside the map. */
  outside: t.color('#3a5e7a'),
});

/**
 * Terrain from an artgen terrain map. The replay promise does not cover it yet: artgen-mapgen uses `Math` functions that
 * browsers may round differently, so another browser may give another map (docs/findings/artgen-upstream.md).
 */
export const TerrainMapGen = defineGenerator('terrain-map', {
  map: t.file(),
  cell: t.num(2),
  height: t.num(10),
  detail: t.int(1),
  at: t.vec3(),
  outside: t.color('#3a5e7a'),
  tiles: t.list(t.struct({ class: t.str(), sprite: t.str(), color: t.maybe(t.color()) }, { args: ['class'] }), { each: 'tile' }),
}, {
  version: 100000 + Number(MAPGEN_VERSION.split('.')[1]) * 100 + Number(MAPGEN_VERSION.split('.')[2]),
  generate(s): TerrainMapResult {
    if (s.map === null) throw new Error('terrain-map needs map="<file>"');
    const spec = parseMap(s.map.data);
    const field = generateMap(spec);
    const grid = mapTiles(spec, field, { cell: 1 });
    const side = Math.max(spec.cols, spec.rows);
    const detail = Math.max(1, Math.min(8, s.detail));
    const cells = side * detail;
    const n = cells + 1;
    const ox = (side - spec.cols) / 2, oy = (side - spec.rows) / 2;
    const heights = new Float32Array(n * n);
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        heights[j * n + i] = elevationAt(field, i / detail - ox, j / detail - oy) * s.height;
      }
    }
    const tileCells = new Uint8Array(side * side);
    for (let y = 0; y < grid.rows; y++) {
      for (let x = 0; x < grid.cols; x++) {
        const tx = x + Math.floor(ox), ty = y + Math.floor(oy);
        if (tx < side && ty < side) tileCells[ty * side + tx] = grid.cells[y * grid.cols + x]!;
      }
    }
    const marks: TerrainMapResult['marks'] = [];
    for (const l of spec.overlay.labels) marks.push({ kind: 'label', text: l.text, x: (l.x - spec.cols / 2) * s.cell, z: (l.y - spec.rows / 2) * s.cell });
    for (const m of spec.overlay.symbols) marks.push({ kind: 'symbol', text: m.kind, x: (m.x - spec.cols / 2) * s.cell, z: (m.y - spec.rows / 2) * s.cell });
    return {
      cells, size: side * s.cell, heights,
      tiles: { side, cells: tileCells, classes: grid.classes.map((c) => ({ id: c.id, color: c.color, solid: c.solid === true })) },
      marks,
    };
  },
  place(world, result, s, ctx) {
    world.spawn(
      Transform.with({ position: s.at.clone() }),
      Origin.with({ spawn: -1, seed: ctx.seed }),
      Terrain.with({ key: ctx.key, size: result.size, cells: result.cells }),
      Ground.with({ key: ctx.key, tiles: s.tiles.map((x) => ({ ...x })), outside: s.outside }),
    );
  },
  publish(world, result, s, ctx) {
    const grounds = world.resource(Grounds);
    const store = world.resource(Generated);
    for (const key of [...grounds.keys()]) if (!store.has(key)) grounds.delete(key);
    grounds.set(ctx.key, { at: s.at.clone(), result });
    const anchors = world.resource(LevelAnchors);
    const y = (x: number, z: number): number => s.at.y + (sampleTerrain(result, x, z) ?? 0);
    anchors.set('centre', new Vector3(s.at.x, y(0, 0), s.at.z));
    let labels = 0, symbols = 0;
    for (const m of result.marks) {
      const name = m.kind === 'label' ? `label-${++labels}` : `symbol-${++symbols}`;
      anchors.set(name, new Vector3(s.at.x + m.x, y(m.x, m.z), s.at.z + m.z));
    }
  },
});

/** The map's elevation (0 to 1) at a point in map units, bilinear between samples; 0 off the map. */
function elevationAt(f: MapField, u: number, v: number): number {
  if (u < 0 || v < 0 || u > f.w / f.res || v > f.h / f.res) return 0;
  const fx = Math.min(f.w - 1, Math.max(0, u * f.res - 0.5)), fy = Math.min(f.h - 1, Math.max(0, v * f.res - 0.5));
  const x0 = Math.floor(fx), y0 = Math.floor(fy);
  const x1 = Math.min(f.w - 1, x0 + 1), y1 = Math.min(f.h - 1, y0 + 1);
  const a = fx - x0, b = fy - y0;
  const e = f.elevation;
  const top = e[y0 * f.w + x0]! * (1 - a) + e[y0 * f.w + x1]! * a;
  const bottom = e[y1 * f.w + x0]! * (1 - a) + e[y1 * f.w + x1]! * a;
  return top * (1 - b) + bottom * b;
}

/** True where a terrain map's tile class blocks movement (deep water, rock), at a world point. */
export function groundSolidAt(world: World, x: number, z: number): boolean {
  const store = world.resource(Generated);
  for (const [key, g] of world.resource(Grounds)) {
    const r = g.result as Partial<TerrainMapResult>;
    if (r.tiles === undefined || !store.has(key)) continue;
    const half = g.result.size / 2;
    const unit = g.result.size / r.tiles.side;
    const cx = Math.floor((x - g.at.x + half) / unit), cz = Math.floor((z - g.at.z + half) / unit);
    if (cx < 0 || cz < 0 || cx >= r.tiles.side || cz >= r.tiles.side) continue;
    const c = r.tiles.cells[cz * r.tiles.side + cx]!;
    if (c > 0 && r.tiles.classes[c - 1]!.solid) return true;
  }
  return false;
}
