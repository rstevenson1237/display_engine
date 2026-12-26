// kit-rts's state (docs/design/E14-strategy-kit.md sections 2.1 to 2.3): the components, each with the strategy contract's
// fields and the kit's own state after them, and the saved resources. The records, commands and events are the
// contract's (docs/design/E29-strategy-contract.md).

import { defineComponent, defineResource, t } from '../../core/index.ts';
import {
  BUILDER_FIELDS, DROP_OFF_FIELDS, GATHERER_FIELDS, PRODUCER_FIELDS, RESOURCE_NODE_FIELDS, RTS_ARMED_FIELDS, RTS_BUILDING_FIELDS,
  RTS_MAP_FIELDS, RTS_SIDE_FIELDS, RTS_UNIT_FIELDS,
} from '../../contracts/strategy/sim/names.ts';

export {
  Built, Deposited, MatchOver, Refused, RtsAiKind, RtsBuild, RtsCancel, RtsControlsKind, RtsFired, RtsOrder, RtsOrdered, RtsResourceKind,
  RtsSettingsKind, RtsTrain, RtsTypeKind, RtsViewKind, RtsWeaponKind, SideDefeated, SitePlaced, STRATEGY_COMMANDS as RTS_COMMANDS,
  STRATEGY_EVENTS as RTS_EVENTS, STRATEGY_KINDS as RTS_KINDS, Trained,
} from '../../contracts/strategy/sim/names.ts';

// ---------------------------------------------------------------------------------------------------------------
// Components

/** A side: the entity that holds a team's stock, its controller and its standing. */
export const RtsSide = defineComponent('RtsSide', {
  ...RTS_SIDE_FIELDS,
  defeated: t.bool(false).state(),
}, { args: ['team'] });

/** The area units, placement, fog and the minimap cover, centred on the entity. */
export const RtsMap = defineComponent('RtsMap', RTS_MAP_FIELDS);

const order = t.struct({
  order: t.oneOf('move', 'attack-move', 'attack', 'gather', 'build', 'hold'),
  x: t.num(0),
  z: t.num(0),
  target: t.entity(),
  type: t.str(''),
  /** The slowest speed of the group the order went to; 0 for the unit's own. */
  speed: t.num(0),
});
export type RtsOrderData = { order: 'move' | 'attack-move' | 'attack' | 'gather' | 'build' | 'hold'; x: number; z: number;
  target: number; type: string; speed: number };

/** A unit a side can order. */
export const RtsUnit = defineComponent('RtsUnit', {
  ...RTS_UNIT_FIELDS,
  orders: t.list(order).state(),
  busy: t.oneOf('idle', 'move', 'chase', 'fire', 'gather', 'build').state(),
  target: t.entity(),
  /** Seconds to the next look for a target. */
  wait: t.num(0).state(),
  /** Seconds to the next chase goal. */
  chase: t.num(0).state(),
  /** Where an idle unit stood when it took a target; it walks back after. */
  home: t.vec3().state(),
  homed: t.bool(false).state(),
  /** True while the head order has been started. */
  started: t.bool(false).state(),
  settled: t.bool(false).state(),
});

/** Carries an `rts-weapon`. */
export const RtsArmed = defineComponent('RtsArmed', {
  ...RTS_ARMED_FIELDS,
  wait: t.num(0).state(),
  shots: t.int(0).state(),
  /** A defensive building's target (units keep theirs in `rts-unit`). */
  target: t.entity().state(),
});

/** Gathers resources from nodes and carries them to a drop-off. */
export const Gatherer = defineComponent('Gatherer', {
  ...GATHERER_FIELDS,
  resource: t.str('').state(),
  held: t.num(0).state(),
  node: t.entity(),
  phase: t.oneOf('to-node', 'gather', 'to-drop').state(),
});

/** Builds sites of the types it lists. */
export const Builder = defineComponent('Builder', BUILDER_FIELDS);

/** A field of a resource. */
export const ResourceNode = defineComponent('ResourceNode', RESOURCE_NODE_FIELDS, { args: ['resource'] });

/** Where gatherers bring resources: `resources` lists which (empty: all). */
export const DropOff = defineComponent('DropOff', DROP_OFF_FIELDS);

/** A building: a footprint that blocks the nav grid, built from a site. */
export const RtsBuilding = defineComponent('RtsBuilding', {
  ...RTS_BUILDING_FIELDS,
  progress: t.num(1).state(),
  done: t.bool(true).state(),
  placed: t.bool(false).state(),
});

/** Trains the types it lists, one at a time, in order. */
export const Producer = defineComponent('Producer', {
  ...PRODUCER_FIELDS,
  queue: t.list(t.str()).state(),
  progress: t.num(0).state(),
  rally: t.vec3().state(),
  rallied: t.bool(false).state(),
});

// ---------------------------------------------------------------------------------------------------------------
// Resources

/** Each side's fog: visible and explored cells as bit lists, 30 bits to an int, rows along x. Saved with the game. */
export const RtsFog = defineResource('RtsFog', {
  cols: t.int(0),
  rows: t.int(0),
  cell: t.num(2),
  x0: t.num(0),
  z0: t.num(0),
  wait: t.num(0),
  sides: t.list(t.struct({ team: t.str(), visible: t.list(t.int()), explored: t.list(t.int()) })),
});

/** The match: over once one side is left. */
export const RtsMatch = defineResource('RtsMatch', {
  over: t.bool(false),
  winner: t.str(''),
});

export const RTS_COMPONENTS = [RtsSide, RtsMap, RtsUnit, RtsArmed, Gatherer, Builder, ResourceNode, DropOff, RtsBuilding,
  Producer];
