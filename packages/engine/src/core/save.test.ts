// E15 core checks (docs/design/E15-save-load-replay.md section 5): versions and migration, restoring across content
// changes, save files, the recorder and replay bundles, and live input.

import { describe, expect, it } from 'vitest';
import { createSim, type Sim } from './sim.ts';
import { defineCommand, defineComponent, defineResource, t } from './schema.ts';
import { defineSystem } from './schedule.ts';
import { type Plugin } from './plugin.ts';
import { type Snapshot } from './snapshot.ts';
import { makeSave, readSave, loadSave } from './save.ts';
import { playBundle, readBundle, Recorder } from './replay.ts';

const Push = defineCommand('push', { amount: t.num(1) });
const Counter = defineComponent('Counter', { value: t.num().state(), step: t.num(1) });
const Score = defineResource('Score', { total: t.num().state() });

/** A game where commands and random numbers change counters, so a wrong command or order shows in the hash. */
function game(extra: Partial<Plugin> = {}): Plugin {
  const C = (extra.components?.[0] ?? Counter) as typeof Counter;
  const P = (extra.commands?.[0] ?? Push) as typeof Push;
  const S = (extra.resources?.[0] ?? Score) as typeof Score;
  return {
    name: 'game',
    components: [C],
    commands: [P],
    resources: [S],
    systems: [defineSystem({
      name: 'count', stage: 'step',
      run(w) {
        const pushed = w.commands(P).reduce((sum, c) => sum + c.data.amount, 0);
        for (const e of w.query(C).entities()) {
          const c = w.get(e, C)!;
          c.value += c.step * (1 + pushed) + w.random();
          w.resource(S).total += c.value;
        }
      },
    })],
    ...extra,
  };
}

function make(content = 'c1', plugins: Plugin[] = [game()]): Sim {
  const sim = createSim({ plugins, content: { hash: content }, seed: 3 });
  sim.world.spawn(Counter.with({ step: 2 }));
  sim.world.spawn(Counter.with({ step: 0.5 }));
  return sim;
}

describe('versions and migration', () => {
  it('refuses a version with a missing step at definition', () => {
    expect(() => defineComponent('Bad', { a: t.num() }, { version: 3, migrate: { 1: (d) => d } }))
      .toThrow(/no migrate step from version 2/);
    expect(() => defineResource('R', { a: t.num() }, { version: 0 })).toThrow(/whole number from 1/);
  });

  it('runs component, resource, command and plugin-save steps in order, and reads format 1 snapshots', () => {
    const old = make();
    old.send(Push, { amount: 2 });
    const snap = old.snapshot();
    expect(snap.versions).toEqual({});
    // Pretend the save is from before: format 1, Counter's "value" was called "count", Score's total was halved.
    const v1 = JSON.parse(JSON.stringify(snap)) as Snapshot & { versions?: unknown };
    v1.format = 1;
    delete (v1 as { versions?: unknown }).versions;
    for (const row of v1.components['Counter']!) {
      const data = row[1] as Record<string, number>;
      data['count'] = data['value']!;
      delete data['value'];
    }
    (v1.resources['Score'] as Record<string, number>)['total'] = 0;
    v1.commands.pending[0]![4] = { size: 2 };
    v1.plugins['extra'] = { n: 1 };

    const Counter2 = defineComponent('Counter', { value: t.num().state(), step: t.num(1) }, {
      version: 3,
      migrate: { 1: (d) => ({ ...d, value: d['count']!, count: null }), 2: (d) => ({ value: d['value']!, step: d['step']! }) },
    });
    const Score2 = defineResource('Score', { total: t.num().state() }, { version: 2, migrate: { 1: (d) => ({ total: 7 }) } });
    const Push2 = defineCommand('push', { amount: t.num(1) }, { version: 2, migrate: { 1: (d) => ({ amount: d['size']! }) } });
    let loaded: unknown;
    const extra: Plugin = {
      name: 'extra', saveVersion: 2, migrateSave: { 1: (d) => ({ ...(d as object), m: 2 }) },
      save: () => ({}), load: (_sim, data) => { loaded = data; },
    };
    const sim = createSim({
      plugins: [game({ components: [Counter2], resources: [Score2], commands: [Push2] }), extra], content: { hash: 'c1' }, seed: 3,
    });
    const report = sim.restore(v1);
    expect(report.migrated.sort()).toEqual(['command:push 1→2', 'component:Counter 1→3', 'plugin:extra 1→2', 'resource:Score 1→2']);
    expect(report.contentChanged).toBe(false);
    expect(loaded).toEqual({ n: 1, m: 2 });
    expect(sim.world.resource(Score2).total).toBe(7);
    expect(sim.snapshot().versions).toEqual({ 'component:Counter': 3, 'resource:Score': 2, 'command:push': 2, 'plugin:extra': 2 });

    // The migrated game runs on exactly as the original would have.
    old.tick(5);
    const counters = (s: Sim) => s.world.query(Counter2).entities().map((e) => s.world.get(e, Counter2)!.value);
    sim.tick(5);
    expect(counters(sim)).toEqual(old.world.query(Counter).entities().map((e) => old.world.get(e, Counter)!.value));
  });

  it('refuses a newer version, and unknown names unless content may change', () => {
    const sim = make();
    const snap = sim.snapshot();
    expect(() => make().restore({ ...snap, versions: { 'component:Counter': 9 } })).toThrow(/newer build/);
    const withGhost: Snapshot = { ...snap, components: { ...snap.components, Ghost: [[1, {}]] }, resources: { ...snap.resources, Old: {} } };
    expect(() => make().restore(withGhost)).toThrow(/component "Ghost", which no plugin defines/);
    const report = make().restore(withGhost, { content: 'changed' });
    expect(report.dropped).toEqual(['component:Ghost', 'resource:Old']);
  });
});

describe('restoring with changed content', () => {
  it('needs content: changed, and reports it', () => {
    const a = make('aaa');
    const b = make('bbb');
    expect(() => b.restore(a.snapshot())).toThrow(/made with content aaa/);
    const report = b.restore(a.snapshot(), { content: 'changed' });
    expect(report.contentChanged).toBe(true);
    let seen: boolean | undefined;
    const watcher: Plugin = { name: 'watch', restored: (_s, r) => { seen = r.contentChanged; } };
    make('ccc', [game(), watcher]).restore(a.snapshot(), { content: 'changed' });
    expect(seen).toBe(true);
  });
});

describe('save files', () => {
  it('round-trips through JSON and loads into another sim', () => {
    const sim = make();
    sim.tick(10);
    const save = JSON.parse(JSON.stringify(makeSave(sim, { game: 'test' }))) as unknown;
    const read = readSave(save, 'test');
    expect(read).toMatchObject({ game: 'test', tick: 10, level: '', label: 'tick 10' });
    const other = make('newer');
    expect(loadSave(other, read).contentChanged).toBe(true);
    sim.tick(10);
    other.tick(10);
    expect(other.hash().length).toBe(16);
    expect(other.world.resource(Score).total).toBe(sim.world.resource(Score).total);
  });

  it('refuses files that are not saves, or from another game', () => {
    expect(() => readSave({ kind: 'x' })).toThrow(/not a saved game/);
    const save = makeSave(make(), { game: 'a' });
    expect(() => readSave(save, 'b')).toThrow(/from "a", not "b"/);
    expect(() => readSave({ ...save, format: 9 })).toThrow(/format 9/);
  });
});

describe('the recorder and replay bundles', () => {
  it('replays from a mid-run mark to the same hash, without doubling commands pending at the mark', () => {
    const sim = make();
    const recorder = new Recorder(sim, { every: 7 });
    for (let i = 0; i < 20; i++) { if (i % 3 === 0) sim.send(Push, { amount: i }); sim.tick(); }
    sim.send(Push, { amount: 5 }); // pending at the mark: it must come from the snapshot, not the command list
    recorder.mark();
    for (let i = 0; i < 40; i++) {
      if (i % 4 === 1) sim.send(Push, { amount: i / 2 });
      sim.tick();
      recorder.afterTicks();
    }
    const bundle = readBundle(JSON.parse(JSON.stringify(recorder.bundle('test', 'why'))));
    expect(bundle).toMatchObject({ game: 'test', note: 'why', seed: 3, tickRate: 60, content: 'c1' });
    expect(bundle.start.tick).toBe(20);
    expect(bundle.commands.every(([tick]) => tick > 20)).toBe(true);
    expect(bundle.checkpoints.map(([tick]) => tick)).toEqual([27, 34, 41, 48, 55]);
    expect(bundle.end.tick).toBe(60);

    const fresh = createSim({ plugins: [game()], content: { hash: 'c1' }, seed: 3 });
    expect(playBundle(fresh, bundle)).toEqual({ tick: 60, hash: sim.hash(), matches: true, firstMismatch: null });

    // A changed command shows at the first checkpoint after it.
    const changed = { ...bundle, commands: bundle.commands.map((c, i) => (i === 3 ? [c[0], c[1], c[2], { amount: 99 }] : c)) } as typeof bundle;
    const tick = changed.commands[3]![0];
    const result = playBundle(createSim({ plugins: [game()], content: { hash: 'c1' }, seed: 3 }), changed);
    expect(result.matches).toBe(false);
    expect(result.firstMismatch).toBe(bundle.checkpoints.find(([t]) => t > tick)![0]);
  });

  it('refuses another seed, tick rate or content, and files that are not bundles', () => {
    const sim = make();
    const recorder = new Recorder(sim);
    expect(() => recorder.bundle('x')).toThrow(/no recording yet/);
    recorder.mark();
    sim.tick(3);
    const bundle = recorder.bundle('x');
    expect(() => playBundle(createSim({ plugins: [game()], content: { hash: 'c1' }, seed: 4 }), bundle)).toThrow(/seed 3/);
    expect(() => playBundle(createSim({ plugins: [game()], content: { hash: 'c1' }, seed: 3, tickRate: 30 }), bundle)).toThrow(/60 ticks/);
    expect(() => playBundle(createSim({ plugins: [game()], content: { hash: 'c2' }, seed: 3 }), bundle)).toThrow(/made with content c1/);
    expect(() => readBundle({ kind: 'display-engine-save' })).toThrow(/not a replay bundle/);
  });
});

describe('live input', () => {
  it('drops sent commands while off, and still queues replayed ones', () => {
    const sim = make();
    sim.liveInput = false;
    sim.send(Push, { amount: 3 });
    expect(sim.dropped).toBe(1);
    sim.replay([[0, 0, 'push', { amount: 3 }]]);
    sim.tick();
    sim.liveInput = true;
    const other = make();
    other.send(Push, { amount: 3 });
    other.tick();
    expect(sim.hash()).toBe(other.hash());
  });
});
