// createEngine: the browser host (docs/design/E3-render-and-art.md section 5, data contract 4.10). It owns a sim, turns
// real time into fixed ticks, and after each frame's ticks makes the three.js scene match the world through views.

import {
  Object3D, OrthographicCamera, PerspectiveCamera, Ray, Scene, Vector2, Vector3, WebGLRenderer, type Camera,
  type Material, type Mesh,
} from 'three';
import {
  createSim, levelOf, Recorder, Transform, type Entity, type FrameStage, type Plugin, type RestoreOptions, type RestoreReport,
  type Sim, type Snapshot, type World,
} from '../core/index.ts';
import {
  loadLevel as simLoadLevel, LevelState, type ComponentsRecord, type Content, type PrefabRecord,
} from '../content/index.ts';
import { AssetStore, registerPlaceholder, type AssetGroup, type Loader } from '../assets/index.ts';
import { DisplayKind, QualityKind, RenderSettingsKind } from '../scene/index.ts';
import { Batches } from './batch.ts';
import { Palettes } from './palette.ts';
import { StandIns } from './stand-in.ts';
import { Blender } from './blend.ts';
import { DebugLines } from './debug.ts';
import { bufferSize, type DisplaySettings, type QualitySettings } from './display.ts';
import { greyboxLoaders, shapeView } from './greybox.ts';
import { EnvironmentView, lightView, pickLocalShadows, type ShadowSwitch } from './lights.ts';
import { CameraDirector, type ControlSource } from './rigs/director.ts';
import { type CameraPose, type TargetPose } from './rigs/rigs.ts';
import { ViewSet, type FrameInfo, type ViewContext, type ViewType } from './views.ts';

/** What a client plugin's asset loaders may use. */
export interface AssetEnv {
  /** Where served assets start, ending in a slash: `/assets/`. */
  readonly base: string;
  readonly content: Content;
}

/** A plugin that also draws: view types and asset loaders. The sim ignores the extra fields. */
export interface ClientPlugin extends Plugin {
  views?: readonly ViewType[];
  assets?(env: AssetEnv): Record<string, Loader>;
  /** Joins the frame: called once the engine is made, in plugin order (E4 design note 1). */
  client?(engine: Engine): ClientPart;
}

/** A client plugin's part in the frame. */
export interface ClientPart {
  /** Before the frame's ticks, with the frame time in seconds: read devices, send commands. */
  frameStart?(dt: number): void;
  /**
   * Before a level loads through `engine.loadLevel`: make what the sim will need, such as generated results (E7 design
   * note 3.4). Awaited in plugin order, before the level's assets preload.
   */
  prepareLevel?(id: string, progress: (done: number, total: number) => void): Promise<void>;
  /**
   * Right after the scene is drawn, before the 2D layer: draw something over it with `engine.renderer`, such as a
   * first-person weapon in its own scene with the depth cleared (E11 design note 3.3). Not called while the graphics
   * context is lost. Never writes the world.
   */
  overlay?(frame: FrameInfo): void;
  /** After the frame is drawn: the 2D layer reads state here (E8 design note 3). Never writes the world. */
  frameEnd?(dt: number): void;
  /** Named input for camera rigs. The first part that has one provides it. */
  readonly controls?: ControlSource;
  /** At the end of `engine.loadLevel`, once the level is in the sim and its assets are loaded (E15). */
  levelLoaded?(id: string): void;
  /**
   * At the end of `engine.restore`, such as after loading a save or starting a replay: forget anything that names
   * entities of the game before, such as a selection (E15).
   */
  restored?(): void;
  dispose?(): void;
}

export interface EngineOptions {
  /** The canvas to draw in, or an element to make one in. The canvas fills its parent. */
  canvas: HTMLCanvasElement | HTMLElement;
  content: Content;
  plugins?: readonly (Plugin | ClientPlugin)[];
  seed?: number;
  /** `auto` runs on animation frames. `manual` draws only when `advance` is called; browser checks use it. */
  loop?: 'auto' | 'manual';
  /** Where served assets start. Default `/assets/`. */
  assetBase?: string;
  /** Where warnings go. Default `console.warn`. */
  warn?: (message: string) => void;
}

export interface EngineStats {
  views: number;
  assets: number;
  geometries: number;
  textures: number;
  programs: number;
  calls: number;
  triangles: number;
  contextLosses: number;
  /** Point and spot lights drawing a shadow in the last frame. */
  localShadows: number;
  /** Instanced batches alive, and the instances they drew in the last frame (E16). */
  batches: number;
  instances: number;
  /** Palette materials alive (E16). */
  palettes: number;
  /** Models with a baked stand-in alive (E16). */
  standIns: number;
  tick: number;
  /** The drawing buffer's size in pixels. */
  buffer: [number, number];
}

export interface Engine {
  readonly sim: Sim;
  readonly world: World;
  readonly content: Content;
  readonly renderer: WebGLRenderer;
  readonly scene: Scene;
  readonly canvas: HTMLCanvasElement;
  /** The perspective camera. While no rig is active the game moves it itself. */
  readonly camera: PerspectiveCamera;
  /** The orthographic camera that rigs with a view height use. */
  readonly orthoCamera: OrthographicCamera;
  /** The camera drawn in the last frame: `camera`, or `orthoCamera` for an orthographic rig. */
  readonly view: Camera;
  /** The camera rigs (E4 design note 3.3). */
  readonly cameras: CameraDirector;
  /** Named input from the first client part that provides it, such as the input plugin's. */
  readonly controls: ControlSource | undefined;
  readonly assets: AssetStore;
  readonly views: ViewSet;
  /** Instanced batches of repeated meshes (E16). */
  readonly batches: Batches;
  /** Palette materials (E16). */
  readonly palettes: Palettes;
  readonly debug: DebugLines;
  /** The level now loaded, or "" for none. */
  readonly level: string;
  /**
   * While true the host runs no ticks: real time is dropped, not owed, and `advance` runs none either. Frames still
   * draw and client parts still run (E8 design note 3).
   */
  paused: boolean;
  /**
   * When set, the host runs no tick past this tick: the game holds there, as while paused, until it is raised or set
   * to null. Playing a replay in the page uses it to stop on each checkpoint (E15).
   */
  stopAt: number | null;
  /** The quality preset now in use. */
  readonly quality: string;
  /** Milliseconds the last frame's ticks took, and the last frame's drawing. */
  readonly timings: { ticks: number; draw: number };
  /**
   * The ray from the last drawn camera through a point on the canvas, in CSS pixels from its top left corner, such as
   * `input.pointer`. For picking the ground or an entity under the pointer (E6 findings).
   */
  pointerRay(x: number, y: number, out?: Ray): Ray;
  /**
   * Where a world point appears on the canvas in the last drawn frame, in CSS pixels from its top left corner. `z` is
   * above 1 or below -1 when the point is outside the camera's depth range, such as behind it.
   */
  screenPoint(point: Vector3, out?: Vector3): Vector3;
  /** The canvas's size in CSS pixels. */
  readonly size: Vector2;
  /**
   * Prepares a level (generated results, E7), preloads its assets, then loads it in the sim and frees the last
   * level's assets. With no id it loads the
   * game's `start-level`, and fails if `game.kdl` names none.
   */
  loadLevel(id?: string, onProgress?: (done: number, total: number) => void): Promise<void>;
  /**
   * Replaces the game with a snapshot, as loading a save or starting a replay does (E15 design note 4.1): prepares and
   * preloads the snapshot's level, restores the sim, rebuilds every view and tells the client parts. `content:
   * 'changed'` allows a snapshot made with other content, as saves do.
   */
  restore(snapshot: Snapshot, options?: RestoreOptions): Promise<RestoreReport>;
  /**
   * The recording since the last level loaded from the page or snapshot restored, with checkpoints every two seconds
   * of ticks. `recorder.bundle(game)` makes a replay bundle (E15 design note 3.2).
   */
  readonly recorder: Recorder;
  /** Manual mode: runs `ticks` fixed ticks, then draws one frame `alpha` of the way to the next tick. */
  advance(ticks: number, alpha?: number): void;
  setQuality(id: string): void;
  stats(): EngineStats;
  dispose(): void;
}

const MAX_TICKS_PER_FRAME = 5;
const MAX_FRAME_SECONDS = 0.25;

/** Makes the browser host. Await it: it waits for nothing yet, but later phases may. */
export async function createEngine(options: EngineOptions): Promise<Engine> {
  const { content } = options;
  const plugins = options.plugins ?? [];
  const warnSink = options.warn ?? ((m: string) => console.warn(m));
  const sim = createSim({ content, plugins: [...plugins], seed: options.seed ?? 0, tickRate: content.game.tickRate });
  const world = sim.world;

  const canvas = options.canvas instanceof HTMLCanvasElement ? options.canvas : makeCanvas(options.canvas);
  const display: DisplaySettings = content.get(DisplayKind, content.game.profile);
  const renderer = new WebGLRenderer({ canvas, antialias: display.antialias, preserveDrawingBuffer: true });
  // A frame's counts cover every pass drawn in it (the scene, its shadows and every overlay), so they reset once a frame.
  renderer.info.autoReset = false;
  if (display.internalHeight > 0) canvas.style.imageRendering = 'pixelated';
  const scene = new Scene();
  const camera = new PerspectiveCamera(70, 1, 0.05, 80);
  const orthoCamera = new OrthographicCamera(-1, 1, 1, -1, 0.05, 80);
  let view: PerspectiveCamera | OrthographicCamera = camera;
  const cameras = new CameraDirector(content);
  const parts: ClientPart[] = [];
  let controls: ControlSource | undefined;
  const targetObject = new Object3D();

  const assets = new AssetStore({ warn: warnSink });
  registerPlaceholder(assets);
  for (const [kind, loader] of Object.entries(greyboxLoaders(content))) assets.register(kind, loader);
  const env: AssetEnv = { base: options.assetBase ?? '/assets/', content };
  for (const p of plugins as ClientPlugin[]) {
    for (const [kind, loader] of Object.entries(p.assets?.(env) ?? {})) assets.register(kind, loader);
  }

  const shadows: ShadowSwitch = { shadows: false, shadowMapSize: 0, localShadows: 0, localShadowSize: 0 };
  const warnKey = (key: string, message: string): void => assets.warnOnce(key, message);
  const batches = new Batches(scene);
  const palettes = new Palettes(content, warnKey);
  const standIns = new StandIns(renderer);
  const ctx: ViewContext = { world, content, assets, scene, batches, palettes, standIns, warn: warnKey };
  const viewTypes = [shapeView, lightView(shadows), ...(plugins as ClientPlugin[]).flatMap((p) => p.views ?? [])];
  const views = new ViewSet(viewTypes, ctx);
  const environment = new EnvironmentView(scene);
  const debug = new DebugLines(scene);
  const blender = new Blender(content.get(RenderSettingsKind, 'default').snapDistance);

  let quality: QualitySettings = content.get(QualityKind, content.get(RenderSettingsKind, 'default').quality);
  let qualityId = content.get(RenderSettingsKind, 'default').quality;
  let cssSize = [0, 0];
  let level = '';
  let levelGroup: AssetGroup | undefined;
  let lost = false;
  let localShadows = 0;
  let losses = 0;
  let disposed = false;
  let rafId = 0;
  let last = -1;
  let accumulator = 0;
  let paused = false;
  /**
   * Set when a level loads, until a tick runs. Physics builds a new level's bodies in its first step, so a frame drawn
   * before any tick has nothing for camera collision to hit; the animation loop runs that tick at once instead.
   */
  let tickOwed = false;
  let stopAt: number | null = null;
  /** Ticks the host may run now, at most `n`. */
  const allowed = (n: number): number => (paused ? 0 : stopAt === null ? n : Math.max(0, Math.min(n, stopAt - world.tick)));
  const timings = { ticks: 0, draw: 0 };
  const recorder = new Recorder(sim, { every: Math.max(1, Math.round(content.game.tickRate * 2)) });

  const resize = (force = false): void => {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!force && w === cssSize[0] && h === cssSize[1]) return;
    cssSize = [w, h];
    const size = bufferSize(w, h, globalThis.devicePixelRatio ?? 1, display, quality);
    renderer.setPixelRatio(size.ratio);
    renderer.setSize(size.width, size.height, false);
    camera.aspect = Math.max(1, w) / Math.max(1, h);
    camera.updateProjectionMatrix();
    fitOrtho();
  };

  /** Sizes the orthographic camera to its view height and the canvas's aspect ratio. */
  const fitOrtho = (): void => {
    const half = Math.max(orthoCamera.top, 0.01);
    const aspect = Math.max(1, cssSize[0]!) / Math.max(1, cssSize[1]!);
    orthoCamera.left = -half * aspect;
    orthoCamera.right = half * aspect;
    orthoCamera.bottom = -half;
    orthoCamera.updateProjectionMatrix();
  };

  /** Where a rig's target is this frame: the tick blend, as its view is placed. */
  let frameAlpha = 0;
  const targetPose = (e: Entity): TargetPose | undefined => {
    if (!world.isAlive(e) || !world.has(e, Transform)) return undefined;
    blender.place(world, e, targetObject, frameAlpha);
    return { position: targetObject.position, rotation: targetObject.quaternion };
  };

  /** Puts a rig's pose on the camera it needs, and makes that camera the one drawn. */
  const applyPose = (p: CameraPose): void => {
    if (p.viewHeight > 0) {
      view = orthoCamera;
      if (orthoCamera.top !== p.viewHeight / 2 || orthoCamera.near !== p.near) {
        orthoCamera.top = p.viewHeight / 2;
        orthoCamera.near = p.near;
        fitOrtho();
      }
    } else {
      view = camera;
      if (camera.fov !== p.fov || camera.near !== p.near) {
        camera.fov = p.fov;
        camera.near = p.near;
        camera.updateProjectionMatrix();
      }
    }
    view.position.copy(p.position);
    view.quaternion.copy(p.rotation);
  };

  const applyQuality = (): void => {
    const wanted = quality.shadowMapSize > 0;
    if (renderer.shadowMap.enabled !== wanted) {
      renderer.shadowMap.enabled = wanted;
      scene.traverse((o) => {
        const m = (o as Mesh).material as Material | Material[] | undefined;
        for (const mat of Array.isArray(m) ? m : m ? [m] : []) mat.needsUpdate = true;
      });
    }
    shadows.shadows = wanted;
    shadows.shadowMapSize = quality.shadowMapSize;
    shadows.localShadows = quality.localShadows;
    shadows.localShadowSize = quality.localShadowSize;
    shadows.shadowDistance = quality.shadowDistance;
    shadows.localShadowEvery = quality.localShadowEvery;
    camera.far = quality.drawDistance;
    camera.updateProjectionMatrix();
    orthoCamera.far = quality.drawDistance;
    orthoCamera.updateProjectionMatrix();
    environment.drawDistance = quality.drawDistance;
    resize(true);
  };

  const onLost = (): void => { lost = true; losses += 1; };
  const onRestored = (): void => { lost = false; };
  canvas.addEventListener('webglcontextlost', onLost);
  canvas.addEventListener('webglcontextrestored', onRestored);

  /** Every asset key the level's spawns, the spawns in its rules and the prefabs its generators place will need. */
  const levelAssets = (id: string): string[] => {
    const record = content.level(id);
    if (record === undefined) return [];
    const keys = new Set<string>();
    const visitPrefab = (prefab: PrefabRecord, over: ComponentsRecord | undefined): void => {
      const components: Record<string, unknown> = { ...prefab.components };
      for (const [name, data] of Object.entries(over ?? {})) {
        components[name] = { ...(components[name] as object | undefined), ...data as object };
      }
      for (const type of viewTypes) {
        if (type.assetsOf === undefined || !type.needs.every((c) => components[c.name] !== undefined)) continue;
        for (const key of type.assetsOf(components, content)) keys.add(key);
      }
      for (const child of prefab.children) visitPrefab(child, undefined);
    };
    const visit = (value: unknown): void => {
      if (Array.isArray(value)) { value.forEach(visit); return; }
      if (value === null || typeof value !== 'object') return;
      const v = value as Record<string, unknown>;
      if (typeof v['prefab'] === 'string' && typeof v['components'] === 'object') {
        const prefab = content.prefab(v['prefab']);
        if (prefab !== undefined) visitPrefab(prefab, v['components'] as ComponentsRecord);
      }
      Object.values(v).forEach(visit);
    };
    visit(record.spawns);
    visit(record.rules);
    // Prefabs that generators place, such as scatter's (E7): any setting that refers to a prefab.
    for (const g of record.generate) {
      const schema = sim.registry.generators.get(g.generator)?.schema ?? {};
      for (const [name, field] of Object.entries(schema)) {
        const value = g.settings[name];
        if (field.info.refKind !== 'prefab' || typeof value !== 'string') continue;
        const prefab = content.prefab(value);
        if (prefab !== undefined) visitPrefab(prefab, undefined);
      }
    }
    return [...keys];
  };

  /** The assets every live entity's views will need that depend on the entity itself (`ViewType.entityAssets`). */
  const entityAssets = (): string[] => {
    const keys = new Set<string>();
    for (const type of viewTypes) {
      if (type.entityAssets === undefined) continue;
      for (const e of world.query(...type.needs).entities()) {
        for (const key of type.entityAssets(world, e, content)) keys.add(key);
      }
    }
    return [...keys];
  };

  /** Notices a level change that a rule made during a tick, and swaps the asset groups. */
  const followLevel = (): void => {
    const now = world.resource(LevelState).level;
    if (now === level) return;
    level = now;
    const old = levelGroup;
    levelGroup = assets.group(`level:${now}`);
    void levelGroup.preload(levelAssets(now));
    old?.release();
  };

  const runTicks = (n: number): void => {
    const start = performance.now();
    for (let i = 0; i < n; i++) {
      sim.tick();
      blender.capture(world, views.entities);
    }
    if (n > 0) { followLevel(); tickOwed = false; }
    timings.ticks = performance.now() - start;
    // Outside the timing: a checkpoint hashes the whole game every two seconds of ticks.
    if (n > 0) recorder.afterTicks();
  };

  const stage = (name: FrameStage, dt: number): void => sim.runFrameStage(name, dt);

  const drawFrame = (alpha: number, frameDt: number): void => {
    const start = performance.now();
    renderer.info.reset();
    resize();
    stage('input', frameDt);
    stage('update', frameDt);
    frameAlpha = alpha;
    const rigPose = cameras.update(frameDt, controls, targetPose);
    if (rigPose === undefined) view = camera;
    else applyPose(rigPose);
    stage('camera', frameDt);
    view.updateMatrixWorld();
    const frame: FrameInfo = { tick: world.tick, alpha, dt: world.dt, camera: view };
    environment.update(content, level, shadows, view);
    world.locked('drawing', () => {
      views.sync(frame, (e: Entity, root) => blender.place(world, e, root, alpha));
    });
    blender.prune((e) => views.rootOf(e) !== undefined);
    stage('sync', frameDt);
    scene.updateMatrixWorld();
    batches.flush();
    shadows.frame = (shadows.frame ?? 0) + 1;
    localShadows = pickLocalShadows(scene, view, shadows);
    stage('render', frameDt);
    debug.flush();
    if (!lost) {
      renderer.render(scene, view);
      for (const part of parts) part.overlay?.(frame);
    }
    debug.clear();
    stage('ui', frameDt);
    timings.draw = performance.now() - start;
  };

  const frameStart = (dt: number): void => {
    for (const part of parts) part.frameStart?.(dt);
  };
  const frameEnd = (dt: number): void => {
    for (const part of parts) part.frameEnd?.(dt);
  };

  const loop = (now: number): void => {
    if (disposed) return;
    rafId = requestAnimationFrame(loop);
    const seconds = last < 0 ? 0 : Math.min((now - last) / 1000, MAX_FRAME_SECONDS);
    last = now;
    accumulator += seconds;
    let n = 0;
    while (accumulator >= world.dt && n < MAX_TICKS_PER_FRAME) {
      accumulator -= world.dt;
      n += 1;
    }
    if (n === MAX_TICKS_PER_FRAME) accumulator = Math.min(accumulator, world.dt);
    if (paused) { n = 0; accumulator = 0; }
    else if (tickOwed && n === 0) { n = 1; accumulator = 0; }
    frameStart(seconds);
    const run = allowed(n);
    if (run < n) accumulator = 0;
    runTicks(run);
    drawFrame(accumulator / world.dt, seconds);
    frameEnd(seconds);
  };

  /** Runs the parts' `prepareLevel` and preloads a level's assets, before it goes into the sim. */
  const prepare = async (id: string, onProgress?: (done: number, total: number) => void):
  Promise<{ group: AssetGroup; done: number }> => {
    const keys = levelAssets(id);
    // Progress counts what the parts prepare (generated results), then assets.
    let before = 0;
    for (const part of parts) {
      if (part.prepareLevel === undefined) continue;
      let total = 0;
      await part.prepareLevel(id, (done, n) => {
        total = n;
        onProgress?.(before + done, before + n + keys.length);
      });
      before += total;
    }
    const group = assets.group(`level:${id}`);
    await group.preload(keys, onProgress === undefined ? undefined : (done, n) => onProgress(before + done, before + n));
    return { group, done: before + keys.length };
  };

  /** Once a level is in the sim: frees the last level's assets, then loads the ones its entities need. */
  const swapLevel = async (id: string, group: AssetGroup, before: number,
    onProgress?: (done: number, total: number) => void): Promise<void> => {
    level = id;
    if (levelGroup !== group) levelGroup?.release();
    levelGroup = group;
    blender.clear();
    // Assets that depend on the entities the level made, such as varied generated models, come last.
    const later = entityAssets();
    if (later.length > 0) {
      await group.preload(later, onProgress === undefined ? undefined : (done, n) => onProgress(before + done, before + n));
    }
  };

  const ndc = new Vector3();
  const size = new Vector2();
  const engine: Engine = {
    sim, world, content, renderer, scene, canvas, camera, orthoCamera, cameras, assets, views, batches, palettes, debug,
    timings, recorder,
    get view() { return view; },
    get controls() { return controls; },
    get level() { return level; },
    get paused() { return paused; },
    set paused(value) { paused = value; },
    get stopAt() { return stopAt; },
    set stopAt(value) { stopAt = value; },
    get quality() { return qualityId; },
    get size() { return size.set(canvas.clientWidth, canvas.clientHeight); },

    pointerRay(x, y, out = new Ray()) {
      const w = Math.max(1, canvas.clientWidth), h = Math.max(1, canvas.clientHeight);
      ndc.set((x / w) * 2 - 1, 1 - (y / h) * 2, -1).unproject(view);
      out.origin.copy(ndc);
      ndc.set((x / w) * 2 - 1, 1 - (y / h) * 2, 1).unproject(view);
      out.direction.subVectors(ndc, out.origin).normalize();
      return out;
    },

    screenPoint(point, out = new Vector3()) {
      out.copy(point).project(view);
      return out.set((out.x + 1) / 2 * canvas.clientWidth, (1 - out.y) / 2 * canvas.clientHeight, out.z);
    },

    async loadLevel(given, onProgress) {
      const id = given ?? content.game.startLevel;
      if (id === null) throw new Error('loadLevel: no level id given, and game.kdl names no start-level');
      const { group, done } = await prepare(id, onProgress);
      simLoadLevel(world, id);
      await swapLevel(id, group, done, onProgress);
      recorder.mark();
      tickOwed = true;
      for (const part of parts) part.levelLoaded?.(id);
    },

    async restore(snapshot, restoreOptions) {
      const id = levelOf(snapshot);
      const prepared = id === '' ? undefined : await prepare(id);
      const report = sim.restore(snapshot, restoreOptions);
      views.dispose();
      if (prepared !== undefined) await swapLevel(id, prepared.group, prepared.done);
      else { level = ''; levelGroup?.release(); levelGroup = undefined; blender.clear(); }
      recorder.mark();
      // Physics builds the restored bodies in its next step, as for a new level.
      tickOwed = prepared !== undefined;
      for (const part of parts) part.restored?.();
      return report;
    },

    advance(ticks, alpha = 0) {
      frameStart(ticks * world.dt);
      // Pausing is read after frameStart, so a pause that a client part asks for there holds this frame's ticks too.
      runTicks(allowed(ticks));
      drawFrame(alpha, ticks * world.dt);
      frameEnd(ticks * world.dt);
    },

    setQuality(id) {
      quality = content.get(QualityKind, id);
      qualityId = id;
      applyQuality();
    },

    stats() {
      const info = renderer.info;
      return {
        views: views.count,
        assets: assets.stats().live,
        geometries: info.memory.geometries,
        textures: info.memory.textures,
        programs: info.programs?.length ?? 0,
        calls: info.render.calls,
        triangles: info.render.triangles,
        contextLosses: losses,
        localShadows,
        ...batches.stats(),
        palettes: palettes.size,
        standIns: standIns.size,
        tick: world.tick,
        buffer: [renderer.domElement.width, renderer.domElement.height],
      };
    },

    dispose() {
      disposed = true;
      cancelAnimationFrame(rafId);
      canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('webglcontextrestored', onRestored);
      for (const part of parts) part.dispose?.();
      views.dispose();
      batches.dispose();
      palettes.dispose();
      standIns.dispose();
      levelGroup?.release();
      environment.dispose();
      debug.dispose();
      assets.dispose();
      renderer.dispose();
    },
  };

  for (const p of plugins as ClientPlugin[]) {
    const part = p.client?.(engine);
    if (part === undefined) continue;
    parts.push(part);
    controls ??= part.controls;
  }
  applyQuality();
  if ((options.loop ?? 'auto') === 'auto') rafId = requestAnimationFrame(loop);
  return engine;
}

function makeCanvas(parent: HTMLElement): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.style.cssText = 'display: block; width: 100%; height: 100%';
  parent.appendChild(canvas);
  return canvas;
}
