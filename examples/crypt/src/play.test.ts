// The crypt played in Node by its scripted player (docs/design/E11-first-person-kit.md section 6): the acceptance for
// E11. The bot clears the chamber's three keepers, takes the key, opens the vault door and reaches the exit; the run
// repeats exactly, a fresh sim replaying its recording ends in the same state, and so does a run saved and restored.

import { describe, expect, it } from 'vitest';
import { type Sim } from 'display-engine/core';
import { findByName } from 'display-engine/content';
import { Died, DoorOpened, Health, PickedUp, PlayerDied } from 'display-engine/kit-common/sim';
import { Escaped } from './sim/game.ts';
import { firstPerson } from './first-person.ts';
import { CryptBot, type Send } from './bot.ts';
import { headlessCrypt, replayHash } from './headless.ts';

/** Ticks the run may take: two minutes at 60 a second. */
const LIMIT = 7200;
const make = headlessCrypt;

interface Run {
  log: string[];
  ticks: number;
  escaped: boolean;
}

/** Plays with the bot until `escaped` or the limit; `until` stops it early at a tick. */
function play(sim: Sim, bot = new CryptBot(), until = LIMIT): Run {
  const run: Run = { log: [], ticks: 0, escaped: false };
  const w = sim.world;
  const names = new Map([[findByName(w, 'ghoul-west'), 'ghoul-west'], [findByName(w, 'ghoul-east'), 'ghoul-east'],
    [findByName(w, 'caster'), 'caster']]);
  sim.on(Died, (e) => run.log.push(`died ${names.get(e.entity) ?? e.entity}`));
  sim.on(PickedUp, (e) => run.log.push(`took ${e.item || 'flask'}`));
  sim.on(DoorOpened, () => run.log.push('door'));
  sim.on(PlayerDied, () => run.log.push('player died'));
  sim.on(Escaped, () => { run.log.push('escaped'); run.escaped = true; });
  const send: Send = (type, data) => sim.send(type, data as never);
  while (!run.escaped && w.tick < until && !run.log.includes('player died')) {
    bot.step(w, send);
    sim.tick();
  }
  run.ticks = w.tick;
  return run;
}

describe('the crypt', () => {
  it('is played by the bot: three keepers fall, the key is taken, the door opens and the player escapes', async () => {
    const sim = await make();
    const run = play(sim);
    const deaths = run.log.filter((l) => l.startsWith('died')).sort();
    expect(deaths).toEqual(['died caster', 'died ghoul-east', 'died ghoul-west']);
    const after = run.log.filter((l) => !l.startsWith('died'));
    expect(after).toEqual(['took crypt-key', 'door', 'escaped']);
    // Every keeper fell before the key was taken.
    expect(run.log.indexOf('took crypt-key')).toBe(3);
    expect(sim.world.get(findByName(sim.world, 'player'), Health)!.hp).toBeGreaterThan(0);
    expect(sim.world.query(firstPerson.enemy.Enemy).entities()).toHaveLength(0);
  }, 60_000);

  it('repeats exactly, and a fresh sim replaying the recording reaches the same state', async () => {
    const a = await make();
    const b = await make();
    const ra = play(a);
    const rb = play(b);
    expect(rb.ticks).toBe(ra.ticks);
    expect(b.hash()).toBe(a.hash());

    expect(await replayHash(a.recording(), ra.ticks)).toBe(a.hash());
  }, 60_000);

  it('ends in the same state when saved halfway and restored', async () => {
    const whole = await make();
    const wholeRun = play(whole);
    const half = Math.floor(wholeRun.ticks / 2);

    const first = await make();
    const bot = new CryptBot();
    play(first, bot, half);
    const saved = first.snapshot();
    const restored = await make();
    restored.restore(saved);
    const rest = play(restored, bot);
    expect(rest.ticks).toBe(wholeRun.ticks);
    expect(restored.hash()).toBe(whole.hash());
  }, 60_000);
});
