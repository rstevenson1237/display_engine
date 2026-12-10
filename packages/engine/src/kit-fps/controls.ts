// First-person controls (docs/design/E11-first-person-kit.md section 3.3): the client half that turns input into the
// kit's commands. Walking is relative to the rig's yaw; fire and use carry the rig's yaw and pitch, since the rig owns
// the aim. It changes no game state itself.

import { Vector3 } from 'three';
import { type Entity, type World } from '../core/index.ts';
import { forwardOf, rightOf, type ClientPlugin, type Engine } from '../render/index.ts';
import { type InputPlugin } from '../input/index.ts';
import { FpsFire, FpsJump, FpsMove, FpsPlayer, FpsSwitch, FpsUse } from './sim/index.ts';

export interface FpsControlsOptions {
  /** Action and axis names. Defaults: `move`, `fire`, `use`, `jump`, `weapon-next`, `weapon-last`. */
  move?: string;
  fire?: string;
  use?: string;
  jump?: string;
  next?: string;
  last?: string;
  /** Actions that take the first, second... carried weapon in hand. Default `weapon-1` to `weapon-4`. */
  slots?: string[];
  /** The player number whose body the camera follows. Default 0. */
  player?: number;
}

export interface FpsControls extends ClientPlugin {
  /** Puts the camera in the player's eyes, through the rig its `fps-player` names. Call after a level loads. */
  start(): void;
  /** The player's entity, or 0. */
  readonly player: Entity;
}

/** The first entity with an `fps-player` for this player number, or 0. */
export function findPlayer(world: World, player = 0): Entity {
  for (const e of world.query(FpsPlayer)) if (world.get(e, FpsPlayer)!.player === player) return e;
  return 0;
}

export function fpsControls(input: InputPlugin, options: FpsControlsOptions = {}): FpsControls {
  const names = {
    move: 'move', fire: 'fire', use: 'use', jump: 'jump', next: 'weapon-next', last: 'weapon-last',
    slots: ['weapon-1', 'weapon-2', 'weapon-3', 'weapon-4'], ...options,
  };
  const number = options.player ?? 0;
  let engine: Engine | undefined;
  let last = [0, 0];
  const dir = new Vector3();
  const side = new Vector3();

  return {
    name: 'fps-controls',
    requires: ['input', 'kit-fps'],
    get player() { return engine === undefined ? 0 : findPlayer(engine.world, number); },
    start() {
      const e = engine!;
      const player = findPlayer(e.world, number);
      if (player === 0) return;
      e.cameras.reset();
      e.cameras.use(e.world.get(player, FpsPlayer)!.camera, { target: player, blend: 0 });
      last = [0, 0];
    },
    client(e) {
      engine = e;
      return {
        frameStart() {
          if (findPlayer(e.world, number) === 0) return;
          const m = input.axis2(names.move);
          forwardOf(e.cameras.yaw, dir).multiplyScalar(m.y);
          rightOf(e.cameras.yaw, side).multiplyScalar(m.x);
          dir.add(side);
          const x = Math.round(dir.x * 1000) / 1000, z = Math.round(dir.z * 1000) / 1000;
          if (x !== last[0] || z !== last[1]) {
            e.sim.send(FpsMove, { x, z }, { player: number });
            last = [x, z];
          }
          const aim = { yaw: e.cameras.yaw, pitch: e.cameras.pitch };
          if (input.justPressed(names.jump)) e.sim.send(FpsJump, {}, { player: number });
          if (input.pressed(names.fire)) e.sim.send(FpsFire, aim, { player: number });
          if (input.justPressed(names.use)) e.sim.send(FpsUse, aim, { player: number });
          const slot = names.slots.findIndex((a) => input.justPressed(a));
          if (slot >= 0) e.sim.send(FpsSwitch, { slot: slot + 1 }, { player: number });
          else if (input.justPressed(names.next)) e.sim.send(FpsSwitch, { step: 1 }, { player: number });
          else if (input.justPressed(names.last)) e.sim.send(FpsSwitch, { step: -1 }, { player: number });
        },
      };
    },
  };
}
