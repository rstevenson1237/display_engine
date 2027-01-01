// Written from the contract's text alone, as its trial (docs/design/E33-first-person-modules.md section 7). No game uses it.
// A first-person player, written from the fps-player contract's text alone: walking, jumping, shooting, switching weapons and
// opening doors. The body does nothing by itself; it only carries out the commands of its own player number.

import { makeNoise } from 'display-engine/ai';
import { ContentRef } from 'display-engine/content';
import {
  FPS_PLAYER_FIELDS, FpsFire, FpsJump, FpsMove, FpsSwitch, FpsUse, WeaponViewKind, type FpsPlayerSim,
} from 'display-engine/contracts/fps-player/sim';
import {
  createData, defineComponent, defineSystem, Parent, sameCos, sameHypot, sameSin, setYaw, t, Transform,
  type Entity, type Plugin, type World,
} from 'display-engine/core';
import {
  alive, carriedWeapons, corpsesSystem, Door, fireWeapon, nextWeapon, openDoor, PlayerDied, switchWeapon, weaponOf,
} from 'display-engine/kit-common/sim';
import { CharacterBody, physicsOf } from 'display-engine/physics';
import { FirstPersonCameraKind } from 'display-engine/scene';
import { Vector3 } from 'three';

const Player = defineComponent('FpsPlayer', {
  ...FPS_PLAYER_FIELDS,
  /** The direction last asked for, length at most 1. */
  walkX: t.num(0).state(),
  walkZ: t.num(0).state(),
  /** This death has been announced. */
  mourned: t.bool(false).state(),
});

/** What the eye height is when a player names no camera: the camera kind's own default. */
const DEFAULT_EYE = createData(FirstPersonCameraKind.schema).eyeHeight;

function eyeHeight(world: World, player: Entity): number {
  const id = world.get(player, Player)?.camera;
  const { content } = world.resource(ContentRef);
  // `get` throws on an id that the content does not have, such as one that a reload took away.
  if (!id || !content?.ids(FirstPersonCameraKind).includes(id)) return DEFAULT_EYE;
  return content.get(FirstPersonCameraKind, id).eyeHeight;
}

const eyeOf = (world: World, player: Entity): Vector3 => {
  const eye = world.get(player, Transform)!.position.clone();
  eye.y += eyeHeight(world, player);
  return eye;
};

/** Where an aim looks: yaw 0 along -z, a growing yaw to the left, pitch above 0 up. */
const aimOf = (yaw: number, pitch: number): Vector3 => {
  const flat = sameCos(pitch);
  return new Vector3(-sameSin(yaw) * flat, sameSin(pitch), -sameCos(yaw) * flat);
};

/** Turns the body to a yaw. A body's heading 0 is along +z, half a turn from yaw 0. */
const face = (world: World, player: Entity, yaw: number): void => {
  setYaw(world.get(player, Transform)!.rotation, yaw + Math.PI);
};

function shoot(world: World, player: Entity, yaw: number, pitch: number): void {
  const loudness = weaponOf(world, player)?.loudness ?? 0;
  const shot = fireWeapon(world, player, eyeOf(world, player), aimOf(yaw, pitch));
  if (shot && loudness > 0) makeNoise(world, world.get(player, Transform)!.position, loudness, player);
}

function use(world: World, player: Entity, yaw: number, pitch: number, reach: number): void {
  const hit = physicsOf(world).ray(eyeOf(world, player), aimOf(yaw, pitch), reach, { exclude: player });
  // The collider may sit on a child of the door.
  let door = hit?.entity ?? 0;
  while (door && !world.has(door, Door)) door = world.get(door, Parent)?.entity ?? 0;
  if (door) openDoor(world, door, player);
}

function takeInHand(world: World, player: Entity, slot: number, step: number): void {
  const weapon = slot !== 0 ? carriedWeapons(world, player)[slot - 1] : step !== 0 ? nextWeapon(world, player, step) : '';
  if (weapon) switchWeapon(world, player, weapon);
}

const playSystem = defineSystem({
  name: 'fps-player',
  stage: 'step',
  run(world) {
    for (const e of world.query(Player, CharacterBody, Transform)) {
      const p = world.get(e, Player)!;
      const body = world.get(e, CharacterBody)!;
      if (!alive(world, e)) {
        p.walkX = p.walkZ = 0;
        body.move.set(0, 0, 0);
        body.jump = false;
        continue;
      }
      for (const { player, data } of world.commands(FpsMove)) {
        if (player !== p.player) continue;
        const over = Math.max(1, sameHypot(data.x, data.z));
        p.walkX = data.x / over;
        p.walkZ = data.z / over;
      }
      body.move.set(p.walkX * p.speed, 0, p.walkZ * p.speed);
      for (const { player } of world.commands(FpsJump)) {
        if (player === p.player && body.grounded) body.jump = true;
      }
      for (const { player, data } of world.commands(FpsSwitch)) {
        if (player === p.player) takeInHand(world, e, data.slot, data.step);
      }
      for (const { player, data } of world.commands(FpsUse)) {
        if (player !== p.player) continue;
        face(world, e, data.yaw);
        use(world, e, data.yaw, data.pitch, p.reach);
      }
      for (const { player, data } of world.commands(FpsFire)) {
        if (player !== p.player) continue;
        face(world, e, data.yaw);
        shoot(world, e, data.yaw, data.pitch);
      }
    }
  },
});

/** Announces each death once. It runs before the dead are cleared away, so that a body that does not linger is announced too. */
const deathSystem = defineSystem({
  name: 'fps-player-death',
  stage: corpsesSystem.stage,
  before: [corpsesSystem.name],
  run(world) {
    for (const e of world.query(Player)) {
      const p = world.get(e, Player)!;
      const dead = !alive(world, e);
      if (dead && !p.mourned) world.emit(PlayerDied, { entity: e });
      p.mourned = dead;
    }
  },
});

const content: Plugin = {
  name: 'fps-player',
  components: [Player],
  commands: [FpsMove, FpsJump, FpsFire, FpsUse, FpsSwitch],
  kinds: [WeaponViewKind],
};

const plugin: Plugin = { ...content, requires: ['kit-common', 'physics', 'ai'], systems: [playSystem, deathSystem] };

export const fpsPlayer: FpsPlayerSim = { content, plugin, Player, eyeHeight };
