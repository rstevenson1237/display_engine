// The third-person slice's controls: the client half that turns input into commands. It changes no game state itself.
// Running is relative to the orbit camera's yaw, as the player sees it.

import { Vector3 } from 'three';
import { findByName } from 'display-engine/content';
import { forwardOf, rightOf, type ClientPlugin, type Engine } from 'display-engine/render';
import { type InputPlugin } from 'display-engine/input';
import { Jump, Walk } from './sim/game.ts';
import { ThirdPersonCameras } from './content.gen.ts';

export interface Controls extends ClientPlugin {
  /** Puts the orbit camera behind the runner. */
  start(): void;
}

export function controlsPlugin(input: InputPlugin): Controls {
  let engine: Engine | undefined;
  let last = [0, 0];
  const dir = new Vector3();
  const side = new Vector3();

  return {
    name: 'tps-controls',
    requires: ['input'],
    start() { engine!.cameras.use(ThirdPersonCameras.orbit, { target: findByName(engine!.world, 'player'), blend: 0 }); },
    client(e) {
      engine = e;
      return {
        frameStart() {
          const m = input.axis2('move');
          forwardOf(e.cameras.yaw, dir).multiplyScalar(m.y);
          rightOf(e.cameras.yaw, side).multiplyScalar(m.x);
          dir.add(side);
          const x = Math.round(dir.x * 1000) / 1000, z = Math.round(dir.z * 1000) / 1000;
          if (x !== last[0] || z !== last[1]) {
            e.sim.send(Walk, { x, z });
            last = [x, z];
          }
          if (input.justPressed('jump')) e.sim.send(Jump, {});
        },
      };
    },
  };
}
