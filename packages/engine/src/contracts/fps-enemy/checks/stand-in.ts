// What the enemies of the checks hunt (docs/design/E33-first-person-modules.md section 3): a plain body that walks and fires on
// commands of its own. It knows nothing of any player module, so the checks do not either.

import { Vector3 } from 'three';
import { defineCommand, defineComponent, defineSystem, t, Transform, type Plugin } from '../../../core/index.ts';
import { CharacterBody } from '../../../physics/index.ts';
import { makeNoise } from '../../../ai/index.ts';
import { alive, fireWeapon, weaponOf } from '../../../kit-common/sim/index.ts';
import { type Stage } from './stage.ts';

const StandIn = defineComponent('StandIn', { speed: t.num(4), x: t.num(0).state(), z: t.num(0).state() });
const Walk = defineCommand('stand-in-walk', { x: t.num(0), z: t.num(0) });
const Fire = defineCommand('stand-in-fire', { at: t.entity() });

const standInSystem = defineSystem({
  name: 'stand-in',
  stage: 'step',
  run(world) {
    for (const e of world.query(StandIn, CharacterBody, Transform)) {
      const s = world.get(e, StandIn)!, from = world.get(e, Transform)!.position;
      for (const c of world.commands(Walk)) { s.x = c.data.x; s.z = c.data.z; }
      const up = alive(world, e);
      world.get(e, CharacterBody)!.move.set(up ? s.x * s.speed : 0, 0, up ? s.z * s.speed : 0);
      for (const c of world.commands(Fire)) {
        const to = world.get(c.data.at, Transform)?.position;
        if (!up || to === undefined) continue;
        const eye = new Vector3(from.x, from.y + 1.4, from.z);
        if (fireWeapon(world, e, eye, new Vector3(to.x, to.y + 1.1, to.z).sub(eye).normalize())) {
          makeNoise(world, from, Math.max(18, weaponOf(world, e)?.loudness ?? 0), e);
        }
      }
    }
  },
});

export const standIn: Plugin = {
  name: 'stand-in', requires: ['physics', 'kit-common', 'ai'], components: [StandIn], commands: [Walk, Fire], systems: [standInSystem],
};

/** Where the stand-in turns on its way through the level `rooms`, by tick: into the second room, out of sight, and back. */
const ROUTE: readonly (readonly [tick: number, x: number, z: number])[] = [
  [5, 0, -1], [260, 0, 0], [330, 1, 0], [420, 0, 1], [450, -1, 0], [520, 0, 1], [640, -1, 0], [700, 0, 0],
];

/** Plays the walk through `rooms`, with a shot at a keeper now and then, until `tick`, and says how the world stands. */
export function play(s: Stage, tick: number): string {
  while (s.world.tick < tick) {
    const now = s.world.tick;
    const turn = ROUTE.find(([at]) => at === now);
    if (turn !== undefined) s.sim.send(Walk, { x: turn[1], z: turn[2] });
    if (now % 100 === 60) s.sim.send(Fire, { at: s.named(['a', 'b', 'c'][Math.floor(now / 100) % 3]!) });
    s.sim.tick();
  }
  return s.sim.hash();
}
