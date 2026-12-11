// Drawing dungeons built from kits (docs/design/E12-levels-from-maps.md section 3.4): one `InstancedMesh` per piece
// mesh, from the kit model's root node of that piece's name, or greybox boxes of the piece's size until the model
// arrives or when the kit has none. `kit-piece` draws one piece at an entity, a door for one.

import {
  Box3, BoxGeometry, InstancedMesh, Matrix4, Mesh, MeshDistanceMaterial, MeshLambertMaterial, Object3D, Quaternion, Vector3, type BufferGeometry,
  type Material,
} from 'three';
import { type Entity } from '../core/index.ts';
import { type Content } from '../content/index.ts';
import { ModelKind } from '../scene/index.ts';
import { type AssetStore, type Handle } from '../assets/index.ts';
import { type ViewContext, type View } from '../render/index.ts';
import { generatedModelKey } from '../artgen/generated.ts';
import { type LoadedModel } from '../artgen/loaders.ts';
import { greyboxOf, KitKind, pieceKind, type KitData } from './gen/kit.ts';
import { type PlacedPiece } from './gen/plan.ts';

/** The asset a kit draws from: its model's file, or the model generated from its recipe at load. */
export function kitModelKey(kit: KitData, content: Content): string | undefined {
  if (kit.model === '') return undefined;
  const record = content.has(ModelKind, kit.model) ? content.get(ModelKind, kit.model) : undefined;
  if (record !== undefined && record.file !== '') return `model:${kit.model}`;
  return generatedModelKey({ model: kit.model, variant: 0, params: {} });
}

/** A piece's meshes, each with its transform about the piece's origin. */
interface PieceMesh { geometry: BufferGeometry; material: Material; matrix: Matrix4 }

/** The meshes under the model's root node of each piece name, levels of detail past the first left out. */
export function piecesFromModel(scene: Object3D): Map<string, PieceMesh[]> {
  const out = new Map<string, PieceMesh[]>();
  scene.updateMatrixWorld(true);
  for (const root of scene.children) {
    const inverse = root.matrixWorld.clone().invert();
    const list: PieceMesh[] = [];
    root.traverse((o) => {
      const mesh = o as Mesh;
      if (!mesh.isMesh || /_LOD[1-9]\d*$/.test(o.name)) return;
      list.push({ geometry: mesh.geometry, material: mesh.material as Material, matrix: inverse.clone().multiply(mesh.matrixWorld) });
    });
    out.set(root.name, list);
  }
  return out;
}

/** Greybox materials and box geometries for a kit, shared by every piece. */
class Greybox {
  readonly box = new BoxGeometry(1, 1, 1);
  readonly floor: MeshLambertMaterial;
  readonly wall: MeshLambertMaterial;
  readonly door: MeshLambertMaterial;
  constructor(kit: KitData) {
    this.floor = new MeshLambertMaterial({ color: kit.colors.floor });
    this.wall = new MeshLambertMaterial({ color: kit.colors.wall });
    this.door = new MeshLambertMaterial({ color: kit.colors.door });
  }
  meshesOf(kit: KitData, name: string): PieceMesh[] {
    const kind = pieceKind(name);
    const material = kind === 'floor' || kind === 'ceiling' || kind.startsWith('stairs') ? this.floor
      : kind.startsWith('door') && !kind.startsWith('doorway') ? this.door : this.wall;
    return greyboxOf(kit, name).map((b) => ({
      geometry: this.box, material,
      matrix: new Matrix4().makeScale(b.hx * 2, b.hy * 2, b.hz * 2).setPosition(b.cx, b.cy, b.cz),
    }));
  }
  dispose(): void {
    this.box.dispose();
    this.floor.dispose();
    this.wall.dispose();
    this.door.dispose();
  }
}

const UP = new Vector3(0, 1, 0);

/**
 * How pieces are scaled where they meet (E12 design note 3.4, the kit review). Generated kit floors and walls are a
 * hair short of one cell (1.99988 m of 2), which leaves a dotted crack between neighbours. Floors, ceilings and walls
 * are therefore stretched to exactly one cell along the ground, plus `SEAM` so rounding never opens a pixel. The
 * overlap that leaves is a fifth of a millimetre: two neighbours' faces share that strip at the same depth, and a strip
 * that thin never covers a whole pixel, so it cannot flicker. (A 0.2% growth, 4 mm, flickered in strips.)
 *
 * Posts stand where walls meet, and a kit's post has faces in the very plane of the walls beside it, so the two
 * fought for the same pixels in strips 3 m tall. Posts are drawn `POST` wider so they stand a few millimetres proud.
 */
const SEAM = 1.0001;
const POST = 1.02;
const STRETCH: Record<string, 'xz' | 'x'> = { floor: 'xz', ceiling: 'xz', wall: 'x' };

/** The scale for every instance of one piece, from its meshes' extent about the piece's origin. */
function pieceScale(kit: KitData, name: string, meshes: readonly PieceMesh[]): Vector3 {
  const kind = pieceKind(name);
  if (kind === 'post') return new Vector3(POST, 1, POST);
  const axes = STRETCH[kind];
  if (axes === undefined || meshes.length === 0) return new Vector3(1, 1, 1);
  const box = new Box3(), part = new Box3();
  for (const m of meshes) {
    m.geometry.computeBoundingBox();
    box.union(part.copy(m.geometry.boundingBox!).applyMatrix4(m.matrix));
  }
  // Only a piece that is meant to fill a cell is stretched to one: within 2% of the cell, so a deliberately narrow
  // piece keeps its size.
  const fit = (size: number): number => (size > 0 && Math.abs(size - kit.cell) <= kit.cell * 0.02 ? (kit.cell / size) * SEAM : 1);
  const sx = fit(box.max.x - box.min.x);
  return new Vector3(sx, 1, axes === 'xz' ? fit(box.max.z - box.min.z) : 1);
}

/** Draws a planned dungeon's pieces, swapping the greybox for the kit model once it loads. */
export class KitPieces implements View {
  readonly object = new Object3D();
  readonly #store: AssetStore;
  readonly #kit: KitData;
  readonly #pieces: readonly PlacedPiece[];
  readonly #handle: Handle<LoadedModel> | undefined;
  readonly #greybox: Greybox;
  #meshes: InstancedMesh[] = [];
  #fromModel = false;

  constructor(ctx: ViewContext, kitId: string, pieces: readonly PlacedPiece[]) {
    this.#store = ctx.assets;
    this.#kit = ctx.content.get(KitKind, kitId);
    this.#pieces = pieces;
    this.#greybox = new Greybox(this.#kit);
    this.object.name = `kit ${kitId}`;
    const key = kitModelKey(this.#kit, ctx.content);
    this.#handle = key === undefined ? undefined : ctx.assets.acquire<LoadedModel>(key);
    this.#build((name) => this.#greybox.meshesOf(this.#kit, name));
  }

  /** True once the pieces are drawn from the kit's model. */
  get fromModel(): boolean { return this.#fromModel; }
  /** How many instanced meshes draw the pieces: one per piece mesh in use. */
  get batches(): number { return this.#meshes.length; }

  update(): void {
    const loaded = this.#handle?.value;
    if (loaded === undefined || this.#fromModel) return;
    const byName = piecesFromModel(loaded.scene);
    this.#clear();
    this.#build((name) => byName.get(name) ?? this.#greybox.meshesOf(this.#kit, name));
    this.#fromModel = true;
  }

  #build(meshesOf: (name: string) => PieceMesh[]): void {
    const byName = new Map<string, PlacedPiece[]>();
    for (const p of this.#pieces) {
      let list = byName.get(p.name);
      if (list === undefined) byName.set(p.name, (list = []));
      list.push(p);
    }
    const place = new Matrix4(), q = new Quaternion(), at = new Vector3(), m = new Matrix4();
    for (const name of [...byName.keys()].sort()) {
      const list = byName.get(name)!;
      const parts = meshesOf(name);
      const scale = pieceScale(this.#kit, name, parts);
      for (const part of parts) {
        const mesh = new InstancedMesh(part.geometry, part.material, list.length);
        list.forEach((p, i) => {
          place.compose(at.set(p.x, 0, p.z), q.setFromAxisAngle(UP, p.yaw), scale);
          mesh.setMatrixAt(i, m.multiplyMatrices(place, part.matrix));
        });
        mesh.instanceMatrix.needsUpdate = true;
        mesh.computeBoundingSphere();
        mesh.name = name;
        // Floors and ceilings cast no shadow: in a one-storey dungeon they hide nothing from a lamp between them, and
        // each lamp shadow draws every caster six times.
        const flat = pieceKind(name) === 'floor' || pieceKind(name) === 'ceiling';
        mesh.castShadow = !flat;
        mesh.receiveShadow = true;
        this.#meshes.push(mesh);
        this.object.add(mesh);
      }
    }
  }

  #clear(): void {
    for (const m of this.#meshes) {
      this.object.remove(m);
      m.dispose();
    }
    this.#meshes = [];
  }

  dispose(): void {
    this.#clear();
    this.#greybox.dispose();
    if (this.#handle !== undefined) this.#store.release(this.#handle);
  }
}

/** The material a door's lamp shadow is drawn with: depth only, no texture. Shared and never disposed. */
const DOOR_DISTANCE = new MeshDistanceMaterial();

/** One piece drawn at an entity (`kit-piece`), greybox until the kit's model loads. */
export class KitPieceView implements View {
  readonly object = new Object3D();
  readonly #store: AssetStore;
  readonly #kit: KitData;
  readonly #piece: string;
  readonly #handle: Handle<LoadedModel> | undefined;
  readonly #greybox: Greybox;
  #fromModel = false;

  constructor(ctx: ViewContext, kitId: string, piece: string) {
    this.#store = ctx.assets;
    this.#kit = ctx.content.get(KitKind, kitId);
    this.#piece = piece;
    this.#greybox = new Greybox(this.#kit);
    const key = kitModelKey(this.#kit, ctx.content);
    this.#handle = key === undefined ? undefined : ctx.assets.acquire<LoadedModel>(key);
    this.#add(this.#greybox.meshesOf(this.#kit, piece));
  }

  update(): void {
    const loaded = this.#handle?.value;
    if (loaded === undefined || this.#fromModel) return;
    const meshes = piecesFromModel(loaded.scene).get(this.#piece);
    if (meshes === undefined) return;
    this.object.clear();
    this.#add(meshes);
    this.#fromModel = true;
  }

  #add(meshes: PieceMesh[]): void {
    for (const part of meshes) {
      const mesh = new Mesh(part.geometry, part.material);
      part.matrix.decompose(mesh.position, mesh.quaternion, mesh.scale);
      // A door's lamp shadow is drawn with a plain distance material. With the shared one, three.js's shadow pass
      // also drew the door's kit texture, and each level that went left one copy of it on the GPU (the leak check found
      // it). Doors are opaque, so the texture adds nothing to the shadow.
      mesh.castShadow = true;
      mesh.customDistanceMaterial = DOOR_DISTANCE;
      mesh.receiveShadow = true;
      this.object.add(mesh);
    }
  }

  dispose(): void {
    this.object.clear();
    this.#greybox.dispose();
    if (this.#handle !== undefined) this.#store.release(this.#handle);
  }
}

