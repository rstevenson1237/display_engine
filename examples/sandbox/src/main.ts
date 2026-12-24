// The sandbox (docs/design/E3-render-and-art.md section 9): greybox shapes, a textured room, the artgen warden walking
// its patrol and the ghoul sprite, drawn by the engine from KDL content. Browser checks drive it in manual mode through
// the test hook, so every picture comes from a fixed number of ticks and no clock.

import { Vector3 } from 'three';
import { ENGINE_VERSION, Transform } from 'display-engine/core';
import { findByName, Generated, LevelAnchors, type CompiledContent, reloadContent } from 'display-engine/content';
import { ArtModel, scenePlugin, TopDownCameraKind } from 'display-engine/scene';
import { budgetOverlay } from 'display-engine/debug';
import { createEngine, type Engine } from 'display-engine/render';
import { artgenPlugin, type ModelView, type SpriteView } from 'display-engine/artgen';
import { inputPlugin } from 'display-engine/input';
import { CharacterBody, physicsOf, physicsPlugin, Trigger } from 'display-engine/physics';
import { hashBytes, encodeResult, procgenPlugin } from 'display-engine/procgen';
import { uiPlugin, type UiPlugin } from 'display-engine/ui';
import { audioPlugin, type Bus } from 'display-engine/audio';
import { NavAgent, navOf, navPlugin } from 'display-engine/nav';
import { aiOf, aiPlugin, Brain } from 'display-engine/ai';
import { controlsPlugin } from './controls.ts';
import { guards } from './sim/guard.ts';
import { content } from './content.gen.ts';
import { game, Orbit, Patrol, Stress } from './sim/game.ts';

interface TestHook {
  ready: boolean;
  error?: string;
  info: Record<string, unknown>;
  step?(ticks: number, alpha?: number): void;
  orbit?(degrees: number): void;
  /** Loads a level and draws a frame; with `draw` false it only loads (E7's frame-time checks measure loading). */
  loadLevel?(id: string, draw?: boolean): Promise<void>;
  /** Generates a level's results without loading it (E7's frame-time check). */
  prepare?(id: string): Promise<void>;
  /** Saves the game, and restores the save (E7's artgen checks: variants survive a restore). */
  save?(): void;
  restore?(): void;
  loseContext?(): void;
  restoreContext?(): Promise<void>;
  push?(context: string): void;
  pop?(context: string): void;
  rebind?(name: string, device: 'keys' | 'pad', slot: number, control: string): void;
  warnings?: string[];
  /** Sets a setting through the store, as the settings screen does (E8 checks). */
  setting?(id: string, value: number | string): void;
  /** A bus's meter now (E9 checks). */
  meter?(bus: Bus): number;
  /** A bus's left and right meters now (E18 checks). */
  sides?(bus: Bus): [number, number];
  /** Plays a cue as client code would (E9 checks). */
  play?(cue: string): boolean;
}
const hook: TestHook = { ready: false, info: { engine: ENGINE_VERSION }, warnings: [] };
(globalThis as { __engineTest?: TestHook }).__engineTest = hook;

const params = new URLSearchParams(location.search);
/** What a frame may cost (E16): `?debug=1` shows it; checks read it from the hook. */
const budgets = budgetOverlay();
/** The levels where the player walks and the camera follows (E4, E5, E10). */
const WALKING_LEVELS = new Set(['cameras', 'room', 'patrol', 'sounds']);
/** The levels that show nav and ai debug lines (E10 design note 5). */
const NAV_LEVELS = new Set(['crowd', 'patrol']);
const manual = params.get('loop') === 'manual';
const movers = Number(params.get('movers') ?? 0);
// The 2D layer and its flow (docs/design/E8-ui-and-flow.md section 5): on for people, off for the older checks unless
// they ask, so their pictures stay as they were.
const withUi = params.get('ui') === null ? !manual : params.get('ui') === '1';

function placeCamera(engine: Engine, extra: number): void {
  // A level with an orbit record of its own uses it: the generated levels are larger than the default view (E7).
  const o = content.get(Orbit, content.has(Orbit, engine.level) ? engine.level : 'default');
  const a = o.angle + extra;
  engine.camera.fov = o.fov;
  engine.camera.position.set(Math.sin(a) * o.radius, o.height, Math.cos(a) * o.radius);
  engine.camera.lookAt(0, o.targetHeight, 0);
  engine.camera.updateProjectionMatrix();
}

/** A level with a top-down rig of its own name uses it (`pixels`); the others have no rig, and `placeCamera` serves them. */
function useLevelRig(engine: Engine): void {
  engine.cameras.use(content.has(TopDownCameraKind, engine.level) ? engine.level : null);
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

const input = inputPlugin();
const procgen = procgenPlugin();
/** The progress reports of the last `hook.loadLevel`: generated results first, then assets. */
let loadProgress: [number, number][] = [];

/** What the generated levels made, for the E7 checks: counts, and a hash of each result's encoding by key. */
function procgenInfo(engine: Engine): Record<string, unknown> {
  const results: Record<string, string> = {};
  for (const [key, value] of engine.world.resource(Generated)) results[key] = hashBytes(encodeResult(value));
  const anchors: Record<string, number[]> = {};
  for (const [name, at] of engine.world.resource(LevelAnchors)) anchors[name] = at.toArray();
  return { stats: procgen.last?.stats() ?? null, results, anchors, progress: loadProgress };
}
const controls = controlsPlugin(input);
const ui = uiPlugin({ input });
// Sound (docs/design/E9-audio.md section 5): always listed, because the sandbox's prefabs name `sound-on`. It reads
// volume settings and shows captions through the ui when the ui is on.
const audio = audioPlugin(withUi ? { ui, procgen } : { procgen });

/**
 * Fills the values the HUD shows, once a frame, and sets the camera up again when the menus load another level. Reads
 * the world; changes nothing in it.
 */
let seenLevel = '';
const hudValues = {
  name: 'sandbox-hud',
  client: (engine: Engine) => ({
    // After drawing and before the ui's own frameEnd, which is listed after this plugin, so the HUD shows this frame.
    frameEnd() {
      ui.values.set('level', engine.level);
      ui.values.set('tick', engine.world.tick);
      if (engine.level === seenLevel || seenLevel === '') { seenLevel = engine.level; return; }
      seenLevel = engine.level;
      if (WALKING_LEVELS.has(engine.level)) controls.start();
      else { useLevelRig(engine); placeCamera(engine, 0); }
    },
  }),
};

/** The 2D layer's state for the E8 checks: the flow, the screen, what has focus and every visible string. */
function uiInfo(engine: Engine): Record<string, unknown> | null {
  if (!withUi) return null;
  const active = document.activeElement as HTMLElement | null;
  const texts: { text: string; raw: boolean }[] = [];
  const walker = document.createTreeWalker(ui.root, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n !== null; n = walker.nextNode()) {
    const value = n.textContent?.trim() ?? '';
    const parent = n.parentElement!;
    if (value === '' || parent.getClientRects().length === 0) continue;
    texts.push({ text: value, raw: parent.closest('[data-raw]') !== null });
  }
  return {
    state: ui.state,
    screens: [...ui.screens],
    paused: engine.paused,
    language: ui.language,
    focused: active !== null && ui.root.contains(active) ? (active.textContent ?? '') : null,
    focusedSetting: active?.dataset['setting'] ?? null,
    settings: Object.fromEntries(ui.settings.ids.map((id) => [id, ui.settings.get(id)])),
    quality: engine.quality,
    shakeScale: engine.cameras.shakeScale,
    bindings: { jump: input.bindings('jump'), fire: input.bindings('fire') },
    texts,
  };
}
// Models generated from recipes share the procgen plugin's workers (E7 design note 9).
const art = artgenPlugin({ procgen });

/** The generated models (E7's artgen checks): counts, each model's artgen key and bytes hash, and each entity's key. */
function artInfo(engine: Engine): Record<string, unknown> {
  const models: { entity: number; key: string; drawn: boolean }[] = [];
  for (const e of engine.world.query(ArtModel).entities()) {
    const view = engine.views.viewOf(e, 'art-model') as ModelView | undefined;
    models.push({ entity: e, key: view?.key ?? '', drawn: view?.drawn ?? false });
  }
  return { stats: art.last?.stats() ?? null, results: art.last?.results() ?? {}, models };
}

function cameraInfo(engine: Engine): Record<string, unknown> {
  const v = engine.view;
  const r = (n: number): number => Math.round(n * 1000) / 1000;
  return {
    active: engine.cameras.active,
    kind: engine.cameras.kind,
    yaw: r(engine.cameras.yaw),
    pitch: r(engine.cameras.pitch),
    blending: engine.cameras.blending,
    trauma: r(engine.cameras.trauma),
    ortho: v === engine.orthoCamera,
    at: v.position.toArray().map(r),
  };
}

/**
 * Turns the nav and ai debug lines on in the levels that show them, before each frame's drawing. Debug flags are
 * client state, never saved, so this changes nothing in the game.
 */
let lastLines = 0;
const navDebug = {
  name: 'sandbox-nav-debug',
  client: (engine: Engine) => ({
    frameStart() {
      const on = NAV_LEVELS.has(engine.level);
      navOf(engine.world).debug = on;
      aiOf(engine.world).debug = on;
    },
    frameEnd() {
      lastLines = engine.debug.object.geometry.drawRange.count / 2;
    },
  }),
};

/** The nav and ai state for the E10 checks: how many agents are moving and arrived, the guard's state. */
function navInfo(engine: Engine): Record<string, unknown> | null {
  if (!NAV_LEVELS.has(engine.level)) return null;
  const world = engine.world;
  const nav = navOf(world);
  let moving = 0, arrived = 0;
  for (const e of world.query(NavAgent)) {
    const a = world.get(e, NavAgent)!;
    if (a.moving) moving++;
    if (a.arrived) arrived++;
  }
  const guard = findByName(world, 'guard');
  const at = guard === 0 ? undefined : world.get(guard, Transform)?.position;
  const r = (n: number): number => Math.round(n * 1000) / 1000;
  return {
    agents: world.query(NavAgent).entities().length,
    moving,
    arrived,
    plans: nav.plans,
    grids: nav.grids.size,
    meshes: nav.meshes.size,
    meshErrors: [...nav.meshErrors.values()],
    flows: nav.flows.built,
    lines: lastLines,
    guard: guard === 0 ? null : { state: world.get(guard, Brain)?.state ?? '', at: at ? [r(at.x), r(at.y), r(at.z)] : null },
  };
}

/** The physics room's state for checks (E5 design note 6). */
let triggers = 0;
function roomInfo(engine: Engine): Record<string, unknown> | null {
  if (engine.level !== 'room') return null;
  const world = engine.world;
  const r = (n: number): number => Math.round(n * 1000) / 1000;
  const player = findByName(world, 'player');
  const body = world.get(player, CharacterBody);
  const crates = ['crate-1', 'crate-2', 'crate-3', 'crate-4'].map((n) => {
    const p = world.get(findByName(world, n), Transform)?.position;
    return p ? [r(p.x), r(p.y), r(p.z)] : null;
  });
  const state = engine.cameras.state as { arm?: number; distance?: number } | undefined;
  return {
    grounded: body?.grounded ?? null,
    crates,
    triggers,
    bodies: physicsOf(world).bodies,
    arm: state?.arm === undefined ? null : r(state.arm),
    distance: state?.distance === undefined ? null : r(state.distance),
  };
}

function report(engine: Engine): void {
  const world = engine.world;
  const player = findByName(world, 'player');
  const playerAt = player === 0 ? undefined : world.get(player, Transform)?.position;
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
    budget: budgets.state ?? null,
    timings: engine.timings,
    warden: model === undefined ? null : {
      clip: model.clip, lod: model.lod, at: at ? [at.x, at.y, at.z] : null,
      next: world.get(warden, Patrol)?.next ?? null,
    },
    ghoul: sprite === undefined ? null : { facing: sprite.facing },
    camera: cameraInfo(engine),
    input: {
      fired: [...input.fired],
      contexts: [...input.contexts],
      move: input.axis2('move'),
      look: input.axis2('look'),
      nextCamera: input.bindings('next-camera'),
    },
    player: playerAt ? [playerAt.x, playerAt.y, playerAt.z].map((n) => Math.round(n * 1000) / 1000) : null,
    room: roomInfo(engine),
    nav: navInfo(engine),
    procgen: procgenInfo(engine),
    art: artInfo(engine),
    ui: uiInfo(engine),
    audio: { ...audio.stats(), captions: withUi ? [...ui.captions] : [] },
  };
}

async function start(): Promise<void> {
  const physics = await physicsPlugin();
  const nav = await navPlugin();
  const engine = await createEngine({
    canvas: document.querySelector<HTMLElement>('#view')!,
    content,
    plugins: [scenePlugin, budgets, physics, nav, aiPlugin(), procgen, game, guards, art, input, navDebug, ...(withUi ? [hudValues, ui as UiPlugin] : []), audio, controls],
    seed: 1,
    loop: manual ? 'manual' : 'auto',
    assetBase: `${import.meta.env.BASE_URL}assets/`,
    warn: (m) => { hook.warnings!.push(m); console.warn(m); },
  });
  let orbit = 0;
  placeCamera(engine, orbit);
  if (withUi) {
    // The flow loads the start level behind its loading screen, then shows the main menu over it.
    await ui.boot();
    if (params.get('level') !== null) await engine.loadLevel(params.get('level')!);
  } else {
    await engine.loadLevel(params.get('level') ?? undefined);
  }
  placeCamera(engine, orbit);
  if (movers > 0) addMovers(engine, movers);
  // The walking levels drive the camera with rigs; the others keep E3's fixed orbit, so their pictures stay.
  if (WALKING_LEVELS.has(engine.level)) controls.start();
  else useLevelRig(engine);
  engine.sim.on(Trigger, (e) => { if (e.entered) triggers++; });

  hook.step = (ticks, alpha = 0) => {
    if (engine.cameras.active === null) placeCamera(engine, orbit);
    engine.advance(ticks, alpha);
    report(engine);
  };
  hook.orbit = (degrees) => { orbit = (degrees * Math.PI) / 180; };
  hook.loadLevel = async (id, draw = true) => {
    loadProgress = [];
    await engine.loadLevel(id, (done, total) => loadProgress.push([done, total]));
    if (!draw) { report(engine); return; }
    if (engine.cameras.active === null) placeCamera(engine, orbit);
    engine.advance(0);
    report(engine);
  };
  hook.prepare = async (id) => {
    await procgen.last!.prepare(id);
    report(engine);
  };
  let saved: ReturnType<typeof engine.sim.snapshot> | undefined;
  hook.save = () => { saved = engine.sim.snapshot(); };
  hook.restore = () => {
    if (saved !== undefined) engine.sim.restore(saved);
    engine.advance(0);
    report(engine);
  };
  hook.push = (c) => input.push(c);
  hook.pop = (c) => input.pop(c);
  hook.rebind = (name, device, slot, c) => input.rebind(name, device, slot, c);
  hook.setting = (id, value) => ui.settings.set(id, value);
  hook.meter = (bus) => audio.level(bus);
  hook.sides = (bus) => audio.sides(bus);
  hook.play = (cue) => audio.play(cue);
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
