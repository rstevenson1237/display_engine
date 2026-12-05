// createEngine: the browser host (docs/design/E3-render-and-art.md section 5, data contract 4.10). It owns a sim, turns
// real time into fixed ticks, and after each frame's ticks makes the three.js scene match the world through views.

import { PerspectiveCamera, Scene, WebGLRenderer, type Material, type Mesh } from 'three';
import { createSim, type Entity, type FrameStage, type Plugin, type Sim, type World } from '../core/index.ts';
import {
  loadLevel as simLoadLevel, LevelState, type ComponentsRecord, type Content, type PrefabRecord,
} from '../content/index.ts';
import { AssetStore, registerPlaceholder, type AssetGroup, type Loader } from '../assets/index.ts';
import { DisplayKind, QualityKind, RenderSettingsKind } from '../scene/index.ts';
import { Blender } from './blend.ts';
import { DebugLines } from './debug.ts';
import { bufferSize, type DisplaySettings, type QualitySettings } from './display.ts';
import { greyboxLoaders, shapeView } from './greybox.ts';
import { EnvironmentView, lightView, type ShadowSwitch } from './lights.ts';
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
  /** The camera. Phase E4 drives it with rigs; until then, move it yourself. */
  readonly camera: PerspectiveCamera;
  readonly assets: AssetStore;
  readonly views: ViewSet;
  readonly debug: DebugLines;
  /** The level now loaded, or "" for none. */
  readonly level: string;
  /** The quality preset now in use. */
  readonly quality: string;
  /** Milliseconds the last frame's ticks took, and the last frame's drawing. */
  readonly timings: { ticks: number; draw: number };
  /** Preloads a level's assets, then loads it in the sim and frees the last level's assets. */
  loadLevel(id: string, onProgress?: (done: number, total: number) => void): Promise<void>;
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
  if (display.internalHeight > 0) canvas.style.imageRendering = 'pixelated';
  const scene = new Scene();
  const camera = new PerspectiveCamera(70, 1, 0.05, 80);

  const assets = new AssetStore({ warn: warnSink });
  registerPlaceholder(assets);
  for (const [kind, loader] of Object.entries(greyboxLoaders())) assets.register(kind, loader);
  const env: AssetEnv = { base: options.assetBase ?? '/assets/', content };
  for (const p of plugins as ClientPlugin[]) {
    for (const [kind, loader] of Object.entries(p.assets?.(env) ?? {})) assets.register(kind, loader);
  }

  const shadows: ShadowSwitch = { shadows: false, shadowMapSize: 0 };
  const ctx: ViewContext = { world, content, assets, scene, warn: (key, message) => assets.warnOnce(key, message) };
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
  let losses = 0;
  let disposed = false;
  let rafId = 0;
  let last = -1;
  let accumulator = 0;
  const timings = { ticks: 0, draw: 0 };

  const resize = (force = false): void => {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!force && w === cssSize[0] && h === cssSize[1]) return;
    cssSize = [w, h];
    const size = bufferSize(w, h, globalThis.devicePixelRatio ?? 1, display, quality);
    renderer.setPixelRatio(size.ratio);
    renderer.setSize(size.width, size.height, false);
    camera.aspect = Math.max(1, w) / Math.max(1, h);
    camera.updateProjectionMatrix();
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
    camera.far = quality.drawDistance;
    camera.updateProjectionMatrix();
    environment.drawDistance = quality.drawDistance;
    resize(true);
  };

  const onLost = (): void => { lost = true; losses += 1; };
  const onRestored = (): void => { lost = false; };
  canvas.addEventListener('webglcontextlost', onLost);
  canvas.addEventListener('webglcontextrestored', onRestored);

  /** Every asset key the level's spawns, and the spawns in its rules, will need. */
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
    if (n > 0) followLevel();
    timings.ticks = performance.now() - start;
  };

  const stage = (name: FrameStage, dt: number): void => sim.runFrameStage(name, dt);

  const drawFrame = (alpha: number, frameDt: number): void => {
    const start = performance.now();
    resize();
    stage('input', frameDt);
    stage('update', frameDt);
    stage('camera', frameDt);
    camera.updateMatrixWorld();
    const frame: FrameInfo = { tick: world.tick, alpha, dt: world.dt, camera };
    environment.update(content, level, shadows, camera);
    world.locked('drawing', () => {
      views.sync(frame, (e: Entity, root) => blender.place(world, e, root, alpha));
    });
    blender.prune((e) => views.rootOf(e) !== undefined);
    stage('sync', frameDt);
    stage('render', frameDt);
    debug.flush();
    if (!lost) renderer.render(scene, camera);
    debug.clear();
    stage('ui', frameDt);
    timings.draw = performance.now() - start;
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
    runTicks(n);
    drawFrame(accumulator / world.dt, seconds);
  };

  const engine: Engine = {
    sim, world, content, renderer, scene, canvas, camera, assets, views, debug, timings,
    get level() { return level; },
    get quality() { return qualityId; },

    async loadLevel(id, onProgress) {
      const group = assets.group(`level:${id}`);
      await group.preload(levelAssets(id), onProgress);
      simLoadLevel(world, id);
      level = id;
      levelGroup?.release();
      levelGroup = group;
      blender.clear();
    },

    advance(ticks, alpha = 0) {
      runTicks(ticks);
      drawFrame(alpha, ticks * world.dt);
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
        tick: world.tick,
        buffer: [renderer.domElement.width, renderer.domElement.height],
      };
    },

    dispose() {
      disposed = true;
      cancelAnimationFrame(rafId);
      canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('webglcontextrestored', onRestored);
      views.dispose();
      levelGroup?.release();
      environment.dispose();
      debug.dispose();
      assets.dispose();
      renderer.dispose();
    },
  };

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
