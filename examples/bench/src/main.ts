// The benchmark page (docs/design/E16-effects-and-performance.md section 4). It draws each scene in content/bench.kdl
// at each of its qualities on the browser's own frame loop, then prints the frame times as text to copy back into
// docs/metrics/. Checks run it with `?loop=manual` and step it through the hook, or with `?auto=1&frames=…` to run the
// whole bench quickly and read the text from the hook.

import { type Material, type Mesh, type Texture } from 'three';
import { ENGINE_VERSION, Transform, type Entity } from 'display-engine/core';
import { findByName } from 'display-engine/content';
import { scenePlugin } from 'display-engine/scene';
import { createEngine, type Engine } from 'display-engine/render';
import { artgenPlugin, type ModelView } from 'display-engine/artgen';
import { effectsPlugin } from 'display-engine/effects';
import { budgetOverlay } from 'display-engine/debug';
import { content } from './content.gen.ts';
import { bench, BenchSceneKind, BenchSettingsKind } from './sim/bench.ts';

interface Row {
  scene: string;
  quality: string;
  frame: [number, number, number];
  cpu: number;
  gpu: number | null;
  calls: number;
  triangles: number;
}

interface TestHook {
  ready: boolean;
  error?: string;
  info: Record<string, unknown>;
  step?(ticks: number, alpha?: number): void;
  loadLevel?(id: string): Promise<void>;
  quality?(id: string): void;
  warnings?: string[];
}
const hook: TestHook = { ready: false, info: { engine: ENGINE_VERSION }, warnings: [] };
(globalThis as { __engineTest?: TestHook }).__engineTest = hook;

const params = new URLSearchParams(location.search);
const manual = params.get('loop') === 'manual';
const settings = content.get(BenchSettingsKind, 'default');
const frames = Number(params.get('frames') ?? settings.frames);
const warmup = Number(params.get('warmup') ?? settings.warmup);

const art = artgenPlugin();
const effects = effectsPlugin();
const budgets = budgetOverlay();

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

/** Puts the camera where the level's "eye" stands. */
function placeEye(engine: Engine): void {
  const eye: Entity = findByName(engine.world, 'eye');
  const t = eye === 0 ? undefined : engine.world.get(eye, Transform);
  if (t === undefined) return;
  engine.camera.position.copy(t.position);
  engine.camera.quaternion.copy(t.rotation);
}

function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]!;
}

type TimerExt = { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number };

/** Times the graphics card's work for a frame, where the browser offers it. */
class GpuTimer {
  readonly #gl: WebGL2RenderingContext;
  readonly #ext: TimerExt | null;
  readonly #pending: WebGLQuery[] = [];
  readonly results: number[] = [];

  constructor(gl: WebGL2RenderingContext) {
    this.#gl = gl;
    this.#ext = gl.getExtension('EXT_disjoint_timer_query_webgl2') as TimerExt | null;
  }

  get available(): boolean {
    return this.#ext !== null;
  }

  begin(): WebGLQuery | null {
    if (this.#ext === null) return null;
    const q = this.#gl.createQuery();
    this.#gl.beginQuery(this.#ext.TIME_ELAPSED_EXT, q);
    return q;
  }

  end(q: WebGLQuery | null): void {
    if (q === null || this.#ext === null) return;
    this.#gl.endQuery(this.#ext.TIME_ELAPSED_EXT);
    this.#pending.push(q);
  }

  /** Collects the results that are ready. */
  poll(): void {
    const gl = this.#gl;
    while (this.#pending.length > 0) {
      const q = this.#pending[0]!;
      if (!gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) break;
      this.#pending.shift();
      const disjoint = this.#ext !== null && gl.getParameter(this.#ext.GPU_DISJOINT_EXT) as boolean;
      if (!disjoint) this.results.push((gl.getQueryParameter(q, gl.QUERY_RESULT) as number) / 1e6);
      gl.deleteQuery(q);
    }
  }

  reset(): void {
    this.poll();
    this.results.length = 0;
  }
}

/** Draws one scene at one quality on animation frames and measures it. */
async function measure(engine: Engine, gpu: GpuTimer, scene: string, quality: string): Promise<Row> {
  engine.setQuality(quality);
  const intervals: number[] = [];
  const cpu: number[] = [];
  let calls = 0;
  let triangles = 0;
  gpu.reset();
  await new Promise<void>((resolve) => {
    let n = 0;
    let last = -1;
    let owed = 0;
    const frame = (now: number): void => {
      const seconds = last < 0 ? 0 : Math.min(0.25, (now - last) / 1000);
      if (last >= 0 && n > warmup) intervals.push(now - last);
      last = now;
      owed += seconds;
      let ticks = 0;
      while (owed >= engine.world.dt && ticks < 5) { owed -= engine.world.dt; ticks++; }
      placeEye(engine);
      const start = performance.now();
      const q = n > warmup ? gpu.begin() : null;
      engine.advance(ticks, owed / engine.world.dt);
      gpu.end(q);
      if (n > warmup) cpu.push(performance.now() - start);
      gpu.poll();
      const s = engine.stats();
      calls = s.calls;
      triangles = s.triangles;
      n++;
      if (n > warmup + frames) resolve();
      else requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
  // Results arrive a frame or two late.
  for (let i = 0; i < 4; i++) await new Promise((r) => requestAnimationFrame(r));
  gpu.poll();
  intervals.sort((a, b) => a - b);
  cpu.sort((a, b) => a - b);
  const g = [...gpu.results].sort((a, b) => a - b);
  return {
    scene, quality, calls, triangles,
    frame: [quantile(intervals, 0.5), quantile(intervals, 0.95), quantile(intervals, 0.99)],
    cpu: quantile(cpu, 0.5),
    gpu: g.length === 0 ? null : quantile(g, 0.5),
  };
}

function graphicsName(engine: Engine): string {
  const gl = engine.renderer.getContext();
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const name = info === null ? gl.getParameter(gl.RENDERER) : gl.getParameter(info.UNMASKED_RENDERER_WEBGL);
  return String(name);
}

/** The results as one block of text. */
function report(engine: Engine, rows: Row[], gpu: GpuTimer): string {
  const f = (n: number): string => n.toFixed(1).padStart(6);
  const notes = content.ids(BenchSceneKind).map((id) => content.get(BenchSceneKind, id))
    .sort((a, b) => a.order - b.order).map((s) => `  ${s.level.padEnd(16)} ${s.note}`);
  const lines = [
    `display-engine benchmark (E16), ${new Date().toISOString().slice(0, 10)}`,
    `browser:  ${navigator.userAgent}`,
    `graphics: ${graphicsName(engine)}`,
    `canvas:   ${engine.canvas.clientWidth}x${engine.canvas.clientHeight} css px, pixel ratio ${devicePixelRatio},`
      + ` frames timed ${frames} after ${warmup}`,
    'scenes:',
    ...notes,
    '',
    `${'scene'.padEnd(16)} ${'quality'.padEnd(16)}  frame ms p50    p95    p99   cpu p50  gpu p50   calls  triangles`,
    ...rows.map((r) => `${r.scene.padEnd(16)} ${r.quality.padEnd(16)}  ${f(r.frame[0])} ${f(r.frame[1])} ${f(r.frame[2])}`
      + `    ${f(r.cpu)}   ${r.gpu === null ? '     -' : f(r.gpu)}  ${String(r.calls).padStart(6)}  ${String(r.triangles).padStart(9)}`),
  ];
  if (!gpu.available) lines.push('', 'gpu: this browser does not offer EXT_disjoint_timer_query_webgl2, so no graphics card times.');
  lines.push('', 'Frame times are between animation frames, so a display\'s refresh rate is their floor (16.7 ms at 60 Hz).');
  return lines.join('\n');
}

/**
 * The textures the scene's materials draw from: the art, not the per-copy bone textures of skinned models or shadow
 * maps. "One texture set per unit type" is counted here.
 */
function materialTextures(engine: Engine): number {
  const seen = new Set<Texture>();
  engine.scene.traverse((o) => {
    const m = (o as Mesh).material as Material | Material[] | undefined;
    for (const mat of Array.isArray(m) ? m : m === undefined ? [] : [m]) {
      for (const v of Object.values(mat)) if ((v as Texture | null)?.isTexture === true) seen.add(v as Texture);
    }
  });
  return seen.size;
}

function info(engine: Engine, extra: Record<string, unknown> = {}): void {
  const models = engine.views.types.length === 0 ? [] : [...engine.views.entities]
    .map((e) => engine.views.viewOf(e, 'art-model') as ModelView | undefined)
    .filter((v): v is ModelView => v !== undefined);
  hook.info = {
    ...hook.info,
    engine: ENGINE_VERSION,
    level: engine.level,
    quality: engine.quality,
    tick: engine.world.tick,
    stats: engine.stats(),
    materialTextures: materialTextures(engine),
    budget: budgets.state ?? null,
    effects: effects.stats(),
    models: { count: models.length, drawn: models.filter((m) => m.drawn).length, far: models.filter((m) => m.far).length },
    ...extra,
  };
}

async function start(): Promise<void> {
  const view = $('view');
  if (manual) {
    view.classList.add('fixed');
    $('panel').style.display = 'none';
  }
  const engine = await createEngine({
    canvas: view,
    content,
    plugins: [scenePlugin, bench, art, effects, budgets],
    seed: 1,
    loop: 'manual',
    assetBase: `${import.meta.env.BASE_URL}assets/`,
    warn: (m) => { hook.warnings!.push(m); console.warn(m); },
  });
  const gpu = new GpuTimer(engine.renderer.getContext() as WebGL2RenderingContext);
  await engine.loadLevel(params.get('level') ?? undefined);
  placeEye(engine);
  engine.advance(0);

  hook.step = (ticks, alpha = 0) => {
    placeEye(engine);
    engine.advance(ticks, alpha);
    info(engine);
  };
  hook.loadLevel = async (id) => {
    await engine.loadLevel(id);
    placeEye(engine);
    engine.advance(0);
    info(engine);
  };
  hook.quality = (id) => { engine.setQuality(id); };

  const scenes = content.ids(BenchSceneKind).map((id) => content.get(BenchSceneKind, id)).sort((a, b) => a.order - b.order);
  const status = $('status'), results = $<HTMLPreElement>('results');
  const runButton = $<HTMLButtonElement>('run'), copyButton = $<HTMLButtonElement>('copy');
  let text = '';
  const run = async (): Promise<void> => {
    runButton.disabled = true;
    const rows: Row[] = [];
    for (const s of scenes) {
      status.textContent = `Loading ${s.level}…`;
      await engine.loadLevel(s.level);
      for (const q of s.qualities) {
        status.textContent = `Drawing ${s.level} at ${q}…`;
        rows.push(await measure(engine, gpu, s.level, q));
        results.textContent = report(engine, rows, gpu);
      }
    }
    engine.setQuality('medium');
    text = report(engine, rows, gpu);
    results.textContent = text;
    status.textContent = 'Done. Copy the results into docs/metrics/.';
    runButton.disabled = false;
    copyButton.disabled = false;
    info(engine, { bench: { done: true, text, rows } });
  };
  runButton.addEventListener('click', () => { void run(); });
  copyButton.addEventListener('click', () => { void navigator.clipboard.writeText(text); });
  status.textContent = `Ready: ${scenes.length} scenes. Close other tabs, then run.`;
  runButton.disabled = false;

  info(engine, { bench: { done: false, text: '', rows: [] } });
  hook.ready = true;
  if (params.get('auto') === '1') await run();
}

start().catch((err: unknown) => {
  hook.error = err instanceof Error ? `${err.message}\n${err.stack ?? ''}` : String(err);
  console.error(err);
});
