// Batches (docs/design/E16-effects-and-performance.md section 3): repeated meshes drawn in one call each. A view that
// batches keeps an anchor object under its entity's root, so placing, hiding and scaling the root work as for any
// view; each frame the batch copies the anchor's world matrix into an `InstancedMesh`.

import {
  BufferGeometry, DynamicDrawUsage, InstancedBufferAttribute, InstancedMesh, type Material, type Object3D, type Scene,
} from 'three';

/** One drawable in a batch. */
export interface BatchSlot {
  /** The object whose world matrix and visibility the instance follows. */
  readonly anchor: Object3D;
  /** The palette row this instance draws with (E16 design note 1.2); -1 draws the key colours. */
  row: number;
  release(): void;
}

interface Slot extends BatchSlot {
  batch: Batch;
  live: boolean;
}

interface Batch {
  readonly key: string;
  readonly source: BufferGeometry;
  readonly material: Material;
  readonly castShadow: boolean;
  readonly receiveShadow: boolean;
  readonly slots: Slot[];
  mesh: InstancedMesh | undefined;
  geometry: BufferGeometry | undefined;
  rows: InstancedBufferAttribute | undefined;
  capacity: number;
}

export interface BatchOptions {
  castShadow?: boolean;
  receiveShadow?: boolean;
}

/** Whether an object and every parent up to the scene are visible. */
function shown(o: Object3D): boolean {
  let at: Object3D | null = o;
  let top: Object3D = o;
  while (at !== null) {
    if (!at.visible) return false;
    top = at;
    at = at.parent;
  }
  return (top as Scene).isScene === true;
}

/** The host's batches: one `InstancedMesh` per geometry, material and shadow setting. */
export class Batches {
  readonly #scene: Scene;
  readonly #batches = new Map<string, Batch>();
  #instances = 0;

  constructor(scene: Scene) {
    this.#scene = scene;
  }

  /**
   * A place in the batch of this geometry and material. The instance follows `anchor` until released. The batch shares
   * the geometry's buffers and never frees the geometry or the material: their owner does.
   */
  slot(anchor: Object3D, geometry: BufferGeometry, material: Material, options: BatchOptions = {}): BatchSlot {
    const castShadow = options.castShadow ?? true, receiveShadow = options.receiveShadow ?? true;
    const key = `${geometry.uuid}|${material.uuid}|${castShadow}|${receiveShadow}`;
    let batch = this.#batches.get(key);
    if (batch === undefined) {
      batch = {
        key, source: geometry, material, castShadow, receiveShadow, slots: [], mesh: undefined, geometry: undefined,
        rows: undefined, capacity: 0,
      };
      this.#batches.set(key, batch);
    }
    const slot: Slot = {
      anchor, row: -1, batch, live: true,
      release: () => {
        if (!slot.live) return;
        slot.live = false;
        const list = slot.batch.slots;
        const i = list.indexOf(slot);
        if (i >= 0) list.splice(i, 1);
        if (list.length === 0) this.#drop(slot.batch);
      },
    };
    batch.slots.push(slot);
    return slot;
  }

  /** Writes every visible instance's matrix and row. Call once the scene's world matrices are up to date. */
  flush(): void {
    let total = 0;
    for (const batch of this.#batches.values()) {
      if (batch.capacity < batch.slots.length) this.#grow(batch, batch.slots.length);
      const mesh = batch.mesh!;
      const rows = batch.rows!;
      let n = 0;
      for (const slot of batch.slots) {
        if (!shown(slot.anchor)) continue;
        mesh.setMatrixAt(n, slot.anchor.matrixWorld);
        rows.setX(n, slot.row);
        n += 1;
      }
      mesh.count = n;
      mesh.instanceMatrix.clearUpdateRanges();
      mesh.instanceMatrix.addUpdateRange(0, n * 16);
      mesh.instanceMatrix.needsUpdate = true;
      rows.clearUpdateRanges();
      rows.addUpdateRange(0, n);
      rows.needsUpdate = true;
      mesh.visible = n > 0;
      total += n;
    }
    this.#instances = total;
  }

  /** Batches alive and instances drawn in the last flush. */
  stats(): { batches: number; instances: number } {
    return { batches: this.#batches.size, instances: this.#instances };
  }

  dispose(): void {
    for (const batch of [...this.#batches.values()]) this.#drop(batch);
  }

  #grow(batch: Batch, need: number): void {
    const capacity = Math.max(16, batch.capacity * 2, need);
    this.#free(batch);
    // A geometry of its own that shares the source's buffers, so the per-instance row can be added to it.
    const g = new BufferGeometry();
    for (const [name, attr] of Object.entries(batch.source.attributes)) g.setAttribute(name, attr);
    g.setIndex(batch.source.index);
    for (const group of batch.source.groups) g.addGroup(group.start, group.count, group.materialIndex);
    g.boundingSphere = batch.source.boundingSphere;
    const rows = new InstancedBufferAttribute(new Float32Array(capacity), 1);
    rows.setUsage(DynamicDrawUsage);
    g.setAttribute('paletteRow', rows);
    const mesh = new InstancedMesh(g, batch.material, capacity);
    mesh.name = 'batch';
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.castShadow = batch.castShadow;
    mesh.receiveShadow = batch.receiveShadow;
    mesh.count = 0;
    this.#scene.add(mesh);
    batch.mesh = mesh;
    batch.geometry = g;
    batch.rows = rows;
    batch.capacity = capacity;
  }

  #free(batch: Batch): void {
    if (batch.mesh === undefined) return;
    batch.mesh.removeFromParent();
    batch.mesh.dispose();
    // Only the instance attributes are this batch's own; the shared buffers stay with the source geometry.
    for (const name of Object.keys(batch.geometry!.attributes)) {
      if (name !== 'paletteRow') batch.geometry!.deleteAttribute(name);
    }
    batch.geometry!.setIndex(null);
    batch.geometry!.dispose();
    batch.mesh = undefined;
    batch.geometry = undefined;
    batch.rows = undefined;
    batch.capacity = 0;
  }

  #drop(batch: Batch): void {
    this.#free(batch);
    this.#batches.delete(batch.key);
  }
}
