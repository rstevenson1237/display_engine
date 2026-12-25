// The controls: input into the contract's commands, before the frame's ticks. They read the world and never change it.

import { Transform, type Entity, type World } from 'display-engine/core';
import { type InputPlugin } from 'display-engine/input';
import { alive } from 'display-engine/kit-common/sim';
import { forwardOf, rightOf, type Engine } from 'display-engine/render';
import {
  TpsAttack, TpsDodge, TpsJump, TpsLock, TpsMove, type TpsControls, type TpsControlsOptions,
} from 'display-engine/contracts/third-person';
import { Vector3 } from 'three';
import { TpsPlayer } from './sim/components.ts';
import { thirdPerson } from './sim/index.ts';

export function findPlayer(world: World, player = 0): Entity {
  for (const e of world.query(TpsPlayer)) if (world.get(e, TpsPlayer)!.player === player) return e;
  return 0;
}

/** Where an entity was drawn last, `height` metres up. Before it is first drawn, where it stands. */
export function drawnAt(engine: Engine, e: Entity, height: number, out: Vector3): Vector3 {
  const root = engine.views.rootOf(e);
  if (root !== undefined) root.getWorldPosition(out);
  else out.copy(engine.world.get(e, Transform)!.position);
  out.y += height;
  return out;
}

/** Three places, and no negative zero. */
const round = (n: number): number => Math.round(n * 1000) / 1000 + 0;

export function controls(input: InputPlugin, options: TpsControlsOptions = {}): TpsControls {
  const {
    move = 'move', attack = 'attack', lock = 'lock', jump = 'jump', dodge = 'dodge', lockNext = 'lock-next', lockLast = 'lock-last',
    player: number = 0, lockHeight = 1,
  } = options;
  let engine: Engine | undefined;
  /** Whom the last direction was sent to, and that direction; undefined when the body may have another one. */
  let walker: Entity = 0;
  let sent: { x: number; z: number } | undefined;
  const forward = new Vector3(), side = new Vector3(), point = new Vector3();

  return {
    name: 'tps-controls',
    requires: ['input', 'kit-tps'],
    get player() { return engine === undefined ? 0 : findPlayer(engine.world, number); },
    start() {
      const player = engine === undefined ? 0 : findPlayer(engine.world, number);
      if (engine === undefined || player === 0) return;
      engine.cameras.lockOn(null);
      const camera = engine.world.get(player, TpsPlayer)!.camera;
      if (camera === '') return;
      engine.cameras.reset(camera);
      engine.cameras.use(camera, { target: player, blend: 0 });
    },
    client(e) {
      engine = e;
      return {
        frameStart() {
          const player = findPlayer(e.world, number);
          if (player !== walker) { walker = player; sent = { x: 0, z: 0 }; }
          // A dead body forgets its direction, and a replay does not hear this one: both need it again afterwards.
          if (player === 0 || !alive(e.world, player) || !e.sim.liveInput) { sent = undefined; return; }
          if (e.paused) return;
          const to = { player: number };
          const yaw = e.cameras.yaw;
          const m = input.axis2(move);
          forwardOf(yaw, forward).multiplyScalar(m.y).add(rightOf(yaw, side).multiplyScalar(m.x));
          const x = round(forward.x), z = round(forward.z);
          if (sent === undefined || x !== sent.x || z !== sent.z) {
            e.sim.send(TpsMove, { x, z }, to);
            sent = { x, z };
          }
          if (input.justPressed(lock)) e.sim.send(TpsLock, { yaw }, to);
          if (input.justPressed(lockNext)) e.sim.send(TpsLock, { yaw, step: 1 }, to);
          if (input.justPressed(lockLast)) e.sim.send(TpsLock, { yaw, step: -1 }, to);
          if (input.justPressed(dodge)) e.sim.send(TpsDodge, { x, z }, to);
          if (input.justPressed(attack)) e.sim.send(TpsAttack, {}, to);
          if (input.justPressed(jump)) e.sim.send(TpsJump, {}, to);
        },
        frameEnd() {
          const player = findPlayer(e.world, number);
          const held = player === 0 ? 0 : thirdPerson.target(e.world, player);
          e.cameras.lockOn(held === 0 ? null : drawnAt(e, held, lockHeight, point));
        },
        restored() { sent = undefined; },
        dispose() {
          e.cameras.lockOn(null);
          engine = undefined;
        },
      };
    },
  };
}
