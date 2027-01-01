// kit-common's data (docs/design/E11-first-person-kit.md section 2.1): health, teams, weapons, projectiles, pickups,
// zones, doors, spawners and labels over characters, the weapons table, and the events the kit raises.

import { defineComponent, defineEvent, defineKind, t } from '../../core/index.ts';

/** Hit points. At 0 the entity is dead; with `linger` at 0 or above it is removed that many seconds later. */
export const Health = defineComponent('Health', {
  hp: t.num(100),
  max: t.num(100),
  /** Seconds a dead entity stays before it is removed; below 0 it stays. */
  linger: t.num(-1),
  dead: t.bool(false).state(),
  left: t.num(0).state(),
  /** Seconds left in which damage does nothing, as a dodge gives (kit review, 2026-12-10). */
  guard: t.num(0).state(),
});

/** The side an entity is on. Weapons do not hurt their own team. */
export const Team = defineComponent('Team', { name: t.str() }, { args: ['name'] });

/** Holds one weapon from the weapons table. */
export const Armed = defineComponent('Armed', {
  weapon: t.ref('weapon'),
  /** Metres above the feet that a shooter which is not the player fires from. */
  eye: t.num(1.5),
  /** Shots left; -1 until the weapon's own ammo is read on the first shot. */
  ammo: t.int(-1).state(),
  wait: t.num(0).state(),
  shots: t.int(0).state(),
});

/**
 * The weapons a shooter carries beyond the one in hand (kit review, 2026-12-10). `armed` holds the weapon in hand;
 * `switchWeapon` swaps it for a carried one, keeping each weapon's shots, and a weapon pickup adds to what is carried.
 */
export const Arsenal = defineComponent('Arsenal', {
  /** Weapons carried from the start, besides the one `armed` holds. */
  weapons: t.list(t.ref('weapon'), { each: 'carries' }),
  /** Every weapon carried, in order, the one in hand included; filled on first use. */
  carried: t.list(t.str()).state(),
  /** Shots left for each carried weapon, as `armed.ammo` counts them (-1: not read yet). */
  ammo: t.list(t.int()).state(),
  filled: t.bool(false).state(),
}, { args: ['weapons'] });

/** A moving shot. The weapon that fired it gives its damage; `radius` 0 sweeps a ray, above 0 a sphere. */
export const Projectile = defineComponent('Projectile', {
  life: t.num(3),
  radius: t.num(0),
  owner: t.entity(),
  weapon: t.str().state(),
  velocity: t.vec3().state(),
  left: t.num(-1).state(),
});

/** Takes pickups and holds the items that unlock doors. */
export const Collector = defineComponent('Collector', {
  items: t.list(t.str()).state(),
});

/** Taken when a collector enters its sensor: heals, gives ammo or an item, or replaces the taker's weapon. */
export const Pickup = defineComponent('Pickup', {
  heal: t.num(0),
  ammo: t.int(0),
  item: t.str(''),
  weapon: t.ref('weapon', ''),
});

/** A sensor that raises `zone-entered` when an entity of `team` (any team when empty) enters it. */
export const Zone = defineComponent('Zone', {
  name: t.str(),
  team: t.str(''),
  once: t.bool(false),
  fired: t.bool(false).state(),
}, { args: ['name'] });

/**
 * A door on a kinematic body that opens over `time` seconds: it rises `lift` metres, or with a `swing` it turns that far
 * on a hinge, away from whoever opened it.
 */
export const Door = defineComponent('Door', {
  /** The item a collector needs to open it; empty for an unlocked door. */
  lockedBy: t.str(''),
  lift: t.num(2.5),
  time: t.num(1),
  /** How far the door turns on its hinge when open (degrees in KDL). 0: it rises `lift` instead. */
  swing: t.angle(0),
  /** The hinge's place along the door's own x, metres from its origin. */
  hinge: t.num(-0.5),
  open: t.bool(false).state(),
  amount: t.num(0).state(),
  base: t.vec3().state(),
  baseRotation: t.rot().state(),
  /** Which way a swinging door turns: 1 toward its +z, -1 toward its -z. */
  side: t.num(1).state(),
  placed: t.bool(false).state(),
});

/** Makes `count` of a prefab, one every `every` seconds, while `active`. */
export const Spawner = defineComponent('Spawner', {
  prefab: t.ref('prefab'),
  count: t.int(1),
  every: t.num(1),
  active: t.bool(true),
  /** Metres from the spawner, on the ground, that each one may land, from the seeded random numbers. */
  spread: t.num(0),
  made: t.int(0).state(),
  wait: t.num(0).state(),
});

/** A label the view half draws over the entity: a text and, with `bar`, its health. */
export const WorldLabel = defineComponent('WorldLabel', {
  text: t.ref('text', ''),
  height: t.num(2),
  bar: t.bool(false),
  range: t.num(20),
});

/** A row of the weapons table. */
export const WeaponKind = defineKind('weapon', {
  mode: t.oneOf('hitscan', 'projectile'),
  damage: t.num(10),
  range: t.num(30),
  cooldown: t.num(0.5),
  /** Shots it starts with; -1 for no limit. */
  ammo: t.int(-1),
  /** Each pellet turns by up to half of this from the aim. */
  spread: t.angle(0),
  pellets: t.int(1),
  projectile: t.ref('prefab', ''),
  speed: t.num(10),
  /** Metres away the shot is heard; 0 is silent. */
  loudness: t.num(0),
  sound: t.ref('cue', ''),
  /** Seconds after switching to it before it fires. */
  ready: t.num(0.3),
  /** Its name for the HUD. */
  text: t.ref('text', ''),
});

export const Damaged = defineEvent('damaged', { entity: t.entity(), source: t.entity(), amount: t.num(), hp: t.num() });
export const Died = defineEvent('died', { entity: t.entity(), source: t.entity() });
/** A shot left `shooter`. `target` is what an instant hit struck, or 0; `point` where it ended. */
export const Shot = defineEvent('shot', { shooter: t.entity(), weapon: t.str(), target: t.entity(), point: t.vec3() });
export const PickedUp = defineEvent('picked-up', { entity: t.entity(), by: t.entity(), item: t.str() });
export const ZoneEntered = defineEvent('zone-entered', { zone: t.str(), entity: t.entity(), by: t.entity() });
export const DoorOpened = defineEvent('door-opened', { door: t.entity(), by: t.entity() });
export const DoorLocked = defineEvent('door-locked', { door: t.entity(), by: t.entity(), item: t.str() });
export const Spawned = defineEvent('spawned', { spawner: t.entity(), entity: t.entity() });
/** A shooter took another weapon in hand. */
export const WeaponSwitched = defineEvent('weapon-switched', { entity: t.entity(), weapon: t.str() });
/** A player's health reached 0. Raised by the kit that owns the player (kit-fps-player, kit-tps). */
export const PlayerDied = defineEvent('player-died', { entity: t.entity() });

export const KIT_COMMON_COMPONENTS = [Health, Team, Armed, Arsenal, Projectile, Collector, Pickup, Zone, Door, Spawner, WorldLabel];
export const KIT_COMMON_EVENTS = [Damaged, Died, Shot, PickedUp, ZoneEntered, DoorOpened, DoorLocked, Spawned,
  PlayerDied, WeaponSwitched];
