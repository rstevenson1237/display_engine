// The sandbox's rules: entities walk a patrol path. Every number lives in content/.

import { Vector3 } from 'three';
import {
  defineCommand, defineComponent, defineKind, defineSystem, sameAtan2, sameHypot, setYaw, t, Transform, type Plugin,
} from 'display-engine/core';
import { setAnimation } from 'display-engine/scene';
import { CharacterBody } from 'display-engine/physics';

/** Walk to each point in turn at `speed` metres a second, waiting `wait` seconds at each. */
export const Patrol = defineComponent('Patrol', {
  points: t.list(t.vec3(), { each: 'point' }),
  speed: t.num(1),
  wait: t.num(0),
  next: t.int(0).state(),
  waitLeft: t.num(0).state(),
});

/** Where the sandbox's camera orbits, until phase E4 brings camera rigs. */
export const Orbit = defineKind('orbit', {
  radius: t.num(3),
  height: t.num(1.2),
  targetHeight: t.num(0.6),
  angle: t.angle(0),
  fov: t.num(70),
});

/** The stress page's movers: how many to a row and how far apart. */
export const Stress = defineKind('stress', {
  prefab: t.ref('prefab'),
  spacing: t.num(1),
  perRow: t.int(40),
});

/** Walks the way its player's last `walk` command said, at `speed` metres a second. */
export const Walker = defineComponent('Walker', {
  speed: t.num(1),
  player: t.int(0),
  dirX: t.num(0).state(),
  dirZ: t.num(0).state(),
});

/** A player's walking direction on the ground, length at most 1. The page sends it when the direction changes. */
export const Walk = defineCommand('walk', { x: t.num(0), z: t.num(0) });

/** A player's jump. Only a walker with a character body jumps (E5 design note 6). */
export const Jump = defineCommand('jump', {});

/** The rigs that the camera key steps through, in order (E4 design note 4). */
export const CameraCycle = defineKind('camera-cycle', {
  rigs: t.list(t.str()),
});

/** A small picture for a menu, one character a pixel: `#` is ink, `+` is the lighter colour, and anything else is clear (E26). */
export const Icon = defineKind('icon', {
  rows: t.list(t.str()),
});

/** The colours of the icons in one look of the game. */
export const IconStyle = defineKind('icon-style', {
  ink: t.color('#000000'),
  light: t.color('#ffffff'),
});

const toward = new Vector3();
const UP = new Vector3(0, 1, 0);

export const patrolSystem = defineSystem({
  name: 'patrol',
  stage: 'step',
  run(world, dt) {
    for (const e of world.query(Patrol, Transform)) {
      const p = world.get(e, Patrol)!;
      if (p.points.length === 0) continue;
      if (p.waitLeft > 0) {
        p.waitLeft = Math.max(0, p.waitLeft - dt);
        setAnimation(world, e, 'idle');
        continue;
      }
      const tr = world.get(e, Transform)!;
      const target = p.points[p.next % p.points.length]!;
      toward.subVectors(target, tr.position).setY(0);
      const distance = toward.length();
      const step = p.speed * dt;
      if (distance <= step) {
        tr.position.set(target.x, tr.position.y, target.z);
        p.next = (p.next + 1) % p.points.length;
        p.waitLeft = p.wait;
      } else {
        tr.position.addScaledVector(toward, step / distance);
        setYaw(tr.rotation, sameAtan2(toward.x, toward.z));
      }
      setAnimation(world, e, 'walk');
    }
  },
});

export const walkSystem = defineSystem({
  name: 'walk',
  stage: 'step',
  run(world, dt) {
    const walks = world.commands(Walk);
    for (const e of world.query(Walker, Transform)) {
      const w = world.get(e, Walker)!;
      for (const c of walks) {
        if (c.player !== w.player) continue;
        const length = sameHypot(c.data.x, c.data.z);
        const k = length > 1 ? 1 / length : 1;
        w.dirX = c.data.x * k;
        w.dirZ = c.data.z * k;
      }
      // A walker with a character body asks the physics mover to walk; the mover handles walls, steps and slopes.
      const body = world.get(e, CharacterBody);
      if (body !== undefined) body.move.set(w.dirX * w.speed, 0, w.dirZ * w.speed);
      if (w.dirX === 0 && w.dirZ === 0) continue;
      const tr = world.get(e, Transform)!;
      if (body === undefined) {
        tr.position.x += w.dirX * w.speed * dt;
        tr.position.z += w.dirZ * w.speed * dt;
      }
      setYaw(tr.rotation, sameAtan2(w.dirX, w.dirZ));
    }
  },
});

export const jumpSystem = defineSystem({
  name: 'jump',
  stage: 'step',
  run(world) {
    const jumps = world.commands(Jump);
    if (jumps.length === 0) return;
    for (const e of world.query(Walker, CharacterBody)) {
      const w = world.get(e, Walker)!;
      if (jumps.some((c) => c.player === w.player)) world.get(e, CharacterBody)!.jump = true;
    }
  },
});

export const game: Plugin = {
  name: 'sandbox',
  requires: ['scene', 'physics'],
  components: [Patrol, Walker],
  commands: [Walk, Jump],
  kinds: [Orbit, Stress, CameraCycle, Icon, IconStyle],
  systems: [patrolSystem, walkSystem, jumpSystem],
};
