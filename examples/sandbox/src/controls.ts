// The sandbox's controls (docs/design/E4-input-and-cameras.md section 4): the client half that turns input into
// commands and camera changes. It changes no game state itself: the walk direction reaches the sim as a command.

import { Vector3 } from 'three';
import { findByName } from 'display-engine/content';
import { forwardOf, rightOf, type ClientPlugin, type Engine } from 'display-engine/render';
import { type InputPlugin } from 'display-engine/input';
import { physicsOf } from 'display-engine/physics';
import { CameraCycle, Jump, Walk } from './sim/game.ts';

export interface Controls extends ClientPlugin {
  /** Makes the first rig of the cycle active, following the player. */
  start(): void;
  /** The rig the cycle is on. */
  readonly rig: string | null;
}

export function controlsPlugin(input: InputPlugin): Controls {
  let engine: Engine | undefined;
  let index = -1;
  let last = [0, 0];
  const dir = new Vector3();
  const side = new Vector3();

  const use = (i: number): void => {
    const e = engine!;
    const rigs = e.content.get(CameraCycle, 'default').rigs;
    if (rigs.length === 0) return;
    index = i % rigs.length;
    e.cameras.use(rigs[index]!, { target: findByName(e.world, 'player') });
  };

  return {
    name: 'sandbox-controls',
    requires: ['input'],
    get rig() { return engine?.cameras.active ?? null; },
    start() { use(0); },
    client(e) {
      engine = e;
      return {
        frameStart() {
          if (input.justPressed('next-camera') && index >= 0) use(index + 1);
          if (input.justPressed('shake')) e.cameras.shake('heavy');
          if (input.justPressed('jump')) e.sim.send(Jump, {});
          if (input.justPressed('physics-debug')) physicsOf(e.world).debug = !physicsOf(e.world).debug;
          // The free and strategy rigs use `move` themselves; the player walks only under the others.
          const kind = e.cameras.kind;
          const m = kind === 'free' || kind === 'strategy' ? { x: 0, y: 0 } : input.axis2('move');
          forwardOf(e.cameras.yaw, dir).multiplyScalar(m.y);
          rightOf(e.cameras.yaw, side).multiplyScalar(m.x);
          dir.add(side);
          const x = Math.round(dir.x * 1000) / 1000, z = Math.round(dir.z * 1000) / 1000;
          if (x !== last[0] || z !== last[1]) {
            e.sim.send(Walk, { x, z });
            last = [x, z];
          }
        },
      };
    },
  };
}
