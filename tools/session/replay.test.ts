// The replay check for every game example (docs/design/E15-save-load-replay.md section 5). Each game is played with
// commands (its scripted player where it has one), a recording is marked and saved part way, and then:
//
// - the replay bundle, written to JSON and read back, plays in a fresh headless sim to the same hash at every
//   checkpoint and at the end;
// - the save, written to JSON and read back, loads into a fresh headless sim, and with the same later commands the
//   game continues to the same end state as the unbroken run.
//
// Run with the unit tests: `npm test`.

import { describe, expect, it } from 'vitest';
import {
  loadSave, makeSave, playBundle, readBundle, readSave, Recorder, type HeadlessGame, type Sim,
} from 'display-engine/core';
import { contentOf, findByName, loadContent, loadLevel, type CompiledContent } from 'display-engine/content';
import { Health, Team } from 'display-engine/kit-common/sim';
import { NavAgent } from 'display-engine/nav';
import { ThirdPersonBot } from 'display-engine/contracts/third-person/sim';
import { RtsOrder } from 'display-engine/contracts/strategy/sim';
import { HEADLESS as crypt, createGameSim as cryptSim } from '../../examples/crypt/src/headless.ts';
import { HEADLESS as depths } from '../../examples/depths/src/headless.ts';
import { HEADLESS as arena } from '../../examples/arena/src/headless.ts';
import { thirdPerson as arenaThirdPerson } from '../../examples/arena/src/third-person.ts';
import { HEADLESS as skirmish } from '../../examples/skirmish/src/headless.ts';
import { strategy } from '../../examples/skirmish/src/strategy.ts';
import { HEADLESS as fpsSlice } from '../../examples/fps-slice/src/headless.ts';
import { HEADLESS as tpsSlice } from '../../examples/tps-slice/src/headless.ts';
import { HEADLESS as rtsSlice } from '../../examples/rts-slice/src/headless.ts';
import { CryptBot } from '../../examples/crypt/src/bot.ts';
import { DepthsBot } from '../../examples/depths/src/bot.ts';
import { Walk as FpsWalk, Fire } from '../../examples/fps-slice/src/sim/game.ts';
import { Jump, Walk as TpsWalk } from '../../examples/tps-slice/src/sim/game.ts';
import { MoveOrder, Select, Unit } from '../../examples/rts-slice/src/sim/game.ts';
import cryptData from '../../examples/crypt/src/content.gen.json' with { type: 'json' };

/** Sends a tick's commands. Made fresh for each run, since scripted players keep state. */
type Driver = (sim: Sim) => void;

interface Case {
  game: HeadlessGame;
  /** The level to play; the start level when left out. */
  level?: string;
  driver(): Driver;
  /** Ticks before the mark and save, and the tick the run ends at. */
  mark: number;
  end: number;
}

const send = (sim: Sim) => (type: Parameters<Sim['send']>[0], data: Record<string, unknown>) => sim.send(type, data);

const CASES: Case[] = [
  { game: crypt, mark: 400, end: 1000, driver: () => { const bot = new CryptBot(); return (sim) => bot.step(sim.world, send(sim)); } },
  { game: depths, mark: 400, end: 900, driver: () => { const bot = new DepthsBot(); return (sim) => bot.step(sim.world, send(sim)); } },
  { game: arena, mark: 400, end: 1000, driver: () => { const bot = new ThirdPersonBot(arenaThirdPerson); return (sim) => bot.step(sim.world, send(sim)); } },
  {
    game: skirmish, mark: 300, end: 900,
    driver: () => (sim) => {
      const w = sim.world;
      if (w.tick % 150 !== 5) return;
      const own = w.query(strategy.Unit).entities().filter((e) => w.get(e, Team)?.name === 'blue' && w.get(e, strategy.Unit)!['type'] !== 'worker');
      const order = w.tick > 400 ? 'attack-move' : 'move';
      sim.send(RtsOrder, { units: own, order, x: -6 + (w.tick % 7), z: -10 + (w.tick % 5) });
    },
  },
  {
    game: fpsSlice, mark: 240, end: 600,
    driver: () => (sim) => {
      const tick = sim.world.tick;
      if (tick % 20 === 0) sim.send(FpsWalk, { x: (Math.floor(tick / 90) % 3) - 1, z: tick % 180 < 120 ? 1 : 0 });
      if (tick % 45 === 7) sim.send(Fire, { yaw: (tick % 360) * 0.004 - 0.5, pitch: 0.02 });
    },
  },
  {
    game: tpsSlice, mark: 240, end: 600,
    driver: () => (sim) => {
      const tick = sim.world.tick;
      if (tick % 30 === 0) sim.send(TpsWalk, { x: (Math.floor(tick / 100) % 3) - 1, z: 1 });
      if (tick % 150 === 75) sim.send(Jump, {});
    },
  },
  {
    game: rtsSlice, mark: 200, end: 600,
    driver: () => (sim) => {
      const w = sim.world;
      if (w.tick === 2) sim.send(Select, { units: w.query(Unit).entities().slice(0, 4) });
      if (w.tick % 120 === 10) sim.send(MoveOrder, { x: (w.tick % 11) - 5, z: (w.tick % 7) - 3 });
    },
  },
];

describe('every game replays a bundle and continues a save to the same state', () => {
  for (const c of CASES) {
    it(`${c.game.id}`, async () => {
      const sim = await c.game.create();
      loadLevel(sim.world, c.level ?? startLevel(sim));
      const drive = c.driver();
      const recorder = new Recorder(sim, { every: 60 });
      while (sim.world.tick < c.mark) { drive(sim); sim.tick(); }
      recorder.mark();
      const save = JSON.stringify(makeSave(sim, { game: c.game.id }));
      while (sim.world.tick < c.end) { drive(sim); sim.tick(); recorder.afterTicks(); }
      const bundle = readBundle(JSON.parse(JSON.stringify(recorder.bundle(c.game.id))));
      expect(bundle.commands.length, 'the run sent commands after the mark').toBeGreaterThan(0);
      expect(bundle.checkpoints.length).toBeGreaterThan(3);

      const replayed = playBundle(await c.game.create(), bundle);
      expect(replayed).toEqual({ tick: c.end, hash: sim.hash(), matches: true, firstMismatch: null });

      const loaded = await c.game.create();
      expect(loadSave(loaded, readSave(JSON.parse(save), c.game.id)).contentChanged).toBe(false);
      loaded.replay(bundle.commands);
      loaded.tick(c.end - loaded.world.tick);
      expect(loaded.hash()).toBe(sim.hash());
    }, 120_000);
  }
});

/** The start level that the game's game.kdl names, read from the content the sim was made with. */
function startLevel(sim: Sim): string {
  return contentOf(sim.world).content.game.startLevel!;
}

describe('a save made before a content change', () => {
  it('loads with a report; live entities keep their saved values, new ones take the new tuning', async () => {
    const sim = await cryptSim();
    loadLevel(sim.world, 'crypt');
    const bot = new CryptBot();
    while (sim.world.tick < 300) { bot.step(sim.world, send(sim)); sim.tick(); }
    const save = makeSave(sim, { game: 'crypt' });
    const ghoul = findByName(sim.world, 'ghoul-west');
    const hp = sim.world.get(ghoul, Health)!.hp;

    const data = structuredClone(cryptData) as unknown as CompiledContent;
    const prefab = (data.kinds['prefab'] as Record<string, { components: Record<string, Record<string, unknown>> }>)['ghoul']!;
    prefab.components['NavAgent']!['speed'] = 5;
    data.hash = 'tuned';
    const tuned = await cryptSim(loadContent(data));
    const report = loadSave(tuned, readSave(save, 'crypt'));
    expect(report).toEqual({ contentChanged: true, migrated: [], dropped: [] });
    const after = findByName(tuned.world, 'ghoul-west');
    expect(tuned.world.get(after, NavAgent)!.speed).toBe(3.4);
    expect(tuned.world.get(after, Health)!.hp).toBe(hp);
    expect(tuned.world.get(tuned.world.instantiate('ghoul'), NavAgent)!.speed).toBe(5);
    tuned.tick(60);
  }, 120_000);
});
