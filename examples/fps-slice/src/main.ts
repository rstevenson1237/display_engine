// The first-person slice (docs/design/E6-greybox-slices.md): walk the range, aim with the mouse, shoot every target.
// Browser checks drive it in manual mode through the test hook, which steps ticks and reports state; the play itself
// comes only from keys and the mouse.

import { ENGINE_VERSION, Transform } from 'display-engine/core';
import { findByName, type CompiledContent, reloadContent } from 'display-engine/content';
import { scenePlugin } from 'display-engine/scene';
import { saveSlots } from 'display-engine/save';
import { budgetOverlay, replayPanel, saveCheckHooks } from 'display-engine/debug';
import { createEngine, type Engine } from 'display-engine/render';
import { inputPlugin } from 'display-engine/input';
import { physicsOf, physicsPlugin } from 'display-engine/physics';
import { controlsPlugin } from './controls.ts';
import { content } from './content.gen.ts';
import { HEADLESS } from './headless.ts';
import { Cleared, game, Shooter, Shot, Target } from './sim/game.ts';

interface TestHook {
  ready: boolean;
  error?: string;
  info: Record<string, unknown>;
  step?(ticks: number, alpha?: number): void;
  warnings?: string[];
}
const hook: TestHook = { ready: false, info: { engine: ENGINE_VERSION }, warnings: [] };
(globalThis as { __engineTest?: TestHook }).__engineTest = hook;

const manual = new URLSearchParams(location.search).get('loop') === 'manual';
const input = inputPlugin();
const saves = saveSlots({ game: HEADLESS.id });
const panel = replayPanel({ game: HEADLESS.id });
/** What a frame may cost (E16): `?debug=1` shows it; checks read it from the hook. */
const budgets = budgetOverlay();

const controls = controlsPlugin(input);
const r = (n: number): number => Math.round(n * 1000) / 1000;
const xyz = (v: { x: number; y: number; z: number }): number[] => [r(v.x), r(v.y), r(v.z)];

let hits = 0;
let lastShot: number[] | null = null;
let cleared: number | null = null;

function report(engine: Engine): void {
  const world = engine.world;
  const player = findByName(world, 'player');
  const targets = world.query(Target, Transform).entities().map((e) => ({
    at: xyz(world.get(e, Transform)!.position), down: world.get(e, Target)!.down,
  }));
  hook.info = {
    engine: ENGINE_VERSION,
    level: engine.level,
    tick: world.tick,
    player: player === 0 ? null : xyz(world.get(player, Transform)!.position),
    eye: player === 0 ? null : world.get(player, Shooter)!.eyeHeight,
    yaw: r(engine.cameras.yaw),
    pitch: r(engine.cameras.pitch),
    camera: xyz(engine.view.position),
    targets,
    shots: player === 0 ? 0 : world.get(player, Shooter)!.shots,
    hits,
    lastShot,
    cleared,
    beacon: findByName(world, 'beacon') !== 0,
    bodies: physicsOf(world).bodies,
    stats: engine.stats(),
    budget: budgets.state ?? null,
  };
}

async function start(): Promise<void> {
  const physics = await physicsPlugin();
  const engine = await createEngine({
    canvas: document.querySelector<HTMLElement>('#view')!,
    content,
    plugins: [scenePlugin, budgets, saves, panel, physics, game, input, controls],
    seed: HEADLESS.seed,
    loop: manual ? 'manual' : 'auto',
    warn: (m) => { hook.warnings!.push(m); console.warn(m); },
  });
  await engine.loadLevel();
  controls.start();
  engine.sim.on(Shot, (e) => { lastShot = xyz(e.point); if (e.target !== 0) hits++; });
  engine.sim.on(Cleared, (e) => { cleared = e.shots; });

  hook.step = (ticks, alpha = 0) => {
    engine.advance(ticks, alpha);
    report(engine);
  };
  Object.assign(hook, saveCheckHooks(engine, saves, panel));
  if (import.meta.hot) {
    import.meta.hot.on('display-engine:content', (data: CompiledContent) => {
      if (reloadContent(engine.sim, data).needsPageReload) location.reload();
    });
  }
  engine.advance(0);
  report(engine);
  if (!manual) setInterval(() => report(engine), 500);
  hook.ready = true;
}

start().catch((err: unknown) => {
  hook.error = err instanceof Error ? `${err.message}\n${err.stack ?? ''}` : String(err);
  console.error(err);
});
