// The game's rules, as systems. The walker moves from `walk` commands, which the page sends relative to the camera,
// and jumps from `jump`. Everything here runs inside fixed ticks and is the same in the browser and in Node: change
// state only from commands, other state and `world.random()`, and use the `same*` maths from display-engine/core.

import {
  defineCommand, defineComponent, defineSystem, sameAtan2, sameHypot, setYaw, t, Transform, type Plugin,
} from 'display-engine/core';
import { CharacterBody } from 'display-engine/physics';

/** Walks the way its player's last `walk` command said, at `speed` metres a second, through its character body. */
export const Walker = defineComponent('Walker', {
  speed: t.num(1),
  player: t.int(0),
  dirX: t.num(0).state(),
  dirZ: t.num(0).state(),
  /** Metres walked on the ground so far. */
  walked: t.num(0).state(),
});

/** A player's walking direction on the ground, length at most 1, sent when it changes. */
export const Walk = defineCommand('walk', { x: t.num(0), z: t.num(0) });

/** A player's jump. */
export const Jump = defineCommand('jump', {});

export const walkSystem = defineSystem({
  name: 'walk',
  stage: 'step',
  run(world) {
    const walks = world.commands(Walk);
    const jumps = world.commands(Jump);
    for (const e of world.query(Walker, CharacterBody, Transform)) {
      const w = world.get(e, Walker)!;
      for (const c of walks) {
        if (c.player !== w.player) continue;
        const length = sameHypot(c.data.x, c.data.z);
        const k = length > 1 ? 1 / length : 1;
        w.dirX = c.data.x * k;
        w.dirZ = c.data.z * k;
      }
      const body = world.get(e, CharacterBody)!;
      body.move.set(w.dirX * w.speed, 0, w.dirZ * w.speed);
      if (jumps.some((c) => c.player === w.player)) body.jump = true;
      if (w.dirX !== 0 || w.dirZ !== 0) setYaw(world.get(e, Transform)!.rotation, sameAtan2(w.dirX, w.dirZ));
      if (body.grounded) w.walked += sameHypot(w.dirX, w.dirZ) * w.speed * world.dt;
    }
  },
});

/** The game's plugin: every component, command and system it adds. content.config.ts and the page both list it. */
export const game: Plugin = {
  name: 'game',
  requires: ['scene', 'physics'],
  components: [Walker],
  commands: [Walk, Jump],
  systems: [walkSystem],
};
