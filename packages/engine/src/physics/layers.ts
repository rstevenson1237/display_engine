// Collision layers as Rapier interaction groups (docs/design/E5-physics-and-character.md section 2.2). Bit 0 is the
// default layer, which collides with everything; named layers take bits 1 to 15 in id order.

export const MAX_LAYERS = 15;
const ALL = 0xffff;

export interface LayerTable {
  /** The interaction groups of a collider on `layer` ('' for the default layer). */
  groups(layer: string): number;
  /** The groups of a query that hits only `layers`, or everything when none are named. */
  queryGroups(layers?: readonly string[]): number;
  bit(layer: string): number;
}

/** Builds the table from layer records: id → the ids it ignores. Unknown ids throw. */
export function layerTable(records: ReadonlyMap<string, readonly string[]>): LayerTable {
  const ids = [...records.keys()].sort();
  if (ids.length > MAX_LAYERS) throw new Error(`at most ${MAX_LAYERS} physics layers, not ${ids.length}`);
  const bits = new Map<string, number>([['', 0]]);
  ids.forEach((id, i) => bits.set(id, i + 1));
  const bit = (layer: string): number => {
    const b = bits.get(layer);
    if (b === undefined) throw new Error(`no physics-layer "${layer}". Known: ${ids.join(', ') || '(none)'}`);
    return b;
  };
  const filters = new Map<string, number>();
  for (const id of ['', ...ids]) filters.set(id, ALL);
  for (const [id, ignores] of records) {
    for (const other of ignores) {
      // Symmetric: either side ignoring is enough.
      filters.set(id, filters.get(id)! & ~(1 << bit(other)));
      filters.set(other, filters.get(other)! & ~(1 << bit(id)));
    }
  }
  return {
    bit,
    groups(layer) {
      const b = bit(layer);
      return (((1 << b) << 16) | filters.get(layer)!) >>> 0;
    },
    queryGroups(layers) {
      if (layers === undefined || layers.length === 0) return ((ALL << 16) | ALL) >>> 0;
      let mask = 0;
      for (const l of layers) mask |= 1 << bit(l);
      return ((ALL << 16) | mask) >>> 0;
    },
  };
}
