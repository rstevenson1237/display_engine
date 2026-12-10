// The arena's own rules (docs/design/E13-third-person-kit.md section 4): waves. Everything else comes from the kits and
// the level's rules in content/levels/pit.kdl. Each `wave` record rests a while, then sends its groups through the
// gates one at a time; when every enemy it sent is dead it is cleared, and clearing the last wins the arena.

import { Quaternion, Vector3 } from 'three';
import {
  defineComponent, defineEvent, defineKind, defineResource, defineSystem, sameAtan2, sameHypot, setYaw, t, Transform, type Entity, type Plugin, type World,
} from 'display-engine/core';
import { contentOf, LevelLoaded } from 'display-engine/content';
import { alive, PlayerDied } from 'display-engine/kit-common/sim';

/** One wave of the arena: how long it rests before it comes, and its groups. */
export const WaveKind = defineKind('wave', {
  order: t.int(1),
  /** Seconds of quiet before its first enemy appears. */
  rest: t.num(3),
  groups: t.list(t.struct({
    prefab: t.ref('prefab'),
    count: t.int(1),
    /** The `arena-gate` it comes through. */
    gate: t.str(''),
    /** Seconds between one of the group and the next. */
    every: t.num(1),
  }, { args: ['prefab'] }), { each: 'group' }),
});

/** Where a wave's groups come in. Enemies appear a metre inside it, facing the middle. */
export const ArenaGate = defineComponent('ArenaGate', { name: t.str() }, { args: ['name'] });

/** The waves so far: the current wave's number (0 before the first), its phase and what it has still to send. */
export const Arena = defineResource('Arena', {
  wave: t.int(0),
  phase: t.oneOf('rest', 'fight', 'won', 'lost'),
  /** Seconds of rest left; below 0 until the first wave's rest is read. */
  left: t.num(-1),
  queue: t.list(t.struct({ prefab: t.str(), gate: t.str(), wait: t.num(0) })),
  sent: t.list(t.entity()),
});

/** A wave's first enemies are on their way. */
export const WaveStarted = defineEvent('wave-started', { wave: t.int(0), waves: t.int(0) });
/** Every enemy of a wave is dead. */
export const WaveCleared = defineEvent('wave-cleared', { wave: t.int(0) });
/** The last wave is cleared. */
export const ArenaWon = defineEvent('arena-won', {});

const EPSILON = 1e-9;

/** The wave records in order. */
export function wavesOf(world: World) {
  const content = contentOf(world).content;
  return content.ids(WaveKind).map((id) => content.get(WaveKind, id)).sort((a, b) => a.order - b.order);
}

function gateAt(world: World, name: string): Vector3 {
  for (const e of world.query(ArenaGate, Transform)) {
    if (world.get(e, ArenaGate)!.name !== name) continue;
    const p = world.get(e, Transform)!.position;
    const d = sameHypot(p.x, p.z);
    return d > 1 ? new Vector3(p.x * (1 - 1 / d), 0, p.z * (1 - 1 / d)) : new Vector3(p.x, 0, p.z);
  }
  throw new Error(`the arena has no gate "${name}"`);
}

function send(world: World, prefab: string, gate: string): Entity {
  const at = gateAt(world, gate);
  const facing = setYaw(new Quaternion(), sameAtan2(-at.x, -at.z));
  return world.instantiate(prefab, Transform.with({ position: at, rotation: facing }));
}

export const arenaSystem = defineSystem({
  name: 'arena',
  stage: 'before',
  run(world, dt) {
    const a = world.resource(Arena);
    // A level loaded afresh, as "Fight again" does, starts the waves over.
    if (world.events(LevelLoaded).length > 0) {
      a.wave = 0;
      a.phase = 'rest';
      a.left = -1;
      a.queue = [];
      a.sent = [];
    }
    if (a.phase === 'won' || a.phase === 'lost') return;
    if (world.events(PlayerDied).length > 0) { a.phase = 'lost'; return; }
    const waves = wavesOf(world);
    if (waves.length === 0) return;
    if (a.phase === 'rest') {
      if (a.left < 0) a.left = waves[a.wave]!.rest;
      a.left -= dt;
      if (a.left > EPSILON) return;
      const wave = waves[a.wave]!;
      a.wave += 1;
      a.phase = 'fight';
      a.left = 0;
      a.sent = [];
      a.queue = wave.groups.flatMap((g) =>
        Array.from({ length: g.count }, (_, i) => ({ prefab: g.prefab, gate: g.gate, wait: i * g.every })));
      world.emit(WaveStarted, { wave: a.wave, waves: waves.length });
    }
    // Fighting: send what is due, then see whether the wave is over.
    const waiting: typeof a.queue = [];
    for (const q of a.queue) {
      q.wait -= dt;
      if (q.wait > EPSILON) waiting.push(q);
      else a.sent.push(send(world, q.prefab, q.gate));
    }
    a.queue = waiting;
    if (a.queue.length > 0 || a.sent.some((e) => alive(world, e))) return;
    world.emit(WaveCleared, { wave: a.wave });
    a.sent = [];
    if (a.wave >= waves.length) {
      a.phase = 'won';
      world.emit(ArenaWon, {});
      return;
    }
    a.phase = 'rest';
    a.left = waves[a.wave]!.rest;
  },
});

export const arena: Plugin = {
  name: 'arena',
  requires: ['kit-tps'],
  components: [ArenaGate],
  resources: [Arena],
  kinds: [WaveKind],
  events: [WaveStarted, WaveCleared, ArenaWon],
  systems: [arenaSystem],
};
