// The sandbox's rules: entities walk a patrol path. Every number lives in content/.

import { Vector3 } from 'three';
import { defineComponent, defineKind, defineSystem, t, Transform, type Plugin } from 'display-engine/core';
import { setAnimation } from 'display-engine/scene';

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
        tr.rotation.setFromAxisAngle(UP, Math.atan2(toward.x, toward.z));
      }
      setAnimation(world, e, 'walk');
    }
  },
});

export const game: Plugin = {
  name: 'sandbox',
  requires: ['scene'],
  components: [Patrol],
  kinds: [Orbit, Stress],
  systems: [patrolSystem],
};
