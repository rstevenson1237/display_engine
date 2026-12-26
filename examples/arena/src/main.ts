// The arena (docs/design/E13-third-person-kit.md section 4): a small third-person game on kit-common and a third-person
// module, which it knows only through the contract (docs/design/E23-contract-trial.md).
// People get the main menu; browser checks run it in manual mode through the test hook, which steps ticks and reports
// state. `?bot=1` lets the kit's scripted player drive, through the same commands the controls send. Every frame the
// page checks that the camera stands in free space with a clear line to its pivot, and counts the frames it does not.

import { Vector3 } from 'three';
import { ENGINE_VERSION, Transform, type Entity } from 'display-engine/core';
import { type CompiledContent, reloadContent } from 'display-engine/content';
import { scenePlugin, ThirdPersonCameraKind } from 'display-engine/scene';
import { saveSlots } from 'display-engine/save';
import { budgetOverlay, replayPanel, saveCheckHooks } from 'display-engine/debug';
import { effectsPlugin } from 'display-engine/effects';
import { createEngine, rightOf, type ClientPlugin, type Engine } from 'display-engine/render';
import { inputPlugin } from 'display-engine/input';
import { CharacterBody, physicsOf, physicsPlugin } from 'display-engine/physics';
import { navPlugin } from 'display-engine/nav';
import { aiPlugin, Brain } from 'display-engine/ai';
import { uiPlugin } from 'display-engine/ui';
import { audioPlugin } from 'display-engine/audio';
import { artgenPlugin } from 'display-engine/artgen';
import {
  Damaged, findWaves, Health, kitCommon, PlayerDied, WaveCleared, Waves, WavesDone, wavesOf, worldLabels,
} from 'display-engine/kit-common';
import { Struck, Swing, ThirdPersonBot, type TpsBotSend } from 'display-engine/contracts/third-person';
import { Banners, content } from './content.gen.ts';
import { HEADLESS, replayHash, SEED } from './headless.ts';
import { bannerKey, bannerView } from './banner-view.ts';
import { thirdPerson } from './third-person.ts';
import { thirdPersonView } from './third-person-view.ts';

interface TestHook {
  ready: boolean;
  error?: string;
  info: Record<string, unknown>;
  step?(ticks: number, alpha?: number): void;
  /** The commands sent so far, the tick and the state hash, for replaying elsewhere. */
  recording?(): { tick: number; hash: string; records: unknown };
  /** Replays this page's recording in a fresh sim in the page and returns that sim's hash at the same tick. */
  replay?(): Promise<string>;
  /** Plays a cue, starts or ends the music, and reads the music bus's meter, for the sound checks (E19). */
  play?(cue: string): boolean;
  music?(track: string | null, fade: number): void;
  meter?(): number;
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

const input = inputPlugin();
const saves = saveSlots({ game: HEADLESS.id });
const panel = replayPanel({ game: HEADLESS.id });
const ui = uiPlugin({ input, saves });
const audio = audioPlugin({ ui });
const controls = thirdPersonView.controls(input);
const labels = worldLabels({ ui });
const hud = thirdPersonView.hud(ui);
let bot = new ThirdPersonBot(thirdPerson);

/** Puts the camera behind the fighter whenever a level load makes a new one. Reads the world only. */
let following: Entity = 0;
const follow: ClientPlugin = {
  name: 'arena-follow',
  client: (engine: Engine) => ({
    frameStart() {
      const player = thirdPersonView.findPlayer(engine.world);
      if (player === following) return;
      following = player;
      if (player === 0) return;
      controls.start();
      // A level loaded afresh, as "Fight again" does: the scripted player starts over too.
      bot = new ThirdPersonBot(thirdPerson);
    },
  }),
};

/** The scripted player as a client part: it sends commands before the frame's ticks. The lock turns the camera. */
const botDriver: ClientPlugin = {
  name: 'arena-bot',
  client: (engine: Engine) => ({
    frameStart() {
      if (!withBot || engine.paused) return;
      const send: TpsBotSend = (type, data) => engine.sim.send(type, data as never);
      bot.step(engine.world, send);
    },
  }),
};

/** The wave values for the HUD. List it before the ui plugin. */
const arenaHud: ClientPlugin = {
  name: 'arena-hud',
  client: (engine: Engine) => ({
    frameEnd() {
      const waves = findWaves(engine.world);
      ui.values.set('wave', Math.max(1, waves === 0 ? 0 : engine.world.get(waves, Waves)!.wave));
      ui.values.set('waves', wavesOf(engine.world).length);
    },
  }),
};

/** Camera clearance, checked every drawn frame once a tick has run (bodies exist only after the first). */
const watch = { frames: 0, blocked: 0, inside: 0, nearest: Infinity, arm: 0, distance: 0, worst: null as null | number[] };
const cameraWatch: ClientPlugin = {
  name: 'arena-camera-watch',
  client: (engine: Engine) => {
    const pivot = new Vector3();
    const side = new Vector3();
    let probe: ((from: Vector3, to: Vector3, radius?: number) => number) | undefined;
    return {
      frameEnd() {
        const world = engine.world;
        const state = engine.cameras.state;
        const id = engine.cameras.active;
        if (state === undefined || id === null || world.tick < 1 || engine.cameras.blending) return;
        const s = engine.content.get(ThirdPersonCameraKind, id);
        pivot.copy(state.focus).setY(state.focus.y + s.height).addScaledVector(rightOf(state.yaw, side), s.shoulder);
        const physics = physicsOf(world);
        probe ??= physics.cameraProbe();
        const camera = engine.view.position;
        const length = pivot.distanceTo(camera);
        // A thin ball from the pivot to the camera meets no fixed body, and no solid overlaps the camera's near plane.
        const clear = probe(pivot, camera, 0.04);
        const solids = physics.overlapSphere(camera, 0.08).filter((e) => !world.has(e, CharacterBody));
        watch.frames++;
        watch.arm = state.arm;
        watch.distance = state.distance;
        if (clear < length - 1e-3) { watch.blocked++; watch.worst = [length, clear]; }
        if (solids.length > 0) watch.inside++;
        watch.nearest = Math.min(watch.nearest, state.arm);
      },
    };
  },
};

const r = (n: number): number => Math.round(n * 1000) / 1000;
const xyz = (v: { x: number; y: number; z: number }): number[] => [r(v.x), r(v.y), r(v.z)];

let swings = 0;
let landed = 0;
let hurt = 0;
let won = false;
let died = false;
const cleared: number[] = [];

function report(engine: Engine): void {
  const world = engine.world;
  const player = thirdPersonView.findPlayer(world);
  const enemies = world.query(thirdPerson.Enemy, Transform).entities().map((e) => ({
    entity: e,
    state: world.get(e, Brain)?.state ?? '',
    hp: world.get(e, Health)?.hp ?? 0,
    dead: world.get(e, Health)?.dead ?? false,
    at: xyz(world.get(e, Transform)!.position),
  }));
  const director = findWaves(world);
  const a = director === 0 ? { wave: 0, phase: 'rest' } : world.get(director, Waves)!;
  const locked = engine.cameras.locked;
  hook.info = {
    engine: ENGINE_VERSION,
    level: engine.level,
    tick: world.tick,
    paused: engine.paused,
    player: player === 0 ? null : {
      entity: player,
      at: xyz(world.get(player, Transform)!.position),
      hp: world.get(player, Health)!.hp,
      facing: r(thirdPerson.facing(world, player)),
      target: thirdPerson.target(world, player),
      swing: r(thirdPerson.fighter(world, player)!.seconds),
    },
    camera: {
      yaw: r(engine.cameras.yaw), pitch: r(engine.cameras.pitch), active: engine.cameras.active,
      at: xyz(engine.view.position), locked: locked === null ? null : xyz(locked),
    },
    watch: { ...watch, nearest: Number.isFinite(watch.nearest) ? r(watch.nearest) : null },
    enemies,
    arena: { wave: a.wave, phase: a.phase },
    cleared: [...cleared],
    swings,
    landed,
    hurt,
    won,
    died,
    bot: withBot ? { state: bot.state, ...bot.counts } : null,
    labels: labels.list(),
    marker: hud.marker,
    hud: ui.values.all(),
    hudText: ui.root.querySelector('.de-layer-hud')?.textContent ?? '',
    ui: { state: ui.state, screens: [...ui.screens], captions: [...ui.captions] },
    audio: audio.stats(),
    bodies: physicsOf(world).bodies,
    stats: engine.stats(),
    budget: budgets.state ?? null,
    effects: effects.stats(),
    banner: bannerKey(engine.content, Banners.pit),
  };
}

async function start(): Promise<void> {
  if (manual) document.querySelector<HTMLElement>('#view')!.classList.add('fixed');
  const physics = await physicsPlugin();
  const nav = await navPlugin();
  const ai = aiPlugin();
  const engine = await createEngine({
    canvas: document.querySelector<HTMLElement>('#view')!,
    content,
    plugins: [scenePlugin, budgets, effects, saves, panel, physics, nav, ai, kitCommon, thirdPerson.plugin, bannerView, input, follow, botDriver, controls, hud, arenaHud,
      ui, labels, audio, artgenPlugin(), cameraWatch],
    seed: SEED,
    loop: manual ? 'manual' : 'auto',
    assetBase: `${import.meta.env.BASE_URL}assets/`,
    warn: (m) => { hook.warnings!.push(m); console.warn(m); },
  });

  const isPlayer = (e: Entity): boolean => e === thirdPersonView.findPlayer(engine.world);
  engine.sim.on(Swing, (e) => { if (isPlayer(e.entity)) swings++; });
  engine.sim.on(Struck, (e) => { if (isPlayer(e.attacker)) landed++; });
  engine.sim.on(Damaged, (e) => { if (isPlayer(e.entity)) hurt++; });
  engine.sim.on(WaveCleared, (e) => { cleared.push(e.wave); });
  // The end screens open over the main menu, so "Main menu" on them is a step back.
  engine.sim.on(WavesDone, () => { won = true; if (menus) { ui.menu(); ui.open('won'); } });
  engine.sim.on(PlayerDied, () => { died = true; if (menus) { ui.menu(); ui.open('died'); } });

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
  Object.assign(hook, saveCheckHooks(engine, saves, panel));
  hook.play = (cue) => audio.play(cue);
  hook.music = (track, fade) => audio.music(track, fade);
  hook.meter = () => audio.level('music');
  hook.recording = () => ({ tick: engine.world.tick, hash: engine.sim.hash(), records: engine.sim.recording() });
  hook.replay = () => replayHash(engine.sim.recording(), engine.world.tick);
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
