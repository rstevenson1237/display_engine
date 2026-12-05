// The sandbox (docs/design/E3-render-and-art.md section 9): greybox shapes, a textured room, the artgen warden walking
// its patrol and the ghoul sprite, drawn by the engine from KDL content. Browser checks drive it in manual mode through
// the test hook, so every picture comes from a fixed number of ticks and no clock.

import { Vector3 } from 'three';
import { ENGINE_VERSION, Transform } from 'display-engine/core';
import { findByName, type CompiledContent, reloadContent } from 'display-engine/content';
import { scenePlugin } from 'display-engine/scene';
import { createEngine, type Engine } from 'display-engine/render';
import { artgenPlugin, type ModelView, type SpriteView } from 'display-engine/artgen';
import { content } from './content.gen.ts';
import { game, Orbit, Patrol, Stress } from './sim/game.ts';

interface TestHook {
  ready: boolean;
  error?: string;
  info: Record<string, unknown>;
  step?(ticks: number, alpha?: number): void;
  orbit?(degrees: number): void;
  loadLevel?(id: string): Promise<void>;
  loseContext?(): void;
  restoreContext?(): Promise<void>;
  warnings?: string[];
}
const hook: TestHook = { ready: false, info: { engine: ENGINE_VERSION }, warnings: [] };
(globalThis as { __engineTest?: TestHook }).__engineTest = hook;

const params = new URLSearchParams(location.search);
const manual = params.get('loop') === 'manual';
const movers = Number(params.get('movers') ?? 0);

function placeCamera(engine: Engine, extra: number): void {
  const o = content.get(Orbit, 'default');
  const a = o.angle + extra;
  engine.camera.fov = o.fov;
  engine.camera.position.set(Math.sin(a) * o.radius, o.height, Math.cos(a) * o.radius);
  engine.camera.lookAt(0, o.targetHeight, 0);
  engine.camera.updateProjectionMatrix();
}

function addMovers(engine: Engine, count: number): void {
  const s = content.get(Stress, 'default');
  const world = engine.world;
  for (let i = 0; i < count; i++) {
    const at = new Vector3((i % s.perRow) * s.spacing - (s.perRow * s.spacing) / 2, 0,
      -Math.floor(i / s.perRow) * s.spacing - 4);
    const e = world.instantiate(s.prefab, Transform.with({ position: at.clone() }));
    const patrol = world.get(e, Patrol);
    if (patrol !== undefined) patrol.points = patrol.points.map((p) => p.clone().add(at));
  }
}

function report(engine: Engine): void {
  const world = engine.world;
  const warden = findByName(world, 'warden');
  const ghoul = findByName(world, 'ghoul');
  const model = engine.views.viewOf(warden, 'art-model') as ModelView | undefined;
  const sprite = engine.views.viewOf(ghoul, 'art-sprite') as SpriteView | undefined;
  const at = world.get(warden, Transform)?.position;
  const gl = engine.renderer.getContext();
  hook.info = {
    engine: ENGINE_VERSION,
    webgl2: gl instanceof WebGL2RenderingContext,
    level: engine.level,
    stats: engine.stats(),
    timings: engine.timings,
    warden: model === undefined ? null : {
      clip: model.clip, lod: model.lod, at: at ? [at.x, at.y, at.z] : null,
      next: world.get(warden, Patrol)?.next ?? null,
    },
    ghoul: sprite === undefined ? null : { facing: sprite.facing },
  };
}

async function start(): Promise<void> {
  const engine = await createEngine({
    canvas: document.querySelector<HTMLElement>('#view')!,
    content,
    plugins: [scenePlugin, game, artgenPlugin()],
    seed: 1,
    loop: manual ? 'manual' : 'auto',
    assetBase: `${import.meta.env.BASE_URL}assets/`,
    warn: (m) => { hook.warnings!.push(m); console.warn(m); },
  });
  let orbit = 0;
  placeCamera(engine, orbit);
  await engine.loadLevel(params.get('level') ?? content.game.startLevel ?? 'sandbox');
  if (movers > 0) addMovers(engine, movers);

  hook.step = (ticks, alpha = 0) => {
    placeCamera(engine, orbit);
    engine.advance(ticks, alpha);
    report(engine);
  };
  hook.orbit = (degrees) => { orbit = (degrees * Math.PI) / 180; };
  hook.loadLevel = async (id) => {
    await engine.loadLevel(id);
    engine.advance(0);
    report(engine);
  };
  const lose = () => engine.renderer.getContext().getExtension('WEBGL_lose_context');
  const loseExt = lose();
  hook.loseContext = () => { loseExt?.loseContext(); };
  hook.restoreContext = () => new Promise((resolve) => {
    engine.canvas.addEventListener('webglcontextrestored', () => resolve(), { once: true });
    loseExt?.restoreContext();
  });

  if (import.meta.hot) {
    import.meta.hot.on('display-engine:content', (data: CompiledContent) => {
      if (reloadContent(engine.sim, data).needsPageReload) location.reload();
    });
  }
  // The first frame: assets are preloaded, so it shows everything.
  engine.advance(0);
  report(engine);
  if (!manual) setInterval(() => report(engine), 500);
  hook.ready = true;
}

start().catch((err: unknown) => {
  hook.error = err instanceof Error ? `${err.message}\n${err.stack ?? ''}` : String(err);
  console.error(err);
});
