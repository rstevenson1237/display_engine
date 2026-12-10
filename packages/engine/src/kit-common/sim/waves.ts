// Waves of enemies (kit review, 2026-12-10; first written for the arena in E13). `wave` records, in `order`, each rest
// a while and then send their groups through named gates, one every `every` seconds; when every enemy a wave sent is
// dead it is cleared, and clearing the last raises `waves-done`. An entity with `waves` runs them: its state is the
// wave under way, so a level loaded afresh starts over, and saves keep it.

import { Quaternion, Vector3 } from 'three';
import {
  defineComponent, defineEvent, defineKind, defineSystem, sameAtan2, sameHypot, setYaw, t, Transform, type Entity,
  type World,
} from '../../core/index.ts';
import { contentOf } from '../../content/index.ts';
import { PlayerDied, Spawned } from './components.ts';
import { alive } from './health.ts';

/** One wave: its place in its set, how long it rests before it comes, and its groups. */
export const WaveKind = defineKind('wave', {
  /** The `waves` entity whose `set` names this one runs it. */
  set: t.str(''),
  order: t.int(1),
  /** Seconds of quiet before its first enemy appears. */
  rest: t.num(3),
  groups: t.list(t.struct({
    prefab: t.ref('prefab'),
    count: t.int(1),
    /** The `wave-gate` it comes through. */
    gate: t.str(''),
    /** Seconds between one of the group and the next. */
    every: t.num(1),
  }, { args: ['prefab'] }), { each: 'group' }),
});

/** Where a wave's groups come in: `inset` metres from the gate towards the `waves` entity, facing it. */
export const WaveGate = defineComponent('WaveGate', { name: t.str(), inset: t.num(0) }, { args: ['name'] });

/** Runs the `wave` records of its `set`. Stops when a player dies, unless `past-death`. */
export const Waves = defineComponent('Waves', {
  set: t.str(''),
  /** While false it waits; a rule or game code can set it. */
  active: t.bool(true),
  pastDeath: t.bool(false),
  /** The wave under way, counting from 1; 0 before the first. */
  wave: t.int(0).state(),
  phase: t.oneOf('rest', 'fight', 'done', 'stopped').state(),
  /** Seconds of rest left; below 0 until the next wave's rest is read. */
  left: t.num(-1).state(),
  queue: t.list(t.struct({ prefab: t.str(), gate: t.str(), wait: t.num(0) })).state(),
  sent: t.list(t.entity()).state(),
});

/** A wave's first enemies are on their way. */
export const WaveStarted = defineEvent('wave-started', { waves: t.entity(), wave: t.int(0), of: t.int(0) });
/** Every enemy of a wave is dead. */
export const WaveCleared = defineEvent('wave-cleared', { waves: t.entity(), wave: t.int(0) });
/** The last wave of a set is cleared. */
export const WavesDone = defineEvent('waves-done', { waves: t.entity() });

const EPSILON = 1e-9;

/** The wave records of a set, in order. */
export function wavesOf(world: World, set = '') {
  const content = contentOf(world).content;
  return content.ids(WaveKind).map((id) => content.get(WaveKind, id)).filter((w) => w.set === set)
    .sort((a, b) => a.order - b.order);
}

/** The first entity with `waves`, or 0: for HUDs and checks. */
export function findWaves(world: World, set?: string): Entity {
  for (const e of world.query(Waves)) if (set === undefined || world.get(e, Waves)!.set === set) return e;
  return 0;
}

function send(world: World, director: Entity, prefab: string, gate: string): Entity {
  const centre = world.get(director, Transform)?.position ?? new Vector3();
  for (const e of world.query(WaveGate, Transform)) {
    const g = world.get(e, WaveGate)!;
    if (g.name !== gate) continue;
    const p = world.get(e, Transform)!.position;
    const dx = centre.x - p.x, dz = centre.z - p.z;
    const d = sameHypot(dx, dz);
    const k = d > g.inset && d > 0 ? g.inset / d : 0;
    const at = new Vector3(p.x + dx * k, p.y, p.z + dz * k);
    const facing = setYaw(new Quaternion(), sameAtan2(centre.x - at.x, centre.z - at.z));
    const made = world.instantiate(prefab, Transform.with({ position: at, rotation: facing }));
    world.emit(Spawned, { spawner: director, entity: made });
    return made;
  }
  throw new Error(`waves: no wave-gate "${gate}" in this level`);
}

export const wavesSystem = defineSystem({
  name: 'waves',
  stage: 'before',
  run(world, dt) {
    const died = world.events(PlayerDied).length > 0;
    for (const e of world.query(Waves)) {
      const a = world.get(e, Waves)!;
      if (a.phase === 'done' || a.phase === 'stopped' || !a.active) continue;
      if (died && !a.pastDeath) { a.phase = 'stopped'; continue; }
      const waves = wavesOf(world, a.set);
      if (a.wave >= waves.length && a.phase === 'rest') continue;
      if (a.phase === 'rest') {
        if (a.left < 0) a.left = waves[a.wave]!.rest;
        a.left -= dt;
        if (a.left > EPSILON) continue;
        const wave = waves[a.wave]!;
        a.wave += 1;
        a.phase = 'fight';
        a.left = 0;
        a.sent = [];
        a.queue = wave.groups.flatMap((g) =>
          Array.from({ length: g.count }, (_, i) => ({ prefab: g.prefab, gate: g.gate, wait: i * g.every })));
        world.emit(WaveStarted, { waves: e, wave: a.wave, of: waves.length });
      }
      // Fighting: send what is due, then see whether the wave is over.
      const waiting: typeof a.queue = [];
      for (const q of a.queue) {
        q.wait -= dt;
        if (q.wait > EPSILON) waiting.push(q);
        else a.sent.push(send(world, e, q.prefab, q.gate));
      }
      a.queue = waiting;
      if (a.queue.length > 0 || a.sent.some((s) => alive(world, s))) continue;
      world.emit(WaveCleared, { waves: e, wave: a.wave });
      a.sent = [];
      if (a.wave >= waves.length) {
        a.phase = 'done';
        world.emit(WavesDone, { waves: e });
        continue;
      }
      a.phase = 'rest';
      a.left = waves[a.wave]!.rest;
    }
  },
});
