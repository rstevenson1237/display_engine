// The names every third-person module shares (docs/design/E23-contract-trial.md): the KDL fields, records, commands and
// events of the contract in packages/engine/contracts/third-person/SKILL.md, and the few functions other code may call.
// A module that follows the contract uses these as they are. How it keeps its own state is its own business.

import {
  defineCommand, defineEvent, defineKind, t, type Component, type Entity, type Plugin, type World,
} from '../../../core/index.ts';

const deg = (d: number): number => (d * Math.PI) / 180;

/** The contract's version. It rises when a module that passed the checks before may no longer pass. */
export const THIRD_PERSON_CONTRACT = 1;

/** What KDL may set on `tps-player`, the player's body. A module adds its own `.state()` fields after these. */
export const TPS_PLAYER_FIELDS = {
  /** The `third-person-camera` record that follows it. */
  camera: t.ref('third-person-camera'),
  speed: t.num(5),
  /** How fast the body turns to face its way, in degrees a second. */
  turnRate: t.angle(deg(720)),
  /** The fraction of its speed it keeps while swinging. */
  swingSpeed: t.num(0.3),
  /** Metres within which a target can be locked; a target past 1.5 times this is let go. */
  lockRange: t.num(14),
  /** When the locked target dies, lock the next nearest. */
  relock: t.bool(true),
  player: t.int(0),
  /** A dodge: metres a second, seconds it lasts, seconds of no damage, and the rest after. */
  dodgeSpeed: t.num(9),
  dodgeTime: t.num(0.35),
  dodgeGuard: t.num(0.3),
  dodgeRest: t.num(0.5),
};

/** What KDL may set on `melee`, which makes an entity fight hand to hand. */
export const MELEE_FIELDS = {
  attack: t.ref('melee-attack'),
  /** Seconds a stagger lasts when the model has no `hurt` clip. */
  hurt: t.num(0.3),
  /** Hits interrupt its swings and stagger it. */
  stagger: t.bool(true),
};

/** What KDL may set on `tps-enemy`, an enemy with `brain "tps-enemy"`. */
export const TPS_ENEMY_FIELDS = {
  /** Metres within which it notices a player without seeing it. */
  notice: t.num(20),
  /** Seconds between new chase goals. */
  repath: t.num(0.4),
  /** Seconds it rests after a swing, plus up to `rest-jitter` from the seeded random numbers. */
  rest: t.num(1.2),
  restJitter: t.num(0.6),
  /** The most of its team that swing at one target at once. */
  crowd: t.int(2),
  /** Metres from the target it waits at while it rests or the crowd is full. */
  space: t.num(3),
};

/** A row of the melee table. */
export const MeleeAttackKind = defineKind('melee-attack', {
  damage: t.num(10),
  /** Metres from the attacker's centre to the edge of the target's body. */
  reach: t.num(1.8),
  /** Degrees across the attacker's facing that the swing covers. */
  arc: t.angle(deg(120)),
  /** Metres of height between the two that still count. */
  height: t.num(1.5),
  /** The hit window, as fractions of the swing. */
  hitFrom: t.num(0.35),
  hitTo: t.num(0.6),
  /** Seconds after a swing before the next. */
  cooldown: t.num(0.2),
  /** The animation state that times the swing. */
  clip: t.str('attack'),
  /** Seconds a swing lasts when the attacker's model has no such clip, or it has no model. */
  duration: t.num(0.6),
});

/** A walking direction on the ground in world space, length at most 1, sent when it changes. */
export const TpsMove = defineCommand('tps-move', { x: t.num(0), z: t.num(0) });
export const TpsJump = defineCommand('tps-jump', {});
/** Swings at what the player faces, or at its locked target. */
export const TpsAttack = defineCommand('tps-attack', {});
/**
 * Locks the hostile nearest the camera's aim (yaw 0 looks along -z), or lets go of the one locked. With `step` +1 or
 * -1 while locked, moves the lock to the next target to the right or left of the one held, as the camera sees them.
 */
export const TpsLock = defineCommand('tps-lock', { yaw: t.angle(0), step: t.int(0) });
/** Dodges along a ground direction in world space; with none, steps back from the way it faces. */
export const TpsDodge = defineCommand('tps-dodge', { x: t.num(0), z: t.num(0) });

/** A swing started. */
export const Swing = defineEvent('swing', { entity: t.entity(), attack: t.str() });
/** A swing landed. */
export const Struck = defineEvent('struck', { attacker: t.entity(), target: t.entity(), amount: t.num() });
/** A hit interrupted the entity and it stands for its `hurt` clip. */
export const Staggered = defineEvent('staggered', { entity: t.entity() });
/** The player started a dodge: for sounds and animation. */
export const Dodged = defineEvent('dodged', { entity: t.entity() });

/** What a fighter is doing, as other code may see it. */
export interface FighterState {
  /** `resting` is the cooldown after a swing. */
  doing: 'free' | 'swinging' | 'staggered' | 'resting';
  /** Seconds into the swing, or 0. */
  seconds: number;
  /** The heading the swing was made with, 0 along +z. */
  aim: number;
  /** True from a swing's start to the end of its hit window: the time a target can still step away. */
  threatens: boolean;
}

/** The simulation half of a third-person module. */
export interface ThirdPersonSim {
  /** The components, commands, events and records, for `content.config.ts`. */
  content: Plugin;
  /** The same with the systems, for a sim or a page. It is named `kit-tps` in either form. */
  plugin: Plugin;
  /** The components, for queries: `tps-player`, `melee` and `tps-enemy`. */
  Player: Component<any>;
  Melee: Component<any>;
  Enemy: Component<any>;
  /** The locked target of a player, or 0. */
  target(world: World, player: Entity): Entity;
  /** The heading a player's body faces, 0 along +z. */
  facing(world: World, player: Entity): number;
  /** What a fighter is doing; undefined for an entity with no `melee`. */
  fighter(world: World, e: Entity): FighterState | undefined;
  /** Starts a swing along `heading` (default: the way it faces). False when it may not swing now. */
  attack(world: World, e: Entity, heading?: number): boolean;
}
