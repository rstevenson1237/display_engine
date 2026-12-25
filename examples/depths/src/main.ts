// The depths (docs/design/E12-levels-from-maps.md section 7): levels built from maps. People get the main menu; browser
// checks run it in manual mode through the test hook, which steps ticks and reports state. `?bot=1` lets the scripted
// player drive, through the same commands the controls send; `?level=<id>` starts on another level, such as `vale`.

import { Color } from 'three';
import { ENGINE_VERSION, Transform, type Entity } from 'display-engine/core';
import { findByName, type CompiledContent, LevelAnchors, reloadContent } from 'display-engine/content';
import { scenePlugin } from 'display-engine/scene';
import { saveSlots } from 'display-engine/save';
import { budgetOverlay, replayPanel, saveCheckHooks } from 'display-engine/debug';
import { effectsPlugin } from 'display-engine/effects';
import { createEngine, type ClientPlugin, type Engine, type RigState } from 'display-engine/render';
import { inputPlugin } from 'display-engine/input';
import { physicsOf, physicsPlugin } from 'display-engine/physics';
import { navOf, NavAgent, navPlugin } from 'display-engine/nav';
import { aiPlugin } from 'display-engine/ai';
import { uiPlugin } from 'display-engine/ui';
import { audioPlugin } from 'display-engine/audio';
import { artgenPlugin } from 'display-engine/artgen';
import { DungeonMap, Ground, KitPieces, procgenPlugin, Terrain } from 'display-engine/procgen';
import { Door, Health, kitCommon, PlayerDied, weaponSounds, worldLabels } from 'display-engine/kit-common';
import { firstPerson } from './first-person.ts';
import { firstPersonView } from './first-person-view.ts';
import { content, StrategyCameras } from './content.gen.ts';
import { depths, Escaped } from './sim/game.ts';
import { DepthsBot, type BotSend } from './bot.ts';
import { HEADLESS, replayHash, SEED } from './headless.ts';

interface TestHook {
  ready: boolean;
  error?: string;
  info: Record<string, unknown>;
  step?(ticks: number, alpha?: number): void;
  /** Loads a level as the page does, waiting for what it generates and loads. */
  loadLevel?(id: string): Promise<void>;
  /** The commands sent so far, the tick and the state hash, for replaying elsewhere. */
  recording?(): { tick: number; hash: string; records: unknown };
  /** Replays this page's recording in a fresh sim in the page and returns that sim's hash at the same tick. */
  replay?(): Promise<string>;
  /** Sets the picture's background, so a check can count pixels that show through gaps between pieces. */
  background?(color: string): void;
  /** Counts the canvas pixels of one colour in a box of the canvas, after drawing a frame. */
  countPixels?(color: string, box: number[]): number;
  /** Puts the camera at a point, looking at another, and draws. For stored pictures and the gap check. */
  look?(from: number[], to: number[]): void;
  warnings?: string[];
}
const hook: TestHook = { ready: false, info: { engine: ENGINE_VERSION }, warnings: [] };
(globalThis as { __engineTest?: TestHook }).__engineTest = hook;

const params = new URLSearchParams(location.search);
/** What a frame may cost (E16): `?debug=1` shows it; checks read it from the hook. */
const budgets = budgetOverlay();
/** Muzzle flashes, sparks and flickers (E16). */
const effects = effectsPlugin();
const manual = params.get('loop') === 'manual';
/** The main menu and the flow: on for people, off for checks unless they ask. */
const menus = params.get('menus') === null ? !manual : params.get('menus') === '1';
const withBot = params.get('bot') === '1';
const startLevel = params.get('level');

const input = inputPlugin();
const saves = saveSlots({ game: HEADLESS.id });
const panel = replayPanel({ game: HEADLESS.id });
const ui = uiPlugin({ input, saves });
const controls = firstPersonView.controls(input);
const labels = worldLabels({ ui });
const weapon = firstPersonView.weapon();
const hud = firstPersonView.hud(ui);
// Generation in workers, and the kit model generated from its recipe in the same workers (E7 design note 9).
const procgen = procgenPlugin();
const audio = audioPlugin({ ui, procgen });
const art = artgenPlugin({ procgen });
let bot = new DepthsBot();

/**
 * Puts the camera in the player's eyes whenever a level load makes a new player, or over the vale when the level has
 * none. Reads the world only.
 */
let following = '';
const follow: ClientPlugin = {
  name: 'depths-follow',
  client: (engine: Engine) => ({
    frameStart() {
      const player: Entity = firstPersonView.findPlayer(engine.world);
      // A player kept from the last level is the same entity, so only a new player or a level with none changes the rig.
      const key = player === 0 ? `level ${engine.level}` : `player ${player}`;
      if (key === following) return;
      following = key;
      if (player === 0) {
        if (engine.level === 'vale') engine.cameras.use(StrategyCameras.vale, { blend: 0 });
        return;
      }
      controls.start();
      bot = new DepthsBot();
    },
  }),
};

const botDriver: ClientPlugin = {
  name: 'depths-bot',
  client: (engine: Engine) => ({
    frameStart() {
      if (!withBot || engine.paused) return;
      const send: BotSend = (type, data) => engine.sim.send(type, data as never);
      bot.step(engine.world, send);
      const state = engine.cameras.state as RigState | undefined;
      if (state !== undefined) { state.yaw = bot.yaw; state.pitch = bot.pitch; }
    },
  }),
};

const r = (n: number): number => Math.round(n * 1000) / 1000;
const xyz = (v: { x: number; y: number; z: number }): number[] => [r(v.x), r(v.y), r(v.z)];

const levels: string[] = [];
let escaped = false;
let died = false;

function report(engine: Engine): void {
  const world = engine.world;
  const player = firstPersonView.findPlayer(world);
  const dungeon = world.query(DungeonMap).first();
  const kit = dungeon === 0 ? undefined : engine.views.viewOf(dungeon, 'dungeon');
  const terrain = world.query(Terrain, Ground).first();
  const ground = terrain === 0 ? undefined : engine.views.viewOf(terrain, 'terrain');
  const door = world.get(findByName(world, 'hall-door'), Door);
  const anchors: Record<string, number[]> = {};
  for (const [name, at] of world.resource(LevelAnchors)) anchors[name] = xyz(at);
  hook.info = {
    engine: ENGINE_VERSION,
    level: engine.level,
    levels: [...levels],
    tick: world.tick,
    player: player === 0 ? null : {
      entity: player,
      at: xyz(world.get(player, Transform)!.position),
      hp: world.get(player, Health)!.hp,
    },
    anchors,
    kit: kit instanceof KitPieces ? { fromModel: kit.fromModel, batches: kit.batches } : null,
    ground: ground?.object === undefined ? null : { textured: (ground.object.userData['ground'] as () => boolean)() },
    hallDoor: door === undefined ? null : { open: door.open, amount: r(door.amount) },
    walkers: world.query(NavAgent, Transform).entities().map((e) => ({
      at: xyz(world.get(e, Transform)!.position), arrived: world.get(e, NavAgent)!.arrived,
    })),
    grids: navOf(world).grids.size,
    escaped,
    died,
    bot: withBot ? bot.state : null,
    art: art.last?.stats() ?? null,
    hud: ui.values.all(),
    bodies: physicsOf(world).bodies,
    stats: engine.stats(),
    audio: audio.stats(),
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
    plugins: [scenePlugin, budgets, effects, saves, panel, physics, nav, aiPlugin(), procgen, kitCommon, firstPerson.plugin, depths, art, input, follow, controls,
      botDriver, hud, ui, labels, audio, weaponSounds(audio), weapon],
    seed: SEED,
    loop: manual ? 'manual' : 'auto',
    assetBase: `${import.meta.env.BASE_URL}assets/`,
    warn: (m) => { hook.warnings!.push(m); console.warn(m); },
  });

  engine.sim.on(Escaped, () => { escaped = true; if (menus) { ui.menu(); ui.open('escaped'); } });
  engine.sim.on(PlayerDied, () => { died = true; if (menus) { ui.menu(); ui.open('died'); } });
  let seen = '';
  const noteLevel = (): void => { if (engine.level !== seen) { seen = engine.level; levels.push(seen); } };

  if (menus) {
    await ui.boot({ play: startLevel ?? undefined });
  } else {
    await ui.play(startLevel ?? undefined);
  }
  noteLevel();

  hook.step = (ticks, alpha = 0) => {
    engine.advance(ticks, alpha);
    noteLevel();
    report(engine);
  };
  Object.assign(hook, saveCheckHooks(engine, saves, panel));
  hook.loadLevel = async (id) => {
    await engine.loadLevel(id);
    noteLevel();
    engine.advance(0);
    report(engine);
  };
  hook.look = (from, to) => {
    engine.cameras.use(null);
    engine.camera.position.set(from[0]!, from[1]!, from[2]!);
    engine.camera.lookAt(to[0]!, to[1]!, to[2]!);
    engine.advance(0);
  };
  hook.background = (color) => {
    engine.scene.background = new Color(color);
    engine.scene.fog = null;
  };
  hook.countPixels = (color, box) => {
    engine.advance(0);
    const gl = engine.renderer.getContext();
    const [x, y, w, h] = box as [number, number, number, number];
    const pixels = new Uint8Array(w * h * 4);
    gl.readPixels(x, y, w, h, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    const want = new Color(color);
    const [cr, cg, cb] = [want.r, want.g, want.b].map((v) => Math.round(v * 255));
    let n = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      if (Math.abs(pixels[i]! - cr!) <= 2 && Math.abs(pixels[i + 1]! - cg!) <= 2 && Math.abs(pixels[i + 2]! - cb!) <= 2) n++;
    }
    return n;
  };
  hook.recording = () => ({ tick: engine.world.tick, hash: engine.sim.hash(), records: engine.sim.recording() });
  hook.replay = () => replayHash(engine.sim.recording(), engine.world.tick, startLevel ?? undefined);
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
