// Sight and hearing (docs/design/E10-navigation-and-ai.md section 3.4).

import { Vector3 } from 'three';
import {
  defineComponent, defineEvent, sameCos, sameHypot, t, Transform, type Entity, type World,
} from '../core/index.ts';
import { defineAction } from '../content/index.ts';

const deg = (d: number): number => (d * Math.PI) / 180;

/** Sees `noticeable` things in a cone in front of the entity (+z turned by its rotation). */
export const Sight = defineComponent('Sight', {
  range: t.num(12),
  fov: t.angle(deg(110)),
  /** Height of the eye above the entity's origin. */
  eye: t.num(1.6),
  /** Ticks between checks. Watchers are staggered by entity index. */
  every: t.int(3),
  /** Sight ignores things of its own team; 0 is no team. */
  team: t.int(0),
  seen: t.list(t.entity()).state(),
});

/** Hears `noise` events within `range` and the noise's loudness. */
export const Hearing = defineComponent('Hearing', {
  range: t.num(12),
  heard: t.entity(),
  heardAt: t.vec3().state(),
  heardTick: t.int(-1).state(),
});

/** Something sight can notice. */
export const Noticeable = defineComponent('Noticeable', {
  /** The height looked at, above the entity's origin. */
  eye: t.num(1),
  team: t.int(0),
});

/** `entity` began to see `target`. */
export const Spotted = defineEvent('spotted', { entity: t.entity(), target: t.entity() });
/** `entity` no longer sees `target`. */
export const Lost = defineEvent('lost', { entity: t.entity(), target: t.entity() });
/** A noise, heard as far as `loudness` metres. */
export const Noise = defineEvent('noise', { source: t.entity(), at: t.vec3(), loudness: t.num(10) });
/** `entity` heard a noise from `source`. */
export const Heard = defineEvent('heard', { entity: t.entity(), source: t.entity() });

/** Raises a noise at a point. */
export function makeNoise(world: World, at: Vector3, loudness: number, source: Entity = 0): void {
  world.emit(Noise, { source, at: at.clone(), loudness });
}

/** A level rule makes a noise at an entity. */
export const MakeNoise = defineAction('make-noise', { entity: t.entity(), loudness: t.num(10) }, (world, data, context) => {
  const e = context.entity(data['entity'] as string);
  const at = e === 0 ? undefined : world.get(e, Transform)?.position;
  if (at !== undefined) makeNoise(world, at, data['loudness'] as number, e);
}, { args: ['entity'] });

/** Whether the line between two points is clear, ignoring the two entities at its ends. */
export type LineCheck = (world: World, from: Vector3, to: Vector3, self: Entity, target: Entity) => boolean;

const eye = new Vector3(), aim = new Vector3(), forward = new Vector3();

/** True when `target` is in `entity`'s sight cone and nothing is in the way. */
export function canSee(world: World, entity: Entity, target: Entity, clear: LineCheck): boolean {
  const s = world.get(entity, Sight), n = world.get(target, Noticeable);
  const from = world.get(entity, Transform), to = world.get(target, Transform);
  if (s === undefined || n === undefined || from === undefined || to === undefined || entity === target) return false;
  if (s.team !== 0 && s.team === n.team) return false;
  eye.copy(from.position).setY(from.position.y + s.eye);
  aim.copy(to.position).setY(to.position.y + n.eye);
  const dx = aim.x - eye.x, dy = aim.y - eye.y, dz = aim.z - eye.z;
  const d = sameHypot(dx, dy, dz);
  if (d > s.range) return false;
  if (d > 1e-6) {
    forward.set(0, 0, 1).applyQuaternion(from.rotation);
    const flat = sameHypot(dx, dz);
    // The cone is judged on the ground plane, so looking up or down a stair does not hide a target.
    if (flat > 1e-6 && (forward.x * dx + forward.z * dz) / (flat * sameHypot(forward.x, forward.z) || 1) < sameCos(s.fov / 2)) {
      return false;
    }
  }
  return clear(world, eye, aim, entity, target);
}

/** Runs sight and hearing for one tick. */
export function sense(world: World, clear: LineCheck): void {
  const targets = world.query(Noticeable, Transform).entities();
  for (const e of world.query(Sight, Transform)) {
    const s = world.get(e, Sight)!;
    const every = Math.max(1, s.every);
    if ((world.tick + (e & 0xfffff)) % every !== 0) continue;
    const now: Entity[] = [];
    for (const target of targets) if (canSee(world, e, target, clear)) now.push(target);
    for (const target of now) if (!s.seen.includes(target)) world.emit(Spotted, { entity: e, target });
    for (const target of s.seen) if (!now.includes(target)) world.emit(Lost, { entity: e, target });
    s.seen = now;
  }
  const noises = world.events(Noise);
  if (noises.length === 0) return;
  for (const e of world.query(Hearing, Transform)) {
    const h = world.get(e, Hearing)!;
    const p = world.get(e, Transform)!.position;
    for (const noise of noises) {
      if (noise.source === e) continue;
      if (p.distanceTo(noise.at) > Math.min(h.range, noise.loudness)) continue;
      h.heard = noise.source;
      h.heardAt.copy(noise.at);
      h.heardTick = world.tick;
      world.emit(Heard, { entity: e, source: noise.source });
    }
  }
}
