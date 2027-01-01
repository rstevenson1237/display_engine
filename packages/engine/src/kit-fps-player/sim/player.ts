// The first-person player in the sim (docs/design/E11-first-person-kit.md section 3.1): walking, jumping, firing and
// using from commands. The aim travels in each fire and use command, since the camera rig owns it (E6), and the eye
// height comes from that rig's record, so the shot leaves from where the camera is.

import { Vector3 } from 'three';
import {
  defineComponent, defineSystem, sameCos, sameHypot, sameSin, setYaw, t, Transform, type Entity, type World,
} from '../../core/index.ts';
import { contentOf } from '../../content/index.ts';
import { FirstPersonCameraKind } from '../../scene/index.ts';
import { CharacterBody, physicsOf } from '../../physics/index.ts';
import { makeNoise } from '../../ai/index.ts';
import {
  carriedWeapons, Died, Door, fireWeapon, Health, nextWeapon, openDoor, PlayerDied, Shot, switchWeapon, weaponOf,
} from '../../kit-common/sim/index.ts';
import { FPS_PLAYER_FIELDS, FpsFire, FpsJump, FpsMove, FpsSwitch, FpsUse } from '../../contracts/fps-player/sim/names.ts';

export { FpsFire, FpsJump, FpsMove, FpsSwitch, FpsUse, PlayerDied };

/** The player's body: its camera rig, walking speed and how far `use` reaches. */
export const FpsPlayer = defineComponent('FpsPlayer', {
  ...FPS_PLAYER_FIELDS,
  dirX: t.num(0).state(),
  dirZ: t.num(0).state(),
});

const UP = new Vector3(0, 1, 0);
const eye = new Vector3();
const aim = new Vector3();

/** The player's eye height: the `eye-height` of its camera rig, or 1.6 when it names none. */
export function eyeHeight(world: World, player: Entity): number {
  const p = world.get(player, FpsPlayer);
  if (p === undefined || p.camera === '') return 1.6;
  return contentOf(world).content.get(FirstPersonCameraKind, p.camera).eyeHeight;
}

/** The unit vector a yaw and pitch look along. */
export function aimOf(yaw: number, pitch: number, out = new Vector3()): Vector3 {
  const cp = sameCos(pitch);
  return out.set(-sameSin(yaw) * cp, sameSin(pitch), -sameCos(yaw) * cp);
}

const dead = (world: World, e: Entity): boolean => world.get(e, Health)?.dead === true;

export const fpsMoveSystem = defineSystem({
  name: 'fps-move',
  stage: 'step',
  run(world) {
    const moves = world.commands(FpsMove);
    const jumps = world.commands(FpsJump);
    for (const e of world.query(FpsPlayer, CharacterBody)) {
      const p = world.get(e, FpsPlayer)!;
      const body = world.get(e, CharacterBody)!;
      for (const c of moves) {
        if (c.player !== p.player) continue;
        const length = sameHypot(c.data.x, c.data.z);
        const k = length > 1 ? 1 / length : 1;
        p.dirX = c.data.x * k;
        p.dirZ = c.data.z * k;
      }
      if (dead(world, e)) {
        body.move.set(0, 0, 0);
        continue;
      }
      body.move.set(p.dirX * p.speed, 0, p.dirZ * p.speed);
      if (jumps.some((c) => c.player === p.player) && body.grounded) body.jump = true;
    }
  },
});

/** Turns the player to the command's yaw and finds its eye and aim. */
function face(world: World, e: Entity, yaw: number, pitch: number): void {
  const tr = world.get(e, Transform)!;
  setYaw(tr.rotation, yaw + Math.PI);
  eye.copy(tr.position).setY(tr.position.y + eyeHeight(world, e));
  aimOf(yaw, pitch, aim);
}

export const fpsActionsSystem = defineSystem({
  name: 'fps-actions',
  stage: 'step',
  after: ['fps-move'],
  run(world) {
    const fires = world.commands(FpsFire);
    const uses = world.commands(FpsUse);
    const switches = world.commands(FpsSwitch);
    if (fires.length === 0 && uses.length === 0 && switches.length === 0) return;
    for (const e of world.query(FpsPlayer, Transform)) {
      const p = world.get(e, FpsPlayer)!;
      if (dead(world, e)) continue;
      for (const c of switches) {
        if (c.player !== p.player) continue;
        const weapon = c.data.slot > 0 ? carriedWeapons(world, e)[c.data.slot - 1] : nextWeapon(world, e, c.data.step);
        if (weapon !== undefined && weapon !== '') switchWeapon(world, e, weapon);
      }
      const fire = fires.find((c) => c.player === p.player);
      if (fire !== undefined) {
        face(world, e, fire.data.yaw, fire.data.pitch);
        fireWeapon(world, e, eye, aim);
      }
      const use = uses.find((c) => c.player === p.player);
      if (use !== undefined) {
        face(world, e, use.data.yaw, use.data.pitch);
        const hit = physicsOf(world).ray(eye, aim, p.reach, { exclude: e });
        if (hit !== null && world.get(hit.entity, Door) !== undefined) openDoor(world, hit.entity, e);
      }
    }
  },
});

/** A player's shot with a weapon that has a `loudness` makes a noise where the player stands, which hearing picks up (E10). */
export const fpsNoiseSystem = defineSystem({
  name: 'fps-noise',
  stage: 'after',
  run(world) {
    for (const shot of world.events(Shot)) {
      if (!world.isAlive(shot.shooter) || !world.has(shot.shooter, FpsPlayer)) continue;
      const loudness = weaponOf(world, shot.shooter)?.loudness ?? 0;
      const at = world.get(shot.shooter, Transform)?.position;
      if (loudness > 0 && at !== undefined) makeNoise(world, at, loudness, shot.shooter);
    }
  },
});

export const fpsDeathsSystem = defineSystem({
  name: 'fps-deaths',
  stage: 'after',
  run(world) {
    for (const ev of world.events(Died)) {
      if (world.get(ev.entity, FpsPlayer) !== undefined) world.emit(PlayerDied, { entity: ev.entity });
    }
  },
});
