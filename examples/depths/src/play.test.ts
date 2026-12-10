// The depths played in Node by the scripted player (docs/design/E12-levels-from-maps.md section 8): the acceptance for
// E12. The player crosses a crypt built from an artgen dungeon file, is carried by a level rule into a 20-room dungeon
// from a seed and crosses it, then crosses the hall imported from a glTF scene, whose door a level rule opens from a
// pressure plate. The run repeats exactly, and a run saved and restored halfway ends the same. On the vale, built from
// an artgen terrain map, units path across.

import { describe, expect, it } from 'vitest';
import { Transform, type Sim } from 'display-engine/core';
import { findByName, LevelLoaded, LevelState } from 'display-engine/content';
import { NavAgent } from 'display-engine/nav';
import { Died, DoorOpened, Health } from 'display-engine/kit-common/sim';
import { PlayerDied } from 'display-engine/kit-fps/sim';
import { Escaped } from './sim/game.ts';
import { DepthsBot, type BotSend } from './bot.ts';
import { headlessDepths, replayHash } from './headless.ts';

/** Ticks the run may take: four minutes at 60 a second. */
const LIMIT = 60 * 240;

interface Run {
  log: string[];
  ticks: number;
  escaped: boolean;
}

function play(sim: Sim, bot = new DepthsBot(), until = LIMIT): Run {
  const run: Run = { log: [], ticks: 0, escaped: false };
  const w = sim.world;
  sim.on(LevelLoaded, (e) => run.log.push(`level ${e.level} from ${e.from}`));
  sim.on(Died, (e) => { if (findByName(w, 'player') !== e.entity) run.log.push('ghoul died'); });
  sim.on(DoorOpened, () => run.log.push(`door in ${w.resource(LevelState).level}`));
  sim.on(PlayerDied, () => run.log.push('player died'));
  sim.on(Escaped, () => { run.log.push('escaped'); run.escaped = true; });
  const send: BotSend = (type, data) => sim.send(type, data as never);
  while (!run.escaped && w.tick < until && !run.log.includes('player died')) {
    bot.step(w, send);
    sim.tick();
  }
  run.ticks = w.tick;
  return run;
}

describe('the depths', () => {
  it('is crossed by the bot: the dungeon file, the seeded dungeon and the hall, keeping the same player', async () => {
    const sim = await headlessDepths();
    const player = findByName(sim.world, 'player');
    const run = play(sim);
    expect(run.log.filter((l) => l.startsWith('level'))).toEqual(['level file from ', 'level seeded from file', 'level hall from seeded']);
    expect(run.log).toContain('door in hall');
    expect(run.escaped).toBe(true);
    // The same entity walked through all three levels.
    expect(findByName(sim.world, 'player')).toBe(player);
    expect(sim.world.get(player, Health)!.hp).toBeGreaterThan(0);
  }, 120_000);

  it('repeats exactly, and a fresh sim replaying the recording reaches the same state', async () => {
    const a = await headlessDepths();
    const b = await headlessDepths();
    const ra = play(a);
    const rb = play(b);
    expect(rb.ticks).toBe(ra.ticks);
    expect(b.hash()).toBe(a.hash());
    expect(await replayHash(a.recording(), ra.ticks)).toBe(a.hash());
  }, 180_000);

  it('ends in the same state when saved in the seeded dungeon and restored', async () => {
    const whole = await headlessDepths();
    const wholeRun = play(whole);

    const first = await headlessDepths();
    const bot = new DepthsBot();
    let into = -1;
    first.on(LevelLoaded, (e) => { if (e.level === 'seeded' && into < 0) into = first.world.tick; });
    // Play into the seeded dungeon and a little way across it.
    play(first, bot, LIMIT);
    expect(into).toBeGreaterThan(0);
    const second = await headlessDepths();
    const bot2 = new DepthsBot();
    play(second, bot2, into + 120);
    expect(second.world.resource(LevelState).level).toBe('seeded');
    const saved = second.snapshot();
    const restored = await headlessDepths();
    restored.restore(saved);
    const rest = play(restored, bot2);
    expect(rest.escaped).toBe(true);
    expect(restored.world.tick).toBe(wholeRun.ticks);
    expect(restored.hash()).toBe(whole.hash());
  }, 180_000);

  it('lets units walk across the vale, built from a terrain map', async () => {
    const sim = await headlessDepths('vale');
    const walkers = [1, 2, 3, 4].map((i) => findByName(sim.world, `walker-${i}`));
    for (let t = 0; t < 60 * 40 && walkers.some((u) => !sim.world.get(u, NavAgent)!.arrived); t++) sim.tick();
    for (const u of walkers) {
      expect(sim.world.get(u, NavAgent)!.arrived).toBe(true);
      expect(sim.world.get(u, Transform)!.position.x).toBeGreaterThan(48);
    }
  }, 60_000);
});
