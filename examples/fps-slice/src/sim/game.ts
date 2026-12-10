// The first-person slice's rules (docs/design/E6-greybox-slices.md): the player walks from `walk` commands and fires
// a ray from its eye along the aim each `fire` command carries. A hit target goes down; when none are left the sim
// raises `cleared`. What the level does about either is a rule in content/levels/range.kdl. Every number is in KDL.

import { Vector3 } from 'three';
import {
  defineCommand, defineComponent, defineEvent, defineResource, defineSystem, sameCos, sameHypot, sameSin, setYaw, t, Transform, type Plugin,
} from 'display-engine/core';
import { CharacterBody, physicsOf } from 'display-engine/physics';

/** Walks the way its player's last `walk` command said, at `speed` metres a second, through its character body. */
export const Walker = defineComponent('Walker', {
  speed: t.num(1),
  player: t.int(0),
  dirX: t.num(0).state(),
  dirZ: t.num(0).state(),
});

/** Fires a ray from `eye-height` above its feet, up to `range` metres, at most once every `cooldown` seconds. */
export const Shooter = defineComponent('Shooter', {
  eyeHeight: t.num(1.6),
  range: t.num(30),
  cooldown: t.num(0.2),
  player: t.int(0),
  wait: t.num(0).state(),
  shots: t.int(0).state(),
});

/** Something to shoot. It goes down after `hits` hits. */
export const Target = defineComponent('Target', {
  hits: t.int(1),
  taken: t.int(0).state(),
  down: t.bool(false).state(),
});

/** How many targets went down, and whether the range is cleared. Saved, so a restored run does not clear twice. */
export const RangeState = defineResource('RangeState', { downed: t.int(0), cleared: t.bool(false) });

/** A player's walking direction on the ground, length at most 1, sent when it changes. */
export const Walk = defineCommand('walk', { x: t.num(0), z: t.num(0) });

/** A player's shot along the camera's aim: yaw 0 looks along -z, pitch above 0 looks up (E4 rig convention). */
export const Fire = defineCommand('fire', { yaw: t.angle(0), pitch: t.angle(0) });

/** A shot was fired. `target` is the entity hit, or 0. */
export const Shot = defineEvent('shot', { shooter: t.entity(), target: t.entity(), point: t.vec3() });

/** A target took its last hit. */
export const TargetDown = defineEvent('target-down', { target: t.entity() });

/** Every target is down. */
export const Cleared = defineEvent('cleared', { shots: t.int(0) });

const UP = new Vector3(0, 1, 0);
const eye = new Vector3();
const aim = new Vector3();

export const walkSystem = defineSystem({
  name: 'walk',
  stage: 'step',
  run(world) {
    const walks = world.commands(Walk);
    for (const e of world.query(Walker, CharacterBody)) {
      const w = world.get(e, Walker)!;
      for (const c of walks) {
        if (c.player !== w.player) continue;
        const length = sameHypot(c.data.x, c.data.z);
        const k = length > 1 ? 1 / length : 1;
        w.dirX = c.data.x * k;
        w.dirZ = c.data.z * k;
      }
      world.get(e, CharacterBody)!.move.set(w.dirX * w.speed, 0, w.dirZ * w.speed);
    }
  },
});

export const fireSystem = defineSystem({
  name: 'fire',
  stage: 'step',
  run(world, dt) {
    const fires = world.commands(Fire);
    for (const e of world.query(Shooter, Transform)) {
      const s = world.get(e, Shooter)!;
      s.wait = Math.max(0, s.wait - dt);
      const c = fires.find((f) => f.player === s.player);
      if (c === undefined || s.wait > 0) continue;
      s.wait = s.cooldown;
      s.shots += 1;
      const tr = world.get(e, Transform)!;
      setYaw(tr.rotation, c.data.yaw + Math.PI);
      eye.copy(tr.position).setY(tr.position.y + s.eyeHeight);
      const cp = sameCos(c.data.pitch);
      aim.set(-sameSin(c.data.yaw) * cp, sameSin(c.data.pitch), -sameCos(c.data.yaw) * cp);
      const hit = physicsOf(world).ray(eye, aim, s.range, { exclude: e });
      const target = hit === null ? undefined : world.get(hit.entity, Target);
      const point = hit === null ? eye.clone().addScaledVector(aim, s.range) : hit.point.clone();
      world.emit(Shot, { shooter: e, target: target === undefined ? 0 : hit!.entity, point });
      if (target === undefined || target.down) continue;
      target.taken += 1;
      if (target.taken < target.hits) continue;
      target.down = true;
      world.resource(RangeState).downed += 1;
      world.emit(TargetDown, { target: hit!.entity });
    }
  },
});

export const clearedSystem = defineSystem({
  name: 'cleared',
  stage: 'after',
  run(world) {
    const state = world.resource(RangeState);
    if (state.cleared || state.downed === 0) return;
    // A rule may already have despawned the targets that went down, so count the ones still standing.
    for (const e of world.query(Target)) if (!world.get(e, Target)!.down) return;
    state.cleared = true;
    let shots = 0;
    for (const e of world.query(Shooter)) shots += world.get(e, Shooter)!.shots;
    world.emit(Cleared, { shots });
  },
});

export const game: Plugin = {
  name: 'fps-slice',
  requires: ['scene', 'physics'],
  components: [Walker, Shooter, Target],
  resources: [RangeState],
  commands: [Walk, Fire],
  events: [Shot, TargetDown, Cleared],
  systems: [walkSystem, fireSystem, clearedSystem],
};
