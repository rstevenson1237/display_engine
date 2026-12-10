// The third-person slice's rules (docs/design/E6-greybox-slices.md): the runner moves from `walk` commands, which the
// page sends relative to the orbit camera, and jumps from `jump`. Checkpoints are sensor pads crossed in order; when
// the last is crossed the sim raises `finished`. What the level does about either is a rule in content/levels/.

import { Vector3 } from 'three';
import {
  defineCommand, defineComponent, defineEvent, defineResource, defineSystem, sameAtan2, sameHypot, setYaw, t, Transform, type Plugin,
} from 'display-engine/core';
import { CharacterBody, Trigger } from 'display-engine/physics';

/** Runs the way its player's last `walk` command said, at `speed` metres a second, through its character body. */
export const Runner = defineComponent('Runner', {
  speed: t.num(1),
  player: t.int(0),
  dirX: t.num(0).state(),
  dirZ: t.num(0).state(),
});

/** A sensor pad of the course. Pads are crossed from `order` 1 upwards. */
export const Checkpoint = defineComponent('Checkpoint', {
  order: t.int(1),
  passed: t.bool(false).state(),
});

/** The order of the next pad to cross, and whether the course is finished. */
export const Course = defineResource('Course', { next: t.int(1), finished: t.bool(false) });

/** A player's running direction on the ground, length at most 1, sent when it changes. */
export const Walk = defineCommand('walk', { x: t.num(0), z: t.num(0) });

/** A player's jump. */
export const Jump = defineCommand('jump', {});

/** A runner crossed the next pad in order. */
export const CheckpointPassed = defineEvent('checkpoint-passed', { checkpoint: t.entity(), order: t.int(0) });

/** The last pad is crossed. `tick` is the tick it happened in. */
export const Finished = defineEvent('finished', { tick: t.int(0) });

const UP = new Vector3(0, 1, 0);

export const runSystem = defineSystem({
  name: 'run',
  stage: 'step',
  run(world) {
    const walks = world.commands(Walk);
    const jumps = world.commands(Jump);
    for (const e of world.query(Runner, CharacterBody, Transform)) {
      const r = world.get(e, Runner)!;
      for (const c of walks) {
        if (c.player !== r.player) continue;
        const length = sameHypot(c.data.x, c.data.z);
        const k = length > 1 ? 1 / length : 1;
        r.dirX = c.data.x * k;
        r.dirZ = c.data.z * k;
      }
      const body = world.get(e, CharacterBody)!;
      body.move.set(r.dirX * r.speed, 0, r.dirZ * r.speed);
      if (jumps.some((c) => c.player === r.player)) body.jump = true;
      if (r.dirX !== 0 || r.dirZ !== 0) setYaw(world.get(e, Transform)!.rotation, sameAtan2(r.dirX, r.dirZ));
    }
  },
});

export const checkpointSystem = defineSystem({
  name: 'checkpoints',
  stage: 'after',
  run(world) {
    const course = world.resource(Course);
    for (const t of world.events(Trigger)) {
      if (!t.entered || course.finished || !world.has(t.other, Runner)) continue;
      const pad = world.get(t.sensor, Checkpoint);
      if (pad === undefined || pad.passed || pad.order !== course.next) continue;
      pad.passed = true;
      course.next += 1;
      world.emit(CheckpointPassed, { checkpoint: t.sensor, order: pad.order });
      let left = false;
      for (const e of world.query(Checkpoint)) if (!world.get(e, Checkpoint)!.passed) left = true;
      if (left) continue;
      course.finished = true;
      world.emit(Finished, { tick: world.tick });
    }
  },
});

export const game: Plugin = {
  name: 'tps-slice',
  requires: ['scene', 'physics'],
  components: [Runner, Checkpoint],
  resources: [Course],
  commands: [Walk, Jump],
  events: [CheckpointPassed, Finished],
  systems: [runSystem, checkpointSystem],
};
