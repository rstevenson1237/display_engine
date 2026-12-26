// The skirmish in Node (docs/design/E14-strategy-kit.md section 6): the acceptance for E14. Fifty a side fight to the
// same result every time within the tick budget; two computer opponents play the whole skirmish to a winner the same
// way every time, and the same after a save and restore; the drill is won with player commands, and its recording
// replays to the same state.

import { describe, expect, it } from 'vitest';
import { type Sim } from 'display-engine/core';
import { findByName } from 'display-engine/content';
import { alive, Died, Team } from 'display-engine/kit-common/sim';
import { Built, MatchOver, RtsBuild, RtsOrder, RtsTrain, Trained } from 'display-engine/contracts/strategy/sim';
import { headlessSkirmish, replayHash } from './headless.ts';
import { strategy } from './strategy.ts';

const TICKS_PER_MINUTE = 30 * 60;

interface Run { winner: string; ticks: number; deaths: number; built: string[]; trained: number; times: number[] }

function play(sim: Sim, limit: number, each?: (sim: Sim) => void): Run {
  const run: Run = { winner: '', ticks: 0, deaths: 0, built: [], trained: 0, times: [] };
  sim.on(MatchOver, (m) => { run.winner = m.winner === '' ? '(none)' : m.winner; });
  sim.on(Died, () => { run.deaths++; });
  sim.on(Built, (b) => { run.built.push(`${b.side} ${b.type}`); });
  sim.on(Trained, () => { run.trained++; });
  while (run.winner === '' && sim.world.tick < limit) {
    each?.(sim);
    const t0 = performance.now();
    sim.tick();
    run.times.push(performance.now() - t0);
  }
  run.ticks = sim.world.tick;
  return run;
}

const both = (sim: Sim): Sim => {
  for (const e of sim.world.query(strategy.Side)) sim.world.get(e, strategy.Side)!['ai'] = 'normal';
  return sim;
};

describe('the battle: fifty a side', () => {
  it('runs to the same winner every time, within the tick budget', async () => {
    const a = await headlessSkirmish('battle');
    expect(strategy.limit(a.world, 'blue').used).toBe(50);
    expect(strategy.limit(a.world, 'red').used).toBe(50);
    const ra = play(a, 10 * TICKS_PER_MINUTE);
    const b = await headlessSkirmish('battle');
    const rb = play(b, 10 * TICKS_PER_MINUTE);
    const sorted = [...ra.times].sort((x, y) => x - y);
    const mean = sorted.reduce((s, x) => s + x, 0) / sorted.length;
    const p99 = sorted[Math.floor(sorted.length * 0.99)]!;
    console.log(`battle: ${ra.winner} won at tick ${ra.ticks}, ${ra.deaths} died; tick mean ${mean.toFixed(2)} ms, p99 ${p99.toFixed(2)} ms`);
    expect(['blue', 'red']).toContain(ra.winner);
    expect(ra.deaths).toBeGreaterThanOrEqual(50);
    expect(rb.winner).toBe(ra.winner);
    expect(rb.ticks).toBe(ra.ticks);
    expect(b.hash()).toBe(a.hash());
    // The budget: a tick at 30 a second has 33 ms; the sim takes well under a third of it.
    expect(mean).toBeLessThan(10);
    expect(p99).toBeLessThan(33);
  }, 120_000);
});

describe('the skirmish: two computer opponents', () => {
  it('each builds and trains an army; one wins inside twenty minutes, the same way every time', async () => {
    const a = both(await headlessSkirmish());
    const ra = play(a, 20 * TICKS_PER_MINUTE);
    console.log(`skirmish: ${ra.winner} won at ${(ra.ticks / TICKS_PER_MINUTE).toFixed(1)} min; built ${ra.built.join(', ')}; trained ${ra.trained}`);
    expect(['blue', 'red']).toContain(ra.winner);
    expect(ra.built).toContain('blue barracks');
    expect(ra.built).toContain('red barracks');
    expect(ra.trained).toBeGreaterThanOrEqual(16);
    const b = both(await headlessSkirmish());
    const rb = play(b, 20 * TICKS_PER_MINUTE);
    expect(rb.winner).toBe(ra.winner);
    expect(rb.ticks).toBe(ra.ticks);
    expect(b.hash()).toBe(a.hash());
  }, 300_000);

  it('ends in the same state when saved halfway and restored', async () => {
    const whole = both(await headlessSkirmish());
    const wr = play(whole, 20 * TICKS_PER_MINUTE);
    const first = both(await headlessSkirmish());
    play(first, Math.floor(wr.ticks / 2));
    const restored = await headlessSkirmish();
    restored.restore(first.snapshot());
    const rr = play(restored, 20 * TICKS_PER_MINUTE);
    expect(rr.winner).toBe(wr.winner);
    expect(rr.ticks).toBe(wr.ticks);
    expect(restored.hash()).toBe(whole.hash());
  }, 300_000);
});

/** The drill played with player commands, as the browser check plays it with the mouse and keys. */
function drillPlayer(sim: Sim): void {
  const w = sim.world;
  const tick = w.tick;
  const own = (pred: (e: number) => boolean) => w.query(strategy.Unit).entities().filter((e) => w.get(e, Team)?.name === 'blue' && pred(e));
  const soldiers = () => own((e) => w.get(e, strategy.Unit)!['type'] === 'soldier');
  if (tick === 5) {
    const worker = own((e) => w.get(e, strategy.Unit)!['type'] === 'worker')[0]!;
    const spot = strategy.canPlace(w, 'barracks', -12, -30);
    if (!spot.ok) throw new Error(`the drill's barracks spot is not free: ${spot.reason}`);
    sim.send(RtsBuild, { units: [worker], type: 'barracks', x: spot.x, z: spot.z });
    sim.send(RtsOrder, { units: soldiers(), order: 'move', x: -4, z: -8 });
  }
  const barracks = w.query(strategy.Producer).entities().find((e) => w.get(e, Team)?.name === 'blue' && (w.get(e, strategy.Producer)!['types'] as string[]).includes('soldier'));
  if (barracks !== undefined && tick % 30 === 0 && strategy.building(w, barracks)!.queue.length === 0) {
    sim.send(RtsTrain, { building: barracks, type: 'soldier' });
  }
  if (tick === 30 * 50) sim.send(RtsOrder, { units: soldiers(), order: 'attack-move', x: 20, z: 18 });
}

describe('the drill', () => {
  it('is won with player commands: build, train, attack-move; the recording replays', async () => {
    const sim = await headlessSkirmish('drill');
    const run = play(sim, 4 * TICKS_PER_MINUTE, drillPlayer);
    console.log(`drill: ${run.winner} at tick ${run.ticks}; built ${run.built.join(', ')}; trained ${run.trained}`);
    expect(run.built).toContain('blue barracks');
    expect(run.trained).toBeGreaterThanOrEqual(1);
    expect(run.winner).toBe('blue');
    expect(alive(sim.world, findByName(sim.world, 'outpost'))).toBe(false);
    expect(await replayHash(sim.recording(), run.ticks, 'drill')).toBe(sim.hash());
  }, 120_000);
});
