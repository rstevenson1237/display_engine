// The module's three components: the contract's fields, which KDL sets, and the module's own state after them.
// Times are kept as tick numbers, not as seconds counted down: adding up tick lengths drifts, and a deadline needs no
// system to count it. Every deadline is the first tick at which the thing is over.

import { defineComponent, t } from 'display-engine/core';
import { MELEE_FIELDS, TPS_ENEMY_FIELDS, TPS_PLAYER_FIELDS } from 'display-engine/contracts/third-person/sim';

export const TpsPlayer = defineComponent('TpsPlayer', {
  ...TPS_PLAYER_FIELDS,
  /** The walking direction last sent, length at most 1. */
  dirX: t.num(0).state(),
  dirZ: t.num(0).state(),
  /** The locked target, or 0. */
  target: t.entity(),
  /** The direction of the dodge under way, and when it ends and the next may start. */
  dodgeX: t.num(0).state(),
  dodgeZ: t.num(0).state(),
  dodgeEnd: t.int(0).state(),
  dodgeReady: t.int(0).state(),
  /** An attack was asked for while the last swing was finishing: it starts as soon as it may. */
  queued: t.bool(false).state(),
  /** `player-died` has been raised for this death. */
  mourned: t.bool(false).state(),
});

export const Melee = defineComponent('Melee', {
  ...MELEE_FIELDS,
  /** The last swing: its record, heading, first tick, hit window (in ticks since the first) and end. */
  swung: t.str().state(),
  aim: t.num(0).state(),
  swingAt: t.int(-1).state(),
  hitFromTick: t.int(0).state(),
  hitToTick: t.int(0).state(),
  swingEnd: t.int(0).state(),
  /** The end of the cooldown after it. */
  ready: t.int(0).state(),
  /** A stagger cut the last swing short. */
  cut: t.bool(false).state(),
  /** Whom it has hit. */
  hit: t.list(t.entity()).state(),
  staggerAt: t.int(-1).state(),
  staggerEnd: t.int(0).state(),
  /** When it fell dead (-1 while it lives), the heading it had, and the heading it falls towards. */
  fellAt: t.int(-1).state(),
  fellFacing: t.num(0).state(),
  fellTo: t.num(0).state(),
});

export const TpsEnemy = defineComponent('TpsEnemy', {
  ...TPS_ENEMY_FIELDS,
  /** Whom it is after, or 0. */
  target: t.entity(),
  /** What hurt it last, until it turns on it. */
  hurtBy: t.entity(),
  /** The heading its body shows; it eases towards where it wants to look. */
  heading: t.num(0).state(),
  /** The tick from which it may ask for a new path, the next at which it looks where to wait, and the end of its rest. */
  repathAt: t.int(0).state(),
  placeAt: t.int(0).state(),
  restEnd: t.int(0).state(),
  /** The `swingAt` of the last swing it has rested for. */
  restedFor: t.int(-1).state(),
  /** It is its turn to attack, until `turnEnd` unless it swings before. `lastTurn` is when its last turn ended. */
  turn: t.bool(false).state(),
  turnEnd: t.int(0).state(),
  lastTurn: t.int(0).state(),
});
