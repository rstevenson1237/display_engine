// The views for `ArtModel` and `ArtSprite` (docs/design/E3-render-and-art.md sections 6 and 8.1).

import { Euler, Object3D, Quaternion, Vector3, type AnimationMixer, type Skeleton, type SkinnedMesh } from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { billboardAngle, riggedModel, type RiggedModel } from 'artgen-runtime/three';
import { type ArtSprite as RuntimeSprite } from 'artgen-runtime';
import { placeholderMesh, type AssetStore, type Handle } from '../assets/index.ts';
import { loadData, type Entity } from '../core/index.ts';
import { type Partial } from '../content/index.ts';
import { ArtModel, ArtSprite, ModelKind, PackKind, SpriteKind } from '../scene/index.ts';
import { animationTime, ClipClock, type FrameInfo, type View, type ViewContext, type ViewType } from '../render/index.ts';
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

  constructor(ctx: ViewContext, e: Entity) {
    this.#store = ctx.assets;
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
    const size = record?.bounds.max.clone().sub(record.bounds.min) ?? null;
    this.#placeholder = new PlaceholderPart(ctx.assets, size?.x || 0.5, record?.height ?? 1, size?.z || 0.5);
    this.object.add(this.#placeholder.object);
  }

  update(ctx: ViewContext, e: Entity, frame: FrameInfo): void {
    const data = ctx.world.get(e, ArtModel)!;
    this.object.scale.setScalar(data.scale);
    const loaded = this.#handle?.value;
    if (loaded !== undefined && this.#rig === undefined && this.#plain === undefined && !this.#building) {
      this.#build(loaded);
    }
    if (this.#rig === undefined && this.#plain === undefined) {
      this.#placeholder?.refresh();
      return;
    }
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

  #build(loaded: LoadedModel): void {
    if (!loaded.rigged) {
      this.#plain = cloneSkinned(loaded.scene);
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
      this.#swapIn(rig.object);
    });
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
    return this.#rig !== undefined || this.#plain !== undefined;
  }

  /** Index of the level of detail shown, or -1. */
  get lod(): number {
    return this.#rig?.lod ?? -1;
  }

  get clip(): string {
    return this.#rig?.state ?? '';
  }

  dispose(): void {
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

class SpriteView implements View {
  readonly object = new Object3D();
  readonly #store: AssetStore;
  readonly #id: string;
  readonly #handle: Handle<AnyPack> | undefined;
  #sprite: RuntimeSprite<unknown, Object3D> | undefined;
  #placeholder: PlaceholderPart | undefined;
  readonly #clock = new ClipClock();
  readonly #lit: boolean;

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
    sprite.face(billboardAngle(heading, this.object, frame.camera));
    // A lit billboard turns to the camera in its own onBeforeRender, which three.js calls after it has worked out the
    // frame's matrices, so the turn would show one frame late. Turn it here as well, before the frame is drawn.
    if (this.#lit) {
      frame.camera.getWorldPosition(camAt);
      this.object.getWorldPosition(nodeAt);
      sprite.node.rotation.y = Math.atan2(camAt.x - nodeAt.x, camAt.z - nodeAt.z);
    }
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
