// The client half of the controls: turns input into commands before each frame's ticks. It changes no game state
// itself. Walking is relative to the camera's yaw, as the player sees it.

import { Vector3 } from 'three';
import { findByName } from 'display-engine/content';
import { forwardOf, rightOf, type ClientPlugin, type Engine } from 'display-engine/render';
import { type InputPlugin } from 'display-engine/input';
import { Jump, Walk } from './sim/game.ts';
import { ThirdPersonCameras } from './content.gen.ts';

export interface Controls extends ClientPlugin {
  /** Puts the camera behind the player. Call it once a level with a player has loaded. */
  start(): void;
}

export function controlsPlugin(input: InputPlugin): Controls {
  let engine: Engine | undefined;
  let last = [0, 0];
  const dir = new Vector3();
  const side = new Vector3();

  return {
    name: 'controls',
    requires: ['input'],
    start() {
      last = [0, 0];
      engine!.cameras.use(ThirdPersonCameras.follow, { target: findByName(engine!.world, 'player'), blend: 0 });
    },
    client(e) {
      engine = e;
      return {
        frameStart() {
          if (e.paused) return;
          const m = input.axis2('move');
          forwardOf(e.cameras.yaw, dir).multiplyScalar(m.y);
          rightOf(e.cameras.yaw, side).multiplyScalar(m.x);
          dir.add(side);
          // Rounded so that the same keys send the same numbers in every browser, and replays repeat.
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
