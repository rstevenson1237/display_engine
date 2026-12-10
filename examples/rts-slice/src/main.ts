// The strategy slice (docs/design/E6-greybox-slices.md): pan the camera to the soldiers, drag a box round all twenty
// and order them to the marker. Browser checks drive it in manual mode through the test hook, which steps ticks and
// reports state; the play itself comes only from keys and the mouse.

import { ENGINE_VERSION, Transform } from 'display-engine/core';
import { findByName, type CompiledContent, reloadContent } from 'display-engine/content';
import { scenePlugin } from 'display-engine/scene';
import { saveSlots } from 'display-engine/save';
import { budgetOverlay, replayPanel, saveCheckHooks } from 'display-engine/debug';
import { createEngine, type ClientPlugin, type Engine } from 'display-engine/render';
import { inputPlugin } from 'display-engine/input';
import { controlsPlugin } from './controls.ts';
import { content } from './content.gen.ts';
import { HEADLESS } from './headless.ts';
import { selectionRing } from './rings.ts';
import { Arrived, game, OrderState, Selected, Unit } from './sim/game.ts';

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

const controls = controlsPlugin(input, document.querySelector<HTMLElement>('#box')!);
const views: ClientPlugin = { name: 'rts-views', views: [selectionRing] };
const r = (n: number): number => Math.round(n * 1000) / 1000;

let arrived: number | null = null;

function report(engine: Engine): void {
  const world = engine.world;
  const marker = findByName(world, 'marker');
  const screen = (e: number): number[] | null => {
    const root = engine.views.rootOf(e);
    if (root === undefined) return null;
    const p = engine.screenPoint(root.position);
    return [r(p.x), r(p.y)];
  };
  const units = world.query(Unit, Transform).entities();
  hook.info = {
    engine: ENGINE_VERSION,
    level: engine.level,
    tick: world.tick,
    focus: engine.cameras.state ? [r(engine.cameras.state.focus.x), r(engine.cameras.state.focus.z)] : null,
    units: units.map((e) => {
      const p = world.get(e, Transform)!.position;
      return { at: [r(p.x), r(p.z)], screen: screen(e), selected: world.has(e, Selected), moving: world.get(e, Unit)!.moving };
    }),
    marker: marker === 0 ? null : { at: [r(world.get(marker, Transform)!.position.x), r(world.get(marker, Transform)!.position.z)], screen: screen(marker) },
    order: { ...world.resource(OrderState) },
    arrived,
    rings: [...engine.views.entities].filter((e) => engine.views.viewOf(e, 'selection-ring') !== undefined).length,
    pointer: input.pointer,
    stats: engine.stats(),
    budget: budgets.state ?? null,
  };
}

async function start(): Promise<void> {
  const engine = await createEngine({
    canvas: document.querySelector<HTMLElement>('#view')!,
    content,
    plugins: [scenePlugin, budgets, saves, panel, game, views, input, controls],
    seed: HEADLESS.seed,
    loop: manual ? 'manual' : 'auto',
    warn: (m) => { hook.warnings!.push(m); console.warn(m); },
  });
  await engine.loadLevel();
  controls.start();
  engine.sim.on(Arrived, (e) => { arrived = e.units; });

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
