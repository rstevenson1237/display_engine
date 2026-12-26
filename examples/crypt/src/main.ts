// The crypt (docs/design/E11-first-person-kit.md section 5): a small first-person game on kit-common and a first-person module. People
// get the main menu; browser checks run it in manual mode through the test hook, which steps ticks and reports state.
// `?bot=1` lets the scripted player drive, through the same commands the controls send.

import { ENGINE_VERSION, Transform, type Entity } from 'display-engine/core';
import { findByName, type CompiledContent, reloadContent } from 'display-engine/content';
import { scenePlugin } from 'display-engine/scene';
import { saveSlots } from 'display-engine/save';
import { budgetOverlay, replayPanel, saveCheckHooks } from 'display-engine/debug';
import { effectsPlugin } from 'display-engine/effects';
import { createEngine, type ClientPlugin, type Engine, type RigState } from 'display-engine/render';
import { inputPlugin } from 'display-engine/input';
import { physicsOf, physicsPlugin } from 'display-engine/physics';
import { navPlugin } from 'display-engine/nav';
import { aiPlugin, Brain } from 'display-engine/ai';
import { uiPlugin } from 'display-engine/ui';
import { audioPlugin } from 'display-engine/audio';
import {
  Armed, Collector, Damaged, Door, Health, kitCommon, PlayerDied, Shot, weaponSounds, worldLabels,
} from 'display-engine/kit-common';
import { firstPerson } from './first-person.ts';
import { firstPersonView } from './first-person-view.ts';
import { content } from './content.gen.ts';
import { crypt, Escaped } from './sim/game.ts';
import { CryptBot, type Send } from './bot.ts';
import { HEADLESS, replayHash, SEED } from './headless.ts';

interface TestHook {
  ready: boolean;
  error?: string;
  info: Record<string, unknown>;
  step?(ticks: number, alpha?: number): void;
  /** The commands sent so far, the tick and the state hash, for replaying elsewhere (E11 checks). */
  recording?(): { tick: number; hash: string; records: unknown };
  /** Replays this page's recording in a fresh sim in the page and returns that sim's hash at the same tick. */
  replay?(): Promise<string>;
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
const controls = firstPersonView.controls(input);
const labels = worldLabels({ ui });
const weapon = firstPersonView.weapon();
const hud = firstPersonView.hud(ui);
let bot = new CryptBot();

/** Puts the camera back in the player's eyes whenever a level load makes a new player. Reads the world only. */
let following: Entity = 0;
const follow: ClientPlugin = {
  name: 'crypt-follow',
  client: (engine: Engine) => ({
    frameStart() {
      const player = firstPersonView.findPlayer(engine.world);
      if (player === following) return;
      following = player;
      if (player === 0) return;
      controls.start();
      // A level loaded afresh, as "Try again" does: the scripted player starts over too.
      bot = new CryptBot();
    },
  }),
};

/** The scripted player as a client part: it sends commands before the frame's ticks and turns the camera to its aim. */
const botDriver: ClientPlugin = {
  name: 'crypt-bot',
  client: (engine: Engine) => ({
    frameStart() {
      if (!withBot || engine.paused) return;
      const send: Send = (type, data) => engine.sim.send(type, data as never);
      bot.step(engine.world, send);
      const state = engine.cameras.state as RigState | undefined;
      if (state !== undefined) { state.yaw = bot.yaw; state.pitch = bot.pitch; }
    },
  }),
};

const r = (n: number): number => Math.round(n * 1000) / 1000;
const xyz = (v: { x: number; y: number; z: number }): number[] => [r(v.x), r(v.y), r(v.z)];

let shots = 0;
let hits = 0;
let hurt = 0;
let escaped = false;
let died = false;

function report(engine: Engine): void {
  const world = engine.world;
  const player = firstPersonView.findPlayer(world);
  const enemies = world.query(firstPerson.Enemy, Transform).entities().map((e) => ({
    name: ['ghoul-west', 'ghoul-east', 'caster'].find((n) => findByName(world, n) === e) ?? String(e),
    state: world.get(e, Brain)?.state ?? '',
    hp: world.get(e, Health)?.hp ?? 0,
    at: xyz(world.get(e, Transform)!.position),
  }));
  const door = world.get(findByName(world, 'vault-door'), Door);
  hook.info = {
    engine: ENGINE_VERSION,
    level: engine.level,
    tick: world.tick,
    paused: engine.paused,
    player: player === 0 ? null : {
      at: xyz(world.get(player, Transform)!.position),
      hp: world.get(player, Health)!.hp,
      items: [...world.get(player, Collector)!.items],
      weapon: world.get(player, Armed)!.weapon,
    },
    camera: { yaw: r(engine.cameras.yaw), pitch: r(engine.cameras.pitch), active: engine.cameras.active, at: xyz(engine.view.position) },
    enemies,
    door: door === undefined ? null : { open: door.open, amount: r(door.amount) },
    shots,
    hits,
    hurt,
    escaped,
    died,
    bot: withBot ? bot.phase : null,
    labels: labels.list(),
    weapon: { ...weapon.state },
    flash: hud.flash,
    hud: ui.values.all(),
    hudText: ui.root.querySelector('.de-layer-hud')?.textContent ?? '',
    ui: { state: ui.state, screens: [...ui.screens], captions: [...ui.captions] },
    audio: audio.stats(),
    bodies: physicsOf(world).bodies,
    stats: engine.stats(),
    budget: budgets.state ?? null,
    effects: effects.stats(),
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
    plugins: [scenePlugin, budgets, effects, saves, panel, physics, nav, ai, kitCommon, firstPerson.plugin, crypt, input, follow, controls, botDriver, hud, ui,
      labels, audio, weaponSounds(audio), weapon],
    seed: SEED,
    loop: manual ? 'manual' : 'auto',
    assetBase: `${import.meta.env.BASE_URL}assets/`,
    warn: (m) => { hook.warnings!.push(m); console.warn(m); },
  });

  engine.sim.on(Shot, (e) => { if (e.shooter === firstPersonView.findPlayer(engine.world)) { shots++; if (e.target !== 0) hits++; } });
  engine.sim.on(Damaged, (e) => { if (e.entity === firstPersonView.findPlayer(engine.world)) hurt++; });
  // The end screens open over the main menu, so "Main menu" on them is a step back.
  engine.sim.on(Escaped, () => { escaped = true; if (menus) { ui.menu(); ui.open('escaped'); } });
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
