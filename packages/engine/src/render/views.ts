// Views (docs/design/E3-render-and-art.md section 6). A view type makes a three.js object for each entity that has its
// components, updates it every frame from the entity's data, and frees it when the entity no longer matches. Views
// are matched to the world by a full pass every frame, so spawn, despawn, restore and content reload need no hook.

import { Object3D, type Camera, type Scene } from 'three';
import { Hidden } from '../scene/index.ts';
import { type Component, type Entity, type World } from '../core/index.ts';
import { type Content } from '../content/index.ts';
import { type AssetStore } from '../assets/index.ts';
import { type Batches } from './batch.ts';
import { type Palettes } from './palette.ts';
import { type StandIns } from './stand-in.ts';

/** What every view sees. */
export interface ViewContext {
  readonly world: World;
  readonly content: Content;
  readonly assets: AssetStore;
  readonly scene: Scene;
  /** Instanced batches for repeated meshes (E16). */
  readonly batches: Batches;
  /** Palette materials (E16). */
  readonly palettes: Palettes;
  /** Baked stand-ins for distant models (E16). Absent where nothing draws, as in Node tests. */
  readonly standIns?: StandIns;
  /** Warns once per key. */
  warn(key: string, message: string): void;
}

/** The frame being drawn. */
export interface FrameInfo {
  /** The number of the next tick to run. The world's state is the state after tick `tick - 1`. */
  readonly tick: number;
  /** How far between the last tick and the next this frame is drawn, from 0 to 1. */
  readonly alpha: number;
  /** The length of one tick in seconds. */
  readonly dt: number;
  readonly camera: Camera;
}

/** One drawable of one entity. */
export interface View {
  /** Added under the entity's root object, which the host places at the entity's blended transform. */
  readonly object?: Object3D;
  /** Called every frame after placing. Reads data; never changes the world. */
  update?(ctx: ViewContext, e: Entity, frame: FrameInfo): void;
  /** Frees three.js objects and releases assets. */
  dispose(): void;
}

/** A kind of drawable: which entities get one, and how it is made. */
export interface ViewType {
  readonly name: string;
  /** The entity must have all of these. */
  readonly needs: readonly Component[];
  create(ctx: ViewContext, e: Entity): View;
  /**
   * The asset keys an entity with these components will acquire, given its prefab's component data by component name.
   * The host preloads them with a level.
   */
  assetsOf?(components: Readonly<Record<string, unknown>>, content: Content): string[];
  /**
   * The asset keys that depend on the entity itself, such as a model variant picked by its seed (E7 design note 9).
   * `engine.loadLevel` preloads them once the sim has made the level's entities.
   */
  entityAssets?(world: World, e: Entity, content: Content): string[];
}

interface Root {
  readonly object: Object3D;
  readonly views: Map<string, { view: View; seen: number }>;
}

/** The live views of a world, matched to it on each `sync`. */
export class ViewSet {
  readonly #types: readonly ViewType[];
  readonly #ctx: ViewContext;
  readonly #roots = new Map<Entity, Root>();
  #pass = 0;

  constructor(types: readonly ViewType[], ctx: ViewContext) {
    const names = new Set<string>();
    for (const t of types) {
      if (names.has(t.name)) throw new Error(`two view types are named "${t.name}"`);
      names.add(t.name);
    }
    this.#types = types;
    this.#ctx = ctx;
  }

  get types(): readonly ViewType[] {
    return this.#types;
  }

  /** Entities that have at least one view. */
  get entities(): IterableIterator<Entity> {
    return this.#roots.keys();
  }

  /** The number of live views. */
  get count(): number {
    let n = 0;
    for (const root of this.#roots.values()) n += root.views.size;
    return n;
  }

  /** The root object of an entity's views, if it has any. */
  rootOf(e: Entity): Object3D | undefined {
    return this.#roots.get(e)?.object;
  }

  /** A live view of an entity by type name. */
  viewOf(e: Entity, type: string): View | undefined {
    return this.#roots.get(e)?.views.get(type)?.view;
  }

  /**
   * Makes views for entities that match a type and have none, and frees views whose entity no longer matches. Then
   * places each root with `place` and updates every view.
   */
  sync(frame: FrameInfo, place: (e: Entity, root: Object3D) => void): void {
    const pass = ++this.#pass;
    const { world, scene } = this.#ctx;
    for (const type of this.#types) {
      for (const e of world.query(...type.needs).entities()) {
        let root = this.#roots.get(e);
        if (root === undefined) {
          const object = new Object3D();
          object.name = `entity ${e}`;
          object.matrixAutoUpdate = true;
          scene.add(object);
          root = { object, views: new Map() };
          this.#roots.set(e, root);
        }
        const slot = root.views.get(type.name);
        if (slot !== undefined) {
          slot.seen = pass;
          continue;
        }
        const view = type.create(this.#ctx, e);
        if (view.object !== undefined) root.object.add(view.object);
        root.views.set(type.name, { view, seen: pass });
      }
    }
    for (const [e, root] of this.#roots) {
      for (const [name, slot] of root.views) {
        if (slot.seen === pass) continue;
        this.#free(root, slot.view);
        root.views.delete(name);
      }
      if (root.views.size === 0) {
        scene.remove(root.object);
        this.#roots.delete(e);
        continue;
      }
      place(e, root.object);
      root.object.visible = !world.has(e, Hidden);
      for (const { view } of root.views.values()) view.update?.(this.#ctx, e, frame);
    }
  }

  /** Frees every view. */
  dispose(): void {
    for (const root of this.#roots.values()) {
      for (const { view } of root.views.values()) this.#free(root, view);
      this.#ctx.scene.remove(root.object);
    }
    this.#roots.clear();
  }

  #free(root: Root, view: View): void {
    if (view.object !== undefined) root.object.remove(view.object);
    view.dispose();
  }
}
