// The arena played in Node by the kit's scripted player (docs/design/E13-third-person-kit.md section 5): the acceptance
// for E13. The bot survives the first wave, and the whole arena, using movement, attacks and target lock; the run
// repeats exactly, a fresh sim replaying its recording ends in the same state, and so does a run saved and restored.

import { describe, expect, it } from 'vitest';
import { type Sim } from 'display-engine/core';
import { findByName } from 'display-engine/content';
import {
  alive, Damaged, Died, findWaves, Health, PlayerDied, WaveCleared, Waves, WavesDone, WaveStarted,
} from 'display-engine/kit-common/sim';
import { Struck, ThirdPersonBot, type TpsBotSend } from 'display-engine/contracts/third-person/sim';
import { headlessArena, replayHash } from './headless.ts';
import { thirdPerson } from './third-person.ts';

/** Ticks the run may take: three minutes at 60 a second. */
const LIMIT = 10_800;

interface Run {
  log: string[];
  ticks: number;
  won: boolean;
  died: boolean;
  hurt: number;
  struck: number;
  lowest: number;
}

/** Plays with the bot until the arena is won or lost or the limit; `until` stops it early at a tick. */
function play(sim: Sim, bot = new ThirdPersonBot(thirdPerson), until = LIMIT): Run {
  const run: Run = { log: [], ticks: 0, won: false, died: false, hurt: 0, struck: 0, lowest: 100 };
  const w = sim.world;
  const player = findByName(w, 'player');
  sim.on(WaveStarted, (e) => run.log.push(`wave ${e.wave} of ${e.of}`));
  sim.on(WaveCleared, (e) => run.log.push(`cleared ${e.wave}`));
  sim.on(WavesDone, () => { run.log.push('won'); run.won = true; });
  sim.on(PlayerDied, () => { run.log.push('player died'); run.died = true; });
  sim.on(Died, (e) => { if (e.entity !== player) run.log.push('foe down'); });
  sim.on(Damaged, (e) => { if (e.entity === player) { run.hurt++; run.lowest = Math.min(run.lowest, e.hp); } });
  sim.on(Struck, (e) => { if (e.attacker === player) run.struck++; });
  const send: TpsBotSend = (type, data) => sim.send(type, data as never);
  while (!run.won && !run.died && w.tick < until) {
    bot.step(w, send);
    sim.tick();
  }
  run.ticks = w.tick;
  return run;
}

describe('the arena', () => {
  it('is survived by the bot: every wave falls to movement, swings and target lock', async () => {
    const sim = await headlessArena();
    const bot = new ThirdPersonBot(thirdPerson);
    const run = play(sim, bot);
    console.log(`arena: ${run.ticks} ticks, hurt ${run.hurt} times, lowest ${run.lowest}, struck ${run.struck}, counts ${JSON.stringify(bot.counts)}`);
    const waves = run.log.filter((l) => !l.startsWith('foe'));
    expect(waves.slice(0, 2)).toEqual(['wave 1 of 3', 'cleared 1']);
    expect(waves).toEqual(['wave 1 of 3', 'cleared 1', 'wave 2 of 3', 'cleared 2', 'wave 3 of 3', 'cleared 3', 'won']);
    expect(run.log.filter((l) => l === 'foe down')).toHaveLength(10);
    expect(sim.world.get(findWaves(sim.world), Waves)!.phase).toBe('done');
    expect(sim.world.get(findByName(sim.world, 'player'), Health)!.hp).toBeGreaterThan(0);
    expect(sim.world.query(thirdPerson.Enemy).entities().filter((e) => alive(sim.world, e))).toEqual([]);
    // It used all three: locks (a dead target's lock passes to the next nearest by itself, so few are sent), swings that
    // landed, and steps away from swings.
    expect(bot.counts.locks).toBeGreaterThanOrEqual(3);
    expect(run.struck).toBeGreaterThanOrEqual(20);
    expect(bot.counts.dodges).toBeGreaterThan(0);
    // The pit fights back: some blows land, none kill.
    expect(run.hurt).toBeGreaterThan(0);
  }, 60_000);

  it('repeats exactly, and a fresh sim replaying the recording reaches the same state', async () => {
    const a = await headlessArena();
    const b = await headlessArena();
    const ra = play(a);
    const rb = play(b);
    expect(rb.ticks).toBe(ra.ticks);
    expect(b.hash()).toBe(a.hash());
    expect(await replayHash(a.recording(), ra.ticks)).toBe(a.hash());
  }, 60_000);

  it('ends in the same state when saved halfway and restored', async () => {
    const whole = await headlessArena();
    const wholeRun = play(whole);
    const half = Math.floor(wholeRun.ticks / 2);

    const first = await headlessArena();
    const bot = new ThirdPersonBot(thirdPerson);
    play(first, bot, half);
    const saved = first.snapshot();
    const restored = await headlessArena();
    restored.restore(saved);
    const rest = play(restored, bot);
    expect(rest.ticks).toBe(wholeRun.ticks);
    expect(restored.hash()).toBe(whole.hash());
  }, 60_000);
});
