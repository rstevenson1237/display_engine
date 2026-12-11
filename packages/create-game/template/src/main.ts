// The page: starts the engine with the game's plugins, boots the menus and reports to checks through a test hook.
//
// Address options: `?debug=1` shows the frame budget and the replay panel. `?loop=manual` stops the clock so a check
// steps the game itself through `__engineTest.step`; menus are then off unless `&menus=1`.

import { ENGINE_VERSION, Transform, type Entity } from 'display-engine/core';
import { findByName, type CompiledContent, reloadContent } from 'display-engine/content';
import { scenePlugin } from 'display-engine/scene';
import { budgetOverlay, replayPanel } from 'display-engine/debug';
import { createEngine, type ClientPlugin, type Engine } from 'display-engine/render';
import { inputPlugin } from 'display-engine/input';
import { CharacterBody, physicsPlugin } from 'display-engine/physics';
import { uiPlugin } from 'display-engine/ui';
import { artgenPlugin } from 'display-engine/artgen';
import { controlsPlugin } from './controls.ts';
import { content } from './content.gen.ts';
import { HEADLESS } from './headless.ts';
import { game, Walker } from './sim/game.ts';

/** What browser checks read (see CLAUDE.md, "Checks"). */
interface TestHook {
  ready: boolean;
  error?: string;
  info: Record<string, unknown>;
  step?(ticks: number, alpha?: number): void;
  warnings: string[];
}
const hook: TestHook = { ready: false, info: { engine: ENGINE_VERSION }, warnings: [] };
(globalThis as { __engineTest?: TestHook }).__engineTest = hook;

const params = new URLSearchParams(location.search);
const manual = params.get('loop') === 'manual';
const menus = params.get('menus') === null ? !manual : params.get('menus') === '1';

const input = inputPlugin();
const ui = uiPlugin({ input });
const controls = controlsPlugin(input);
const budgets = budgetOverlay();
const panel = replayPanel({ game: HEADLESS.id });

/** Puts the camera behind the player whenever a level load makes a new one, and fills the HUD. Reads the world only. */
let following: Entity = 0;
const follow: ClientPlugin = {
  name: 'follow',
  client: (engine: Engine) => ({
    frameStart() {
      const player = findByName(engine.world, 'player');
      if (player === following) return;
      following = player;
      if (player !== 0) controls.start();
    },
    frameEnd() {
      const walker = following === 0 ? undefined : engine.world.get(following, Walker);
      ui.values.set('distance', Math.floor(walker?.walked ?? 0));
    },
  }),
};

const r = (n: number): number => Math.round(n * 1000) / 1000;

function report(engine: Engine): void {
  const world = engine.world;
  const player = findByName(world, 'player');
  const at = player === 0 ? undefined : world.get(player, Transform)!.position;
  hook.info = {
    engine: ENGINE_VERSION,
    level: engine.level,
    tick: world.tick,
    paused: engine.paused,
    ui: { state: ui.state },
    player: at === undefined ? null : {
      at: [r(at.x), r(at.y), r(at.z)],
      grounded: world.get(player, CharacterBody)?.grounded ?? null,
      walked: r(world.get(player, Walker)?.walked ?? 0),
    },
    stats: engine.stats(),
    budget: budgets.state ?? null,
  };
}

async function start(): Promise<void> {
  if (manual) document.querySelector<HTMLElement>('#view')!.classList.add('fixed');
  const physics = await physicsPlugin();
  const engine = await createEngine({
    canvas: document.querySelector<HTMLElement>('#view')!,
    content,
    // Order matters: input before what reads it, values for the HUD before the ui.
    plugins: [scenePlugin, budgets, panel, physics, game, input, follow, controls, ui, artgenPlugin()],
    seed: HEADLESS.seed,
    loop: manual ? 'manual' : 'auto',
    assetBase: `${import.meta.env.BASE_URL}assets/`,
    warn: (m) => { hook.warnings.push(m); console.warn(m); },
  });

  if (menus) {
    await ui.boot();
  } else {
    await engine.loadLevel();
    await ui.play();
  }

  hook.step = (ticks, alpha = 0) => {
    engine.advance(ticks, alpha);
    report(engine);
  };
  // Saving a KDL file sends the new content to the running game.
  if (import.meta.hot) {
    import.meta.hot.on('display-engine:content', (data: CompiledContent) => {
      if (reloadContent(engine.sim, data).needsPageReload) location.reload();
    });
  }
  engine.advance(0);
  report(engine);
  if (!manual) setInterval(() => report(engine), 250);
  hook.ready = true;
}

start().catch((err: unknown) => {
  hook.error = err instanceof Error ? `${err.message}\n${err.stack ?? ''}` : String(err);
  console.error(err);
});
