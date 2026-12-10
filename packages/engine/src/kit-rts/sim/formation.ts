// Formation slots (docs/design/E14-strategy-kit.md section 2.6): a box of slots at the goal, facing the way the group
// travels, and each unit given the slot that keeps its place in the group, so nobody crosses it.

export interface FormationUnit {
  x: number;
  z: number;
  radius: number;
}

export interface Slot {
  x: number;
  z: number;
}

/**
 * The slot for each unit, in the order given. The forward axis runs from the group's centre to the goal; with the
 * group already there, `fallback` (a unit vector) is used. Rows of `ceil(√n × 1.5)` columns stand `2 × largest radius +
 * spacing` apart.
 */
export function formationSlots(units: readonly FormationUnit[], goal: Slot, spacing: number,
  fallback: Slot = { x: 0, z: 1 }): Slot[] {
  const n = units.length;
  if (n === 0) return [];
  if (n === 1) return [{ x: goal.x, z: goal.z }];
  let cx = 0, cz = 0, r = 0;
  for (const u of units) { cx += u.x; cz += u.z; r = Math.max(r, u.radius); }
  cx /= n; cz /= n;
  let fx = goal.x - cx, fz = goal.z - cz;
  const len = Math.sqrt(fx * fx + fz * fz);
  if (len < 1e-3) { fx = fallback.x; fz = fallback.z; } else { fx /= len; fz /= len; }
  // Right of forward, looking down from above with z toward the viewer: (fz, -fx) keeps a right-handed turn.
  const rx = -fz, rz = fx;
  const step = 2 * r + spacing;
  const columns = Math.min(n, Math.ceil(Math.sqrt(n) * 1.5));
  const rows = Math.ceil(n / columns);
  // Units in order of how far forward they stand (front first), then by side within each row.
  const order = units.map((u, i) => ({ i, f: (u.x - cx) * fx + (u.z - cz) * fz, s: (u.x - cx) * rx + (u.z - cz) * rz }));
  order.sort((a, b) => b.f - a.f || a.i - b.i);
  const slots: Slot[] = new Array<Slot>(n);
  for (let row = 0; row < rows; row++) {
    const members = order.slice(row * columns, (row + 1) * columns);
    members.sort((a, b) => a.s - b.s || a.i - b.i);
    const width = members.length;
    members.forEach((m, k) => {
      const side = (k - (width - 1) / 2) * step;
      const back = (row - (rows - 1) / 2) * step;
      // Row 0 is the front: it stands ahead of the goal by half the depth.
      slots[m.i] = { x: goal.x + rx * side - fx * back, z: goal.z + rz * side - fz * back };
    });
  }
  return slots;
}
