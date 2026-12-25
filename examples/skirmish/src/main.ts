// The skirmish (docs/design/E14-strategy-kit.md section 5): a small strategy game on kit-common and the strategy module that
// strategy.ts names. People get
// the main menu, which offers three scenarios, each with its briefing; browser checks run it in manual mode through the
// test hook, which steps ticks and reports state. `?level=` picks a level (`skirmish`, `battle`, `drill`) and, with
// menus, opens its briefing. The play itself comes only from the mouse and keys.

import { Vector3 } from 'three';
import { ENGINE_VERSION, Transform, type Entity, type World } from 'display-engine/core';
import { type CompiledContent, LevelLoaded, reloadContent } from 'display-engine/content';
import { scenePlugin } from 'display-engine/scene';
import { saveSlots } from 'display-engine/save';
import { budgetOverlay, replayPanel, saveCheckHooks } from 'display-engine/debug';
import { effectsPlugin } from 'display-engine/effects';
import { createEngine, type ClientPlugin, type Engine } from 'display-engine/render';
import { inputPlugin } from 'display-engine/input';
import { physicsPlugin } from 'display-engine/physics';
import { navPlugin } from 'display-engine/nav';
import { aiPlugin } from 'display-engine/ai';
import { ScreenKind, uiPlugin } from 'display-engine/ui';
import { audioPlugin } from 'display-engine/audio';
import { procgenPlugin } from 'display-engine/procgen';
import { alive, Health, kitCommon, Team } from 'display-engine/kit-common';
import { MatchOver } from 'display-engine/contracts/strategy';
import { heightAt } from 'display-engine/procgen/gen';
import { content } from './content.gen.ts';
import { HEADLESS, replayHash, SEED } from './headless.ts';
import { opponent, strategy } from './strategy.ts';
import { strategyView } from './strategy-view.ts';

interface TestHook {
  ready: boolean;
  error?: string;
  info: Record<string, unknown>;
  step?(ticks: number, alpha?: number): void;
  /** CSS pixels on the canvas for a ground point, or null when it is off screen. */
  screenOf?(x: number, z: number): { x: number; y: number } | null;
  /** CSS pixels on the page for a point of the map on the minimap. */
  minimapOf?(x: number, z: number): { x: number; y: number } | null;
  /** Where a building of `type` would stand near (x, z), or null. */
  placeNear?(type: string, x: number, z: number): { x: number; z: number } | null;
  recording?(): { tick: number; hash: string; records: unknown };
  replay?(): Promise<string>;
  warnings?: string[];
}
const hook: TestHook = { ready: false, info: { engine: ENGINE_VERSION }, warnings: [] };
(globalThis as { __engineTest?: TestHook }).__engineTest = hook;

const params = new URLSearchParams(location.search);
/** What a frame may cost (E16): `?debug=1` shows it; checks read it from the hook. */
const budgets = budgetOverlay();
/** Muzzle flashes, sparks and flickers (E16). */
const effects = effectsPlugin({ sees: (_world, e) => controls.shown(e) });
const manual = params.get('loop') === 'manual';
const menus = params.get('menus') === null ? !manual : params.get('menus') === '1';
const level = params.get('level') ?? content.game.startLevel!;

const input = inputPlugin();
const saves = saveSlots({ game: HEADLESS.id });
const panel = replayPanel({ game: HEADLESS.id });
const ui = uiPlugin({ input, saves });
const controls = strategyView.controls(input);
// The other side's units are heard only where the player can see them.
const procgen = procgenPlugin();
const audio = audioPlugin({ ui, procgen, hears: (_world, e) => controls.shown(e) });
const overlay = strategyView.overlay(controls);
const fog = strategyView.fog(controls);
const minimap = strategyView.minimap(ui, controls);
const hud = strategyView.hud(ui, controls);

/** Starts the controls on each newly loaded level, once its first tick has run. */
let fresh = true;
const follow: ClientPlugin = {
  name: 'skirmish-follow',
  client: (engine: Engine) => {
    const stop = engine.sim.on(LevelLoaded, () => { fresh = true; });
    return {
      frameStart() {
        if (!fresh || engine.world.query(strategy.Side).size === 0) return;
        fresh = false;
        controls.start();
      },
      dispose: stop,
    };
  },
};

/**
 * The HUD's objective: the level's `objective-<level>` text. The drill teaches in three steps that move on as the
 * player gets there (`objective-drill-<step>`): workers on the crystal, a finished barracks, then the outpost. It only
 * reads the world.
 */
let drillStep = 1;
const objective: ClientPlugin = {
  name: 'skirmish-objective',
  client: (engine: Engine) => {
    const stop = engine.sim.on(LevelLoaded, () => { drillStep = 1; });
    return {
      frameEnd() {
        const world = engine.world;
        const team = controls.team;
        let id = `objective-${engine.level}`;
        if (engine.level === 'drill' && team !== '') {
          const ours = (e: Entity): boolean => alive(world, e) && sideOf(world, e) === team;
          const gathering = world.query(strategy.Unit).entities().some((e) => ours(e) && strategy.unit(world, e)!.doing === 'gather');
          const barracks = world.query(strategy.Building).entities().some((e) => ours(e) && typeOf(world, e) === 'barracks' && strategy.building(world, e)!.done);
          if (drillStep === 1 && gathering) drillStep = 2;
          if (drillStep <= 2 && barracks) drillStep = 3;
          id = `objective-drill-${drillStep}`;
        }
        const text = engine.content.text(id);
        ui.values.set('objective', text === id ? '' : text);
      },
      restored() { drillStep = 1; },
      dispose: stop,
    };
  },
};

/** The `rts-type` of a building. */
const typeOf = (world: World, e: Entity): string => (world.get(e, strategy.Building) as { type: string }).type;
const sideOf = (world: World, e: Entity): string => world.get(e, Team)?.name ?? '';
const r = (n: number): number => Math.round(n * 1000) / 1000;
let matchOver: string | null = null;

function report(engine: Engine): void {
  const world = engine.world;
  const at = new Vector3();
  const screen = (e: Entity, lift = 0): number[] | null => {
    const root = engine.views.rootOf(e)?.position ?? world.get(e, Transform)?.position;
    if (root === undefined) return null;
    at.copy(root).y += lift;
    const p = engine.screenPoint(at);
    return p.z < -1 || p.z > 1 ? null : [r(p.x), r(p.y)];
  };
  const team = controls.team;
  const units = world.query(strategy.Unit, Transform).entities().filter((e) => alive(world, e)).map((e) => {
    const u = strategy.unit(world, e)!;
    const { type, height } = world.get(e, strategy.Unit) as { type: string; height: number };
    const p = world.get(e, Transform)!.position;
    return {
      entity: e, type, team: sideOf(world, e), at: [r(p.x), r(p.z)], screen: screen(e, height / 2),
      hp: world.get(e, Health)?.hp ?? 0, busy: u.doing, orders: u.orders,
      shown: controls.shown(e),
    };
  });
  const buildings = world.query(strategy.Building, Transform).entities().filter((e) => alive(world, e)).map((e) => {
    const b = strategy.building(world, e)!;
    const p = world.get(e, Transform)!.position;
    return {
      entity: e, type: typeOf(world, e), team: sideOf(world, e), at: [r(p.x), r(p.z)], screen: screen(e, 1), done: b.done,
      progress: r(b.progress), queue: [...b.queue], hp: world.get(e, Health)?.hp ?? 0,
      shown: controls.shown(e),
    };
  });
  const focus = engine.cameras.state?.focus;
  hook.info = {
    engine: ENGINE_VERSION,
    level: engine.level,
    tick: world.tick,
    paused: engine.paused,
    team,
    stock: team === '' ? 0 : strategy.stock(world, team, 'crystal'),
    selection: [...controls.selection],
    groups: Object.fromEntries([...controls.groups].map(([k, v]) => [k, [...v]])),
    mode: controls.mode,
    ghost: controls.ghost,
    hover: controls.hover,
    units,
    buildings,
    match: strategy.match(world),
    matchOver,
    camera: { focus: focus === undefined ? null : [r(focus.x), r(focus.z)], active: engine.cameras.active },
    overlay: overlay.stats(),
    fog: fog.stats(),
    minimap: { draws: minimap.draws },
    card: hud.card(),
    hud: ui.values.all(),
    hudText: ui.root.querySelector('.de-layer-hud')?.textContent ?? '',
    ui: { state: ui.state, screens: [...ui.screens], captions: [...ui.captions] },
    audio: audio.stats(),
    stats: engine.stats(),
    budget: budgets.state ?? null,
    effects: effects.stats(),
  };
}

async function start(): Promise<void> {
  if (manual) document.querySelector<HTMLElement>('#view')!.classList.add('fixed');
  const physics = await physicsPlugin();
  const nav = await navPlugin();
  const engine = await createEngine({
    canvas: document.querySelector<HTMLElement>('#view')!,
    content,
    plugins: [scenePlugin, budgets, effects, saves, panel, physics, nav, aiPlugin(), procgen, kitCommon, strategy.plugin, opponent.plugin, input, follow, objective, controls, hud, ui,
      overlay, fog, minimap, audio],
    seed: SEED,
    loop: manual ? 'manual' : 'auto',
    assetBase: `${import.meta.env.BASE_URL}assets/`,
    warn: (m) => { hook.warnings!.push(m); console.warn(m); },
  });

  // The end screens open over the main menu, so "Main menu" on them is a step back. A level may have its own
  // (`won-drill`); the others share `won` and `lost`.
  const screenFor = (base: string): string => engine.content.has(ScreenKind, `${base}-${engine.level}`) ? `${base}-${engine.level}` : base;
  engine.sim.on(MatchOver, (m) => {
    matchOver = m.winner;
    if (!menus) return;
    ui.menu();
    ui.open(screenFor(m.winner === controls.team ? 'won' : 'lost'));
  });

  if (menus) {
    // `?level=` (the landing page's links) opens that level's briefing over the main menu.
    const asked = params.get('level');
    await ui.boot({ play: asked ?? undefined });
    if (asked !== null && engine.content.has(ScreenKind, `brief-${asked}`)) ui.open(`brief-${asked}`);
  } else {
    await engine.loadLevel(level);
    await ui.play(level);
  }

  hook.step = (ticks, alpha = 0) => {
    engine.advance(ticks, alpha);
    report(engine);
  };
  Object.assign(hook, saveCheckHooks(engine, saves, panel));
  hook.screenOf = (x, z) => {
    const p = engine.screenPoint(new Vector3(x, heightAt(engine.world, x, z) ?? 0, z));
    return p.z < -1 || p.z > 1 ? null : { x: r(p.x), y: r(p.y) };
  };
  hook.minimapOf = (x, z) => minimap.pagePoint(x, z);
  hook.placeNear = (type, x, z) => {
    for (let d = 0; d <= 12; d += 1) {
      for (const [dx, dz] of [[0, 0], [d, 0], [-d, 0], [0, d], [0, -d], [d, d], [-d, -d], [d, -d], [-d, d]]) {
        const spot = strategy.canPlace(engine.world, type, x + dx!, z + dz!);
        if (spot.ok) return { x: spot.x, z: spot.z };
      }
    }
    return null;
  };
  hook.recording = () => ({ tick: engine.world.tick, hash: engine.sim.hash(), records: engine.sim.recording() });
  hook.replay = () => replayHash(engine.sim.recording(), engine.world.tick, engine.level);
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
