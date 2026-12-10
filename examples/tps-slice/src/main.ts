// The third-person slice (docs/design/E6-greybox-slices.md): run the course round its obstacles under the orbit
// camera, crossing four pads in order. Browser checks drive it in manual mode through the test hook, which steps
// ticks and reports state; the play itself comes only from keys and the mouse.

import { ENGINE_VERSION, Transform } from 'display-engine/core';
import { findByName, type CompiledContent, reloadContent } from 'display-engine/content';
import { scenePlugin } from 'display-engine/scene';
import { saveSlots } from 'display-engine/save';
import { budgetOverlay, replayPanel, saveCheckHooks } from 'display-engine/debug';
import { createEngine, type Engine } from 'display-engine/render';
import { inputPlugin } from 'display-engine/input';
import { CharacterBody, physicsOf, physicsPlugin } from 'display-engine/physics';
import { controlsPlugin } from './controls.ts';
import { content } from './content.gen.ts';
import { HEADLESS } from './headless.ts';
import { CheckpointPassed, Course, Finished, game } from './sim/game.ts';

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

const passed: number[] = [];
let finished: number | null = null;

function report(engine: Engine): void {
  const world = engine.world;
  const player = findByName(world, 'player');
  const body = player === 0 ? undefined : world.get(player, CharacterBody);
  const state = engine.cameras.state as { arm?: number; distance?: number } | undefined;
  hook.info = {
    engine: ENGINE_VERSION,
    level: engine.level,
    tick: world.tick,
    player: player === 0 ? null : xyz(world.get(player, Transform)!.position),
    grounded: body?.grounded ?? null,
    yaw: r(engine.cameras.yaw),
    camera: xyz(engine.view.position),
    arm: state?.arm === undefined ? null : r(state.arm),
    next: world.resource(Course).next,
    passed: [...passed],
    finished,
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
  engine.sim.on(CheckpointPassed, (e) => { passed.push(e.order); });
  engine.sim.on(Finished, (e) => { finished = e.tick; });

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
