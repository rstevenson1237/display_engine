// Fog of war (docs/design/E14-strategy-kit.md section 2.9): each side's visible and explored cells over the `rts-map`,
// made a few times a second from the sight circles of its units and buildings and saved with the game as bit lists.
// Only the view and `visibleTo` read it; the sim's own rules do not.

import { defineSystem, Transform, type World } from '../../core/index.ts';
import { LevelLoaded } from '../../content/index.ts';
import { alive } from '../../kit-common/sim/index.ts';
import { RtsBuilding, RtsFog, RtsSide, RtsUnit } from './components.ts';
import { mapOf, rtsSettings, sideOf } from './common.ts';

const BITS = 30;

/** True when bit `i` of a packed list is set. */
export function bitAt(list: readonly number[], i: number): boolean {
  const word = list[Math.floor(i / BITS)] ?? 0;
  return ((word >> (i % BITS)) & 1) === 1;
}

/** Packs one byte a cell into ints of 30 bits. */
function pack(cells: Uint8Array): number[] {
  const out = new Array<number>(Math.ceil(cells.length / BITS)).fill(0);
  for (let i = 0; i < cells.length; i++) if (cells[i] !== 0) out[Math.floor(i / BITS)]! |= 1 << (i % BITS);
  return out;
}

/** Unpacks into one byte a cell. */
export function unpack(list: readonly number[], n: number, out = new Uint8Array(n)): Uint8Array {
  for (let i = 0; i < n; i++) out[i] = bitAt(list, i) ? 1 : 0;
  return out;
}

/** Sets the fog's grid from the map and forgets every side's fog. */
export function resetFog(world: World): void {
  const fog = world.resource(RtsFog);
  const map = mapOf(world);
  fog.sides = [];
  fog.wait = 0;
  if (map === undefined) { fog.cols = 0; fog.rows = 0; return; }
  fog.cell = map.cell > 0 ? map.cell : 2;
  fog.cols = Math.max(1, Math.ceil((map.x1 - map.x0) / fog.cell));
  fog.rows = Math.max(1, Math.ceil((map.z1 - map.z0) / fog.cell));
  fog.x0 = map.x0;
  fog.z0 = map.z0;
}

/** The cell of a point, or -1 outside the map. */
export function fogCell(world: World, x: number, z: number): number {
  const fog = world.resource(RtsFog);
  const cx = Math.floor((x - fog.x0) / fog.cell), cz = Math.floor((z - fog.z0) / fog.cell);
  if (cx < 0 || cz < 0 || cx >= fog.cols || cz >= fog.rows) return -1;
  return cz * fog.cols + cx;
}

function sideFog(world: World, team: string) {
  return world.resource(RtsFog).sides.find((s) => s.team === team);
}

/** True when a side sees the point now. Outside the map, or with no fog, everything is visible. */
export function visibleTo(world: World, team: string, x: number, z: number): boolean {
  const i = fogCell(world, x, z);
  const s = sideFog(world, team);
  return i < 0 || s === undefined || bitAt(s.visible, i);
}

/** True when a side has ever seen the point. */
export function exploredBy(world: World, team: string, x: number, z: number): boolean {
  const i = fogCell(world, x, z);
  const s = sideFog(world, team);
  return i < 0 || s === undefined || bitAt(s.explored, i);
}

/** Recomputes every side's visible cells and adds them to its explored cells. */
export function updateFog(world: World): void {
  const fog = world.resource(RtsFog);
  if (fog.cols === 0) return;
  const n = fog.cols * fog.rows;
  const seen = new Map<string, Uint8Array>();
  for (const e of world.query(RtsSide)) seen.set(world.get(e, RtsSide)!.team, new Uint8Array(n));
  const stamp = (team: string, x: number, z: number, r: number): void => {
    const cells = seen.get(team);
    if (cells === undefined || r <= 0) return;
    const c = fog.cell;
    const cx0 = Math.max(0, Math.floor((x - r - fog.x0) / c)), cx1 = Math.min(fog.cols - 1, Math.floor((x + r - fog.x0) / c));
    const cz0 = Math.max(0, Math.floor((z - r - fog.z0) / c)), cz1 = Math.min(fog.rows - 1, Math.floor((z + r - fog.z0) / c));
    const r2 = r * r;
    for (let cz = cz0; cz <= cz1; cz++) {
      const dz = fog.z0 + (cz + 0.5) * c - z;
      for (let cx = cx0; cx <= cx1; cx++) {
        const dx = fog.x0 + (cx + 0.5) * c - x;
        if (dx * dx + dz * dz <= r2) cells[cz * fog.cols + cx] = 1;
      }
    }
  };
  for (const e of world.query(RtsUnit, Transform)) {
    if (!alive(world, e)) continue;
    const p = world.get(e, Transform)!.position;
    stamp(sideOf(world, e), p.x, p.z, world.get(e, RtsUnit)!.sight);
  }
  for (const e of world.query(RtsBuilding, Transform)) {
    if (!alive(world, e)) continue;
    const p = world.get(e, Transform)!.position;
    stamp(sideOf(world, e), p.x, p.z, world.get(e, RtsBuilding)!.sight);
  }
  for (const [team, cells] of seen) {
    let s = fog.sides.find((f) => f.team === team);
    if (s === undefined) { s = { team, visible: [], explored: [] }; fog.sides.push(s); }
    const visible = pack(cells);
    const explored = s.explored.length === visible.length ? s.explored : new Array<number>(visible.length).fill(0);
    for (let k = 0; k < visible.length; k++) explored[k] = explored[k]! | visible[k]!;
    s.visible = visible;
    s.explored = explored;
  }
}

/** Every `fog-every` seconds, the fog of every side. A newly loaded level starts its fog afresh. */
export const rtsFogSystem = defineSystem({
  name: 'rts-fog',
  stage: 'after',
  run(world, dt) {
    const fog = world.resource(RtsFog);
    if (world.events(LevelLoaded).length > 0 || (fog.cols === 0 && mapOf(world) !== undefined)) resetFog(world);
    fog.wait -= dt;
    if (fog.wait > 1e-9) return;
    fog.wait += rtsSettings(world).fogEvery;
    if (fog.wait < 0) fog.wait = 0;
    updateFog(world);
  },
});
