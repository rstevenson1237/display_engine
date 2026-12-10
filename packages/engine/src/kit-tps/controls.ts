// Third-person controls (docs/design/E13-third-person-kit.md section 2.4): the client half that turns input into the
// kit's commands. Walking is relative to the rig's yaw; a lock carries the rig's yaw, since the rig owns the aim. While
// the player holds a target, the camera is told where it is, so the rig keeps it in view. It changes no game state.

import { Vector3 } from 'three';
import { Transform, type Entity, type World } from '../core/index.ts';
import { forwardOf, rightOf, type ClientPlugin, type Engine } from '../render/index.ts';
import { type InputPlugin } from '../input/index.ts';
import { alive } from '../kit-common/sim/index.ts';
import { TpsAttack, TpsDodge, TpsJump, TpsLock, TpsMove, TpsPlayer } from './sim/index.ts';

export interface TpsControlsOptions {
  /**
   * Action and axis names. Defaults: `move`, `attack`, `lock`, `jump`, `dodge`, and `lock-next` and `lock-last`, which
   * move a held lock to the next target right or left.
   */
  move?: string;
  attack?: string;
  lock?: string;
  jump?: string;
  dodge?: string;
  lockNext?: string;
  lockLast?: string;
  /** The player number whose body the camera follows. Default 0. */
  player?: number;
  /** Metres above the target's feet the camera keeps in view. Default 1. */
  lockHeight?: number;
}

export interface TpsControls extends ClientPlugin {
  /** Makes the player's rig active, following it. Call after a level loads. */
  start(): void;
  /** The player's entity, or 0. */
  readonly player: Entity;
}

/** The first entity with a `tps-player` for this player number, or 0. */
export function findTpsPlayer(world: World, player = 0): Entity {
  for (const e of world.query(TpsPlayer)) if (world.get(e, TpsPlayer)!.player === player) return e;
  return 0;
}

export function tpsControls(input: InputPlugin, options: TpsControlsOptions = {}): TpsControls {
  const names = {
    move: 'move', attack: 'attack', lock: 'lock', jump: 'jump', dodge: 'dodge', lockNext: 'lock-next',
    lockLast: 'lock-last', ...options,
  };
  const number = options.player ?? 0;
  const lift = options.lockHeight ?? 1;
  let engine: Engine | undefined;
  let last = [0, 0];
  const dir = new Vector3();
  const side = new Vector3();
  const point = new Vector3();

  return {
    name: 'tps-controls',
    requires: ['input', 'kit-tps'],
    get player() { return engine === undefined ? 0 : findTpsPlayer(engine.world, number); },
    start() {
      const e = engine!;
      const player = findTpsPlayer(e.world, number);
      if (player === 0) return;
      e.cameras.reset();
      e.cameras.lockOn(null);
      e.cameras.use(e.world.get(player, TpsPlayer)!.camera, { target: player, blend: 0 });
      last = [0, 0];
    },
    client(e) {
      engine = e;
      return {
        frameStart() {
          const player = findTpsPlayer(e.world, number);
          if (player === 0) { e.cameras.lockOn(null); return; }
          const m = input.axis2(names.move);
          forwardOf(e.cameras.yaw, dir).multiplyScalar(m.y);
          rightOf(e.cameras.yaw, side).multiplyScalar(m.x);
          dir.add(side);
          const x = Math.round(dir.x * 1000) / 1000, z = Math.round(dir.z * 1000) / 1000;
          if (x !== last[0] || z !== last[1]) {
            e.sim.send(TpsMove, { x, z }, { player: number });
            last = [x, z];
          }
          if (input.justPressed(names.jump)) e.sim.send(TpsJump, {}, { player: number });
          if (input.justPressed(names.attack)) e.sim.send(TpsAttack, {}, { player: number });
          if (input.justPressed(names.lock)) e.sim.send(TpsLock, { yaw: e.cameras.yaw }, { player: number });
          else if (input.justPressed(names.lockNext)) e.sim.send(TpsLock, { yaw: e.cameras.yaw, step: 1 }, { player: number });
          else if (input.justPressed(names.lockLast)) e.sim.send(TpsLock, { yaw: e.cameras.yaw, step: -1 }, { player: number });
          if (input.justPressed(names.dodge)) e.sim.send(TpsDodge, { x, z }, { player: number });
          // Keep the locked target in view, at its drawn place.
          const target = e.world.get(player, TpsPlayer)!.target;
          if (target === 0 || !alive(e.world, target)) { e.cameras.lockOn(null); return; }
          const root = e.views.rootOf(target);
          if (root !== undefined) root.getWorldPosition(point);
          else point.copy(e.world.get(target, Transform)!.position);
          point.y += lift;
          e.cameras.lockOn(point);
        },
        dispose() { e.cameras.lockOn(null); },
      };
    },
  };
}
