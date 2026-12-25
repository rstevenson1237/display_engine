// The views for `ArtModel` and `ArtSprite` (docs/design/E3-render-and-art.md sections 6 and 8.1).

import {
  Euler, Matrix4, Object3D, Quaternion, Vector3, type AnimationMixer, type Camera, type Material, type Mesh, type Skeleton,
  type SkinnedMesh,
} from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { billboardAngle, riggedModel, type RiggedModel } from '../sprites/adapters/three.ts';
import { type ArtSprite as RuntimeSprite } from '../sprites/index.ts';
import { placeholderMesh, type AssetStore, type Handle } from '../assets/index.ts';
import { loadData, type Entity } from '../core/index.ts';
import { type Partial } from '../content/index.ts';
import { ArtModel, ArtSprite, ModelKind, PackKind, Recolor, SpriteKind } from '../scene/index.ts';
import {
  animationTime, ClipClock, INSTANCED, PaletteSwap, type BatchSlot, type FrameInfo, type StandIn, type View,
  type ViewContext, type ViewType,
} from '../render/index.ts';
import { type AnyPack, type LoadedModel } from './loaders.ts';
import { generatedModelKey, modelRequestOf, prefabModelRequest } from './generated.ts';

const euler = new Euler(0, 0, 0, 'YXZ');
const quat = new Quaternion();
const camAt = new Vector3();
const nodeAt = new Vector3();

/** The entity's yaw (radians about +y; 0 faces +z), from its root's world rotation. */
function yawOf(root: Object3D): number {
  root.getWorldQuaternion(quat);
  return euler.setFromQuaternion(quat, 'YXZ').y;
}

/** Each copy of a skinned model has its own skeletons, and each skeleton its own bone texture once drawn. */
function disposeSkeletons(root: Object3D): void {
  const skeletons = new Set<Skeleton>();
  root.traverse((o) => { if ((o as SkinnedMesh).isSkinnedMesh) skeletons.add((o as SkinnedMesh).skeleton); });
  for (const s of skeletons) s.dispose();
}

/** A mesh of a model whose material may be swapped for a palette copy: its own material, kept to put back. */
interface Swappable {
  mesh: Mesh;
  source: Material;
  swap: PaletteSwap;
}

/** Every single-material mesh under `root`, ready to recolour. */
function swappables(root: Object3D, ctx: ViewContext): Swappable[] {
  const out: Swappable[] = [];
  root.traverse((o) => {
    const mesh = o as Mesh;
    if (mesh.isMesh !== true || Array.isArray(mesh.material)) return;
    out.push({ mesh, source: mesh.material as Material, swap: new PaletteSwap(ctx.palettes) });
  });
  return out;
}

/** Whether an object is a mesh of a model's first level of detail (or the model has none). */
function firstLevel(o: Object3D, root: Object3D): boolean {
  for (let at: Object3D | null = o; at !== null && at !== root; at = at.parent) {
    if (/_LOD[1-9]\d*$/.test(at.name)) return false;
  }
  return true;
}

/** One batched mesh of a static model: its anchor under the view and its slot (E16 design note 1.1). */
interface BatchedPart {
  anchor: Object3D;
  slot: BatchSlot;
  swap: PaletteSwap;
}

class PlaceholderPart {
  readonly handles: Handle<unknown>[];
  readonly object: Object3D;
  constructor(store: AssetStore, x: number, y: number, z: number) {
    const { mesh, handles } = placeholderMesh(store, x, y, z);
    this.object = mesh;
    this.handles = handles;
  }
  /** The placeholder's parts may still be loading on the first frame. */
  refresh(): void {
    const mesh = this.object as Object3D & { geometry: unknown; material: unknown };
    const [g, m] = this.handles;
    if (g!.value !== undefined) mesh.geometry = g!.value;
    if (m!.value !== undefined) mesh.material = m!.value;
  }
  release(store: AssetStore): void {
    this.object.removeFromParent();
    for (const h of this.handles) store.release(h);
  }
}

class ModelView implements View {
  readonly object = new Object3D();
  readonly #store: AssetStore;
  readonly #id: string;
  #handle: Handle<LoadedModel> | undefined;
  #key = '';
  #rig: RiggedModel | undefined;
  #plain: Object3D | undefined;
  #placeholder: PlaceholderPart | undefined;
  #building = false;
  readonly #clock = new ClipClock();
  #swaps: Swappable[] = [];
  #parts: BatchedPart[] | undefined;
  /** Past this distance (metres, times the entity's scale) the stand-in draws instead; 0 never (E16). */
  readonly #standInAt: number;
  readonly #standInSize: number;
  #standIn: { value: StandIn; anchor: Object3D; slot: BatchSlot; swap: PaletteSwap } | undefined;
  #far = false;
  readonly #ctx: ViewContext;
  readonly #entity: Entity;

  constructor(ctx: ViewContext, e: Entity) {
    this.#store = ctx.assets;
    this.#ctx = ctx;
    this.#entity = e;
    const data = ctx.world.get(e, ArtModel)!;
    this.#id = data.model;
    this.object.name = `model ${data.model}`;
    const record = ctx.content.has(ModelKind, data.model) ? ctx.content.get(ModelKind, data.model) : undefined;
    const generated = modelRequestOf(ctx.world, e, ctx.content);
    if (generated !== undefined) {
      // Generated from the recipe while the level loads (E7 design note 9). The greybox stands in until it arrives.
      if (data.vary && generated.variant === 0) {
        ctx.warn(`model-gen:${data.model}:vary`, `model ${data.model} varies, but its recipe is approved for no`
          + ' variants: drawing variant 0');
      }
      this.#key = generatedModelKey(generated);
      this.#handle = ctx.assets.acquire<LoadedModel>(this.#key);
    } else if (record !== undefined && record.file !== '') {
      this.#key = `model:${data.model}`;
      this.#handle = ctx.assets.acquire<LoadedModel>(this.#key);
    } else {
      ctx.warn(`model:${data.model}`, `model ${data.model} has no file yet: drawing a placeholder`);
    }
    this.#standInAt = data.standIn;
    this.#standInSize = data.standInSize;
    const size = record?.bounds.max.clone().sub(record.bounds.min) ?? null;
    this.#placeholder = new PlaceholderPart(ctx.assets, size?.x || 0.5, record?.height ?? 1, size?.z || 0.5);
    this.object.add(this.#placeholder.object);
  }

  update(ctx: ViewContext, e: Entity, frame: FrameInfo): void {
    const data = ctx.world.get(e, ArtModel)!;
    this.object.scale.setScalar(data.scale);
    const loaded = this.#handle?.value;
    if (loaded !== undefined && this.#rig === undefined && this.#plain === undefined && this.#parts === undefined
      && !this.#building) {
      this.#build(loaded, data.batch);
    }
    if (this.#rig === undefined && this.#plain === undefined && this.#parts === undefined) {
      this.#placeholder?.refresh();
      return;
    }
    const recolor = ctx.world.get(e, Recolor);
    const row = recolor === undefined ? -1 : ctx.palettes.row(recolor.palette, recolor.row);
    for (const s of this.#swaps) s.mesh.material = s.swap.apply(s.source, recolor?.palette, row);
    if (this.#parts !== undefined) {
      for (const p of this.#parts) p.slot.row = row;
    }
    if (this.#standInFar(ctx, data.scale, frame, recolor?.palette, row)) return;
    if (this.#rig !== undefined) {
      const rig = this.#rig;
      let { state, seconds } = animationTime(ctx.world, e, frame);
      if (rig.clips[state] === undefined) {
        ctx.warn(`model:${this.#id}:${state}`, `model ${this.#id} has no clip "${state}": playing idle`);
        state = rig.clips['idle'] !== undefined ? 'idle' : rig.state;
      }
      const { change, step } = this.#clock.step(state, seconds);
      if (change !== 'same') rig.play(state, { fade: change === 'changed' && rig.state !== '' ? 120 : 0, restart: true });
      rig.update(step * 1000, frame.camera);
    }
  }

  /**
   * Past the model's stand-in distance, hides the model and shows its baked billboard instead (E16 design note 1.5).
   * True while the stand-in draws, so the clip need not advance.
   */
  #standInFar(ctx: ViewContext, scale: number, frame: FrameInfo, palette: string | undefined, row: number): boolean {
    const model = this.#rig?.object ?? this.#plain;
    if (this.#standInAt <= 0 || model === undefined || ctx.standIns === undefined) return false;
    const loaded = this.#handle?.value;
    if (this.#standIn === undefined && loaded !== undefined) {
      const value = ctx.standIns.acquire(this.#key, loaded.scene, this.#standInSize);
      const anchor = new Object3D();
      anchor.name = 'stand-in';
      this.object.add(anchor);
      const swap = new PaletteSwap(ctx.palettes);
      const material = swap.apply(value.material, palette, palette === undefined ? -1 : INSTANCED);
      const slot = ctx.batches.slot(anchor, value.geometry, material, { castShadow: false, receiveShadow: false });
      this.#standIn = { value, anchor, slot, swap };
    }
    const s = this.#standIn;
    if (s === undefined) return false;
    this.object.getWorldPosition(nodeAt);
    frame.camera.getWorldPosition(camAt);
    this.#far = nodeAt.distanceTo(camAt) > this.#standInAt * scale;
    model.visible = !this.#far;
    s.anchor.visible = this.#far;
    s.slot.row = row;
    return this.#far;
  }

  /** True while the stand-in draws instead of the model (E16). */
  get far(): boolean {
    return this.#far;
  }

  #build(loaded: LoadedModel, batch: boolean): void {
    if (!loaded.rigged && batch) {
      this.#batchParts(loaded);
      return;
    }
    if (!loaded.rigged) {
      this.#plain = cloneSkinned(loaded.scene);
      this.#swaps = swappables(this.#plain, this.#ctx);
      this.#swapIn(this.#plain);
      return;
    }
    // riggedModel loads through the loader it is given: hand it a clone that shares geometry and textures.
    this.#building = true;
    const copy = { scene: cloneSkinned(loaded.scene), animations: loaded.animations, userData: loaded.userData };
    void riggedModel({ loadAsync: async () => copy }, `model:${this.#id}`).then((rig) => {
      this.#building = false;
      if (this.#handle === undefined) return; // disposed while building
      this.#rig = rig;
      this.#swaps = swappables(rig.object, this.#ctx);
      this.#swapIn(rig.object);
    });
  }

  /**
   * A static model drawn by batches: an anchor per mesh of its first level of detail, placed as the mesh is in the
   * file, and an instance of the mesh's geometry and material that follows it. The materials take the palette per
   * instance, so every row shares the batch.
   */
  #batchParts(loaded: LoadedModel): void {
    const root = loaded.scene;
    root.updateMatrixWorld(true);
    const inverse = new Matrix4().copy(root.matrixWorld).invert();
    const parts: BatchedPart[] = [];
    const recolor = this.#ctx.world.isAlive(this.#entity) ? this.#ctx.world.get(this.#entity, Recolor) : undefined;
    root.traverse((o) => {
      const mesh = o as Mesh;
      if (mesh.isMesh !== true || (mesh as SkinnedMesh).isSkinnedMesh === true || !mesh.visible) return;
      if (!firstLevel(mesh, root)) return;
      if (Array.isArray(mesh.material)) {
        this.#ctx.warn(`model:${this.#id}:batch`, `model ${this.#id} has a mesh with several materials, which is not batched`);
        return;
      }
      const anchor = new Object3D();
      anchor.name = `batched ${mesh.name}`;
      new Matrix4().multiplyMatrices(inverse, mesh.matrixWorld).decompose(anchor.position, anchor.quaternion, anchor.scale);
      this.object.add(anchor);
      const swap = new PaletteSwap(this.#ctx.palettes);
      const material = swap.apply(mesh.material, recolor?.palette, recolor === undefined ? -1 : INSTANCED);
      const slot = this.#ctx.batches.slot(anchor, mesh.geometry, material,
        { castShadow: mesh.castShadow, receiveShadow: mesh.receiveShadow });
      parts.push({ anchor, slot, swap });
    });
    this.#parts = parts;
    this.#placeholder?.release(this.#store);
    this.#placeholder = undefined;
  }

  #swapIn(object: Object3D): void {
    this.#placeholder?.release(this.#store);
    this.#placeholder = undefined;
    this.object.add(object);
  }

  /** The asset key drawn: `model:<id>`, or `model-gen:<recipe>/<variant>` for a generated model. */
  get key(): string {
    return this.#key;
  }

  /** True once the model, not its greybox, is drawn. */
  get drawn(): boolean {
    return this.#rig !== undefined || this.#plain !== undefined || this.#parts !== undefined;
  }

  /** True when batches draw the model (E16). */
  get batched(): boolean {
    return this.#parts !== undefined;
  }

  /** Index of the level of detail shown, or -1. */
  get lod(): number {
    return this.#rig?.lod ?? -1;
  }

  get clip(): string {
    return this.#rig?.state ?? '';
  }

  dispose(): void {
    for (const s of this.#swaps) {
      s.mesh.material = s.source;
      s.swap.release();
    }
    this.#swaps = [];
    for (const p of this.#parts ?? []) {
      p.slot.release();
      p.swap.release();
      p.anchor.removeFromParent();
    }
    this.#parts = undefined;
    if (this.#standIn !== undefined) {
      this.#standIn.slot.release();
      this.#standIn.swap.release();
      this.#standIn.anchor.removeFromParent();
      this.#ctx.standIns?.release(this.#standIn.value);
      this.#standIn = undefined;
    }
    // The geometry and textures belong to the shared file; only this copy's mixer and objects go.
    if (this.#rig !== undefined) {
      const mixer: AnimationMixer = this.#rig.mixer;
      mixer.stopAllAction();
      mixer.uncacheRoot(this.#rig.object);
      this.#rig.object.removeFromParent();
      disposeSkeletons(this.#rig.object);
    }
    if (this.#plain !== undefined) {
      this.#plain.removeFromParent();
      disposeSkeletons(this.#plain);
    }
    this.#placeholder?.release(this.#store);
    if (this.#handle !== undefined) this.#store.release(this.#handle);
    this.#handle = undefined;
  }
}

/**
 * The angle for a sprite's `face`, from its entity's heading as the camera sees it. A camera with no perspective sees every
 * entity from the same side, so its own direction counts and not the way from it to the entity, which would turn sprites by
 * where they stand on the screen. Looking straight down it has no direction along the ground: the top of the screen is
 * ahead.
 */
export function facingAngle(heading: number, entity: Object3D, camera: Camera): number {
  if (!(camera as { isOrthographicCamera?: boolean }).isOrthographicCamera) return billboardAngle(heading, entity, camera);
  camera.getWorldQuaternion(quat);
  const ahead = nodeAt.set(0, 0, -1).applyQuaternion(quat).setY(0);
  if (ahead.lengthSq() < 1e-6) ahead.set(0, 1, 0).applyQuaternion(quat).setY(0);
  ahead.normalize();
  const hx = Math.sin(heading), hz = Math.cos(heading);
  // The camera's right along the ground is (-ahead.z, ahead.x).
  return Math.atan2(-(hx * ahead.x + hz * ahead.z), hz * ahead.x - hx * ahead.z);
}

class SpriteView implements View {
  readonly object = new Object3D();
  readonly #store: AssetStore;
  readonly #id: string;
  readonly #handle: Handle<AnyPack> | undefined;
  #sprite: RuntimeSprite<unknown, Object3D> | undefined;
  #placeholder: PlaceholderPart | undefined;
  readonly #clock = new ClipClock();
  readonly #lit: boolean;
  #ppm = 32;

  constructor(ctx: ViewContext, e: Entity) {
    this.#store = ctx.assets;
    const data = ctx.world.get(e, ArtSprite)!;
    this.#lit = data.lit;
    this.#id = data.sprite;
    this.object.name = `sprite ${data.sprite}`;
    const record = ctx.content.has(SpriteKind, data.sprite) ? ctx.content.get(SpriteKind, data.sprite) : undefined;
    if (record !== undefined) {
      this.#handle = ctx.assets.acquire<AnyPack>(`${data.lit ? 'pack-lit' : 'pack'}:${record.pack}`);
    }
    const ppm = record !== undefined && ctx.content.has(PackKind, record.pack)
      ? ctx.content.get(PackKind, record.pack).pixelsPerMetre : 32;
    this.#ppm = ppm;
    const w = (record?.size.x ?? 32) / ppm, h = (record?.size.y ?? 32) / ppm;
    this.#placeholder = new PlaceholderPart(ctx.assets, w, h, 0.05);
    this.object.add(this.#placeholder.object);
  }

  update(ctx: ViewContext, e: Entity, frame: FrameInfo): void {
    const data = ctx.world.get(e, ArtSprite)!;
    const pack = this.#handle?.value;
    if (pack !== undefined && this.#sprite === undefined) {
      if (!pack.ids.includes(this.#id)) {
        ctx.warn(`sprite:${this.#id}`, `asset sprite:${this.#id} is missing from its pack. Drawing a placeholder`);
      } else {
        this.#sprite = pack.sprite(this.#id, { variant: data.variant }) as unknown as RuntimeSprite<unknown, Object3D>;
        this.#placeholder?.release(this.#store);
        this.#placeholder = undefined;
        this.object.add(this.#sprite.node);
      }
    }
    const sprite = this.#sprite;
    if (sprite === undefined) {
      this.#placeholder?.refresh();
      return;
    }
    let { state, seconds } = animationTime(ctx.world, e, frame);
    if (!sprite.states.includes(state)) {
      ctx.warn(`sprite:${this.#id}:${state}`, `sprite ${this.#id} has no state "${state}": playing idle`);
      state = sprite.states.includes('idle') ? 'idle' : sprite.states[0]!;
    }
    const { change, step } = this.#clock.step(state, seconds);
    if (change !== 'same') sprite.play(state, true);
    sprite.update(step * 1000);
    // A billboard never takes its entity's rotation: the heading picks the facing, and the sprite stays upright. Read
    // the heading from the entity's root, then cancel the root's rotation under the sprite.
    const root = this.object.parent ?? this.object;
    const heading = yawOf(root);
    root.getWorldQuaternion(this.object.quaternion).invert();
    sprite.face(facingAngle(heading, this.object, frame.camera));
    // A lit billboard turns to the camera in its own onBeforeRender, which three.js calls after it has worked out the
    // frame's matrices, so the turn would show one frame late. Turn it here as well, before the frame is drawn.
    if (this.#lit) {
      frame.camera.getWorldPosition(camAt);
      this.object.getWorldPosition(nodeAt);
      sprite.node.rotation.y = Math.atan2(camAt.x - nodeAt.x, camAt.z - nodeAt.z);
    }
  }

  /**
   * Where a named anchor of this frame (`hand`, `head`…) is in the world, seen from `camera`: the sprite faces the
   * camera, so the anchor's pixels run along the camera's right and up (E16 design note 1.4). Undefined when the frame
   * has no such anchor or the sprite has not loaded.
   */
  anchorAt(name: string, camera: Object3D, out: Vector3): Vector3 | undefined {
    const at = this.#sprite?.anchor(name);
    if (at === undefined) return undefined;
    this.#sprite!.node.getWorldPosition(out);
    camera.getWorldQuaternion(quat);
    camAt.set(1, 0, 0).applyQuaternion(quat).multiplyScalar(at.x / this.#ppm);
    nodeAt.set(0, 1, 0).applyQuaternion(quat).multiplyScalar(-at.y / this.#ppm);
    return out.add(camAt).add(nodeAt);
  }

  /** The facing shown now, such as `sw`. */
  get facing(): string {
    return this.#sprite?.facingName ?? '';
  }

  dispose(): void {
    if (this.#sprite !== undefined) {
      this.#sprite.node.removeFromParent();
      this.#sprite.dispose();
    }
    this.#placeholder?.release(this.#store);
    if (this.#handle !== undefined) this.#store.release(this.#handle);
  }
}

export { ModelView, SpriteView };

export const artModelView: ViewType = {
  name: 'art-model',
  needs: [ArtModel],
  create: (ctx, e) => new ModelView(ctx, e),
  assetsOf(components, content) {
    const data = loadData(ArtModel.schema, components['ArtModel'] as Partial, 'ArtModel');
    const placeholder = ['placeholder:geometry', 'placeholder:material'];
    if (data.bake === 'load') {
      // A varied model's key depends on the entity's seed: `entityAssets` gives it once the sim has made the entity.
      const r = prefabModelRequest(data, content);
      return r === undefined ? placeholder : [generatedModelKey(r), ...placeholder];
    }
    const ok = content.has(ModelKind, data.model) && content.get(ModelKind, data.model).file !== '';
    return ok ? [`model:${data.model}`] : placeholder;
  },
  entityAssets(world, e, content) {
    const r = modelRequestOf(world, e, content);
    return r === undefined ? [] : [generatedModelKey(r)];
  },
};

export const artSpriteView: ViewType = {
  name: 'art-sprite',
  needs: [ArtSprite],
  create: (ctx, e) => new SpriteView(ctx, e),
  assetsOf(components, content) {
    const data = loadData(ArtSprite.schema, components['ArtSprite'] as Partial, 'ArtSprite');
    if (!content.has(SpriteKind, data.sprite)) return [];
    return [`${data.lit ? 'pack-lit' : 'pack'}:${content.get(SpriteKind, data.sprite).pack}`];
  },
};
