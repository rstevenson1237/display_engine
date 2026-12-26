// The names every first-person module shares (docs/design/E28-first-person-contract.md): the KDL fields, records and
// commands of the contract in packages/engine/contracts/first-person/SKILL.md, and the one function other code may call.
// A module that follows the contract uses these as they are. How it keeps its own state is its own business.

import {
  defineCommand, defineKind, t, type Component, type Entity, type Plugin, type World,
} from '../../../core/index.ts';

const deg = (d: number): number => (d * Math.PI) / 180;

/** The contract's version. It rises when a module that passed the checks before may no longer pass. */
export const FIRST_PERSON_CONTRACT = 1;

/** What KDL may set on `fps-player`, the player's body. A module adds its own `.state()` fields after these. */
export const FPS_PLAYER_FIELDS = {
  /** The `first-person-camera` record whose eye height the player fires and uses from. */
  camera: t.ref('first-person-camera'),
  speed: t.num(4),
  /** Metres from the eye within which `fps-use` works. */
  reach: t.num(2),
  player: t.int(0),
};

/** What KDL may set on `fps-enemy`, an enemy with `brain "fps-enemy"`. */
export const FPS_ENEMY_FIELDS = {
  /** Metres from its target it attacks within; 0 takes 0.9 of its weapon's range. */
  attackRange: t.num(0),
  /** Seconds out of sight before it gives up the chase. */
  giveUp: t.num(4),
  /** Seconds between new chase goals. */
  repath: t.num(0.5),
  /** Each shot turns by up to this from the line to the target. */
  aimError: t.angle(deg(3)),
  /** Idle enemies of its team within this many metres join its chase. */
  alert: t.num(8),
};

const part = t.struct({
  shape: t.oneOf('box', 'sphere', 'cylinder', 'capsule', 'cone'),
  color: t.color('#a0a0a0'),
  size: t.vec3(0.05, 0.05, 0.05),
  /** Where the part's middle sits, in metres from the view's origin: x right, y up, -z ahead. */
  at: t.vec3(),
  /** Degrees about x, y and z. */
  turn: t.vec3(),
  /** Lit by itself, as a gem or a flame. */
  glow: t.bool(false),
}, { args: ['shape'] });

/** The look of a held weapon, by weapon id. The simulation never reads it; it is here so content configs can check it. */
export const WeaponViewKind = defineKind('weapon-view', {
  /** Where the weapon sits from the eye: right, down and ahead. */
  offset: t.vec3(0.2, -0.2, -0.4),
  /** Metres it jumps back on each shot. */
  kick: t.num(0.05),
  /** Metres it sways while walking. */
  bob: t.num(0.015),
  parts: t.list(part, { each: 'part' }),
});

/** A walking direction on the ground in world space, length at most 1, sent when it changes. */
export const FpsMove = defineCommand('fps-move', { x: t.num(0), z: t.num(0) });
export const FpsJump = defineCommand('fps-jump', {});
/** Fires along the rig's aim: yaw 0 looks along -z, pitch above 0 looks up (E4 rig convention). */
export const FpsFire = defineCommand('fps-fire', { yaw: t.angle(0), pitch: t.angle(0) });
/** Uses what the aim falls on within reach, such as a door. */
export const FpsUse = defineCommand('fps-use', { yaw: t.angle(0), pitch: t.angle(0) });
/** Takes another carried weapon in hand: `slot` 1 for the first carried, or `step` +1 / -1 for the next or last. */
export const FpsSwitch = defineCommand('fps-switch', { slot: t.int(0), step: t.int(0) });

/** The simulation half of a first-person module. */
export interface FirstPersonSim {
  /** The components, commands and records, for `content.config.ts`. */
  content: Plugin;
  /** The same with the systems, for a sim or a page. It is named `kit-fps` in either form. */
  plugin: Plugin;
  /** The components, for queries: `fps-player` and `fps-enemy`. */
  Player: Component<any>;
  Enemy: Component<any>;
  /** Metres from a player's feet to the eye it fires and uses from. */
  eyeHeight(world: World, player: Entity): number;
}
