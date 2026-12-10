// kit-rts's data (docs/design/E14-strategy-kit.md sections 2.1 to 2.3): the records, the components, the commands, the
// events and the saved resources of the strategy kit.

import { defineCommand, defineComponent, defineEvent, defineKind, defineResource, t } from '../../core/index.ts';

const deg = (d: number): number => (d * Math.PI) / 180;

// ---------------------------------------------------------------------------------------------------------------
// Records

/** Something a side gathers and spends. */
export const RtsResourceKind = defineKind('rts-resource', {
  text: t.ref('text', ''),
  color: t.color('#60e0c0'),
});

/** A strategy weapon: it hits what it aims at, after its cooldown, within range. */
export const RtsWeaponKind = defineKind('rts-weapon', {
  damage: t.num(10),
  /** Metres from the shooter's centre to the target's edge. */
  range: t.num(6),
  cooldown: t.num(1),
  /** Damage factor against buildings. */
  building: t.num(1),
});

const cost = t.struct({ resource: t.ref('rts-resource'), amount: t.num(0) }, { args: ['resource', 'amount'] });

/** A unit or building type: what makes it, how long it takes, what it costs and what it is called. */
export const RtsTypeKind = defineKind('rts-type', {
  prefab: t.ref('prefab'),
  /** Seconds to train or build. */
  time: t.num(10),
  text: t.ref('text', ''),
  /** The input action of its hotkey. */
  action: t.str(''),
  costs: t.list(cost, { each: 'cost' }),
  /** How much of the side's unit limit one takes: -1 counts 1 for a unit and 0 for a building. */
  limit: t.int(-1),
});

/** How a computer side plays (section 2.8). */
export const RtsAiKind = defineKind('rts-ai', {
  think: t.num(1),
  workers: t.int(8),
  attackAt: t.int(8),
  regroup: t.int(3),
  defend: t.num(18),
  builds: t.list(t.struct({ type: t.ref('rts-type'), count: t.int(1), workers: t.int(0) }, { args: ['type'] }), { each: 'build' }),
  trains: t.list(t.struct({ type: t.ref('rts-type') }, { args: ['type'] }), { each: 'train' }),
});

/** The kit's own numbers. The record `default` is read. */
export const RtsSettingsKind = defineKind('rts-settings', {
  fogEvery: t.num(0.25),
  repath: t.num(0.5),
  acquire: t.num(0.5),
  /** Extra metres between formation slots. */
  spacing: t.num(0.4),
  /** Building positions snap to this many metres. */
  placement: t.num(1),
  slope: t.angle(deg(14)),
  /** The fraction of its health a new site starts with. */
  siteHealth: t.num(0.1),
  /** Metres a gatherer looks for another node of the same resource when its node runs out. */
  nextNode: t.num(20),
});

/** The actions the page's controls read (section 3). The record `default` is read. */
export const RtsControlsKind = defineKind('rts-controls', {
  select: t.str('select'),
  order: t.str('order'),
  /** Held: add to or take from the selection. */
  add: t.str('add'),
  /** Held: queue orders and keep placing. */
  queue: t.str('queue'),
  /** Held with a group key: store the selection in that group. */
  groupSet: t.str('group-set'),
  /** The group keys, in order. */
  groups: t.list(t.str()),
  attackMove: t.str('attack-move'),
  stop: t.str('stop'),
  hold: t.str('hold'),
  cancel: t.str('cancel'),
  /** Pixels below which a drag counts as a click. */
  click: t.num(6),
  /** Seconds between two presses of a group key that centre the camera on it. */
  twice: t.num(0.4),
  /** Pixels from the view's side where a resting pointer pans the camera; 0 turns edge panning off. */
  edge: t.num(10),
});

/** How the page draws the kit: discs, bars, the fog and the minimap. The record `default` is read. */
export const RtsViewKind = defineKind('rts-view', {
  /** Disc width as a fraction of the radius, normal and selected. */
  ring: t.num(0.18),
  selectedRing: t.num(0.32),
  barWidth: t.num(1.2),
  barHeight: t.num(0.14),
  barBack: t.color('#201818'),
  barGood: t.color('#50d060'),
  barLow: t.color('#e04040'),
  hostile: t.color('#ff5050'),
  /** How dark explored and unexplored ground are, 0 to 1. */
  explored: t.num(0.45),
  unexplored: t.num(0.85),
  fogColor: t.color('#05060a'),
  minimap: t.int(180),
  tracer: t.color('#fff0a0'),
  /** Seconds a shot's tracer shows. */
  tracerTime: t.num(0.12),
  ghostGood: t.color('#60ff80'),
  ghostBad: t.color('#ff5050'),
});

// ---------------------------------------------------------------------------------------------------------------
// Components

const stock = t.struct({ resource: t.ref('rts-resource'), amount: t.num(0) }, { args: ['resource', 'amount'] });

/** A side: the entity that holds a team's stock, its controller and its standing. */
export const RtsSide = defineComponent('RtsSide', {
  team: t.str(),
  /** The command player that controls it; -1 for none. */
  player: t.int(-1),
  color: t.color('#4080ff'),
  /** The `rts-ai` record of a computer side; empty for a person. */
  ai: t.ref('rts-ai', ''),
  /** The most units it may have. */
  limit: t.int(50),
  lose: t.oneOf('buildings', 'everything'),
  stock: t.list(stock, { each: 'stock' }),
  defeated: t.bool(false).state(),
  think: t.num(0).state(),
  attacking: t.bool(false).state(),
  target: t.vec3().state(),
  /** Which `trains` line its producers train next. */
  next: t.int(0).state(),
}, { args: ['team'] });

/** The area units, placement, fog and the minimap cover, centred on the entity. */
export const RtsMap = defineComponent('RtsMap', {
  size: t.vec2(128, 128),
  fogCell: t.num(2),
});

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
  type: t.ref('rts-type', ''),
  speed: t.num(3),
  sight: t.num(10),
  radius: t.num(0.4),
  height: t.num(1.6),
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
  weapon: t.ref('rts-weapon'),
  wait: t.num(0).state(),
  shots: t.int(0).state(),
  /** A defensive building's target (units keep theirs in `rts-unit`). */
  target: t.entity().state(),
});

/** Gathers resources from nodes and carries them to a drop-off. */
export const Gatherer = defineComponent('Gatherer', {
  /** Amount a second. */
  rate: t.num(4),
  carry: t.num(10),
  /** Metres from the node's or drop-off's edge it works from. */
  reach: t.num(0.8),
  resource: t.str('').state(),
  held: t.num(0).state(),
  node: t.entity(),
  phase: t.oneOf('to-node', 'gather', 'to-drop').state(),
});

/** Builds sites of the types it lists. */
export const Builder = defineComponent('Builder', {
  types: t.list(t.ref('rts-type'), { each: 'builds' }),
  rate: t.num(1),
});

/** A field of a resource. */
export const ResourceNode = defineComponent('ResourceNode', {
  resource: t.ref('rts-resource'),
  amount: t.num(1000),
  radius: t.num(1),
}, { args: ['resource'] });

/** Where gatherers bring resources: `resources` lists which (empty: all). */
export const DropOff = defineComponent('DropOff', {
  resources: t.list(t.str()),
});

/** A building: a footprint that blocks the nav grid, built from a site. */
export const RtsBuilding = defineComponent('RtsBuilding', {
  type: t.ref('rts-type', ''),
  size: t.vec2(4, 4),
  sight: t.num(10),
  height: t.num(3),
  progress: t.num(1).state(),
  done: t.bool(true).state(),
  placed: t.bool(false).state(),
});

/** Trains the types it lists, one at a time, in order. */
export const Producer = defineComponent('Producer', {
  types: t.list(t.ref('rts-type'), { each: 'trains' }),
  queueLimit: t.int(5),
  queue: t.list(t.str()).state(),
  progress: t.num(0).state(),
  rally: t.vec3().state(),
  rallied: t.bool(false).state(),
});

// ---------------------------------------------------------------------------------------------------------------
// Commands

export const RtsOrder = defineCommand('rts-order', {
  units: t.list(t.entity()),
  order: t.oneOf('move', 'attack-move', 'attack', 'gather', 'build', 'stop', 'hold', 'rally'),
  x: t.num(0),
  z: t.num(0),
  target: t.entity(),
  queue: t.bool(false),
});

export const RtsBuild = defineCommand('rts-build', {
  units: t.list(t.entity()),
  type: t.str(''),
  x: t.num(0),
  z: t.num(0),
  queue: t.bool(false),
});

export const RtsTrain = defineCommand('rts-train', { building: t.entity(), type: t.str('') });

export const RtsCancel = defineCommand('rts-cancel', { building: t.entity() });

// ---------------------------------------------------------------------------------------------------------------
// Events

export const RtsOrdered = defineEvent('rts-ordered', { side: t.str(), units: t.int(0), order: t.str() });
export const SitePlaced = defineEvent('site-placed', { entity: t.entity(), type: t.str(), side: t.str() });
export const Built = defineEvent('built', { entity: t.entity(), type: t.str(), side: t.str() });
export const Trained = defineEvent('trained', { entity: t.entity(), type: t.str(), side: t.str(), building: t.entity() });
export const Deposited = defineEvent('deposited', { side: t.str(), resource: t.str(), amount: t.num(0) });
export const RtsFired = defineEvent('rts-fired', { attacker: t.entity(), target: t.entity() });
export const Refused = defineEvent('refused', { side: t.str(), reason: t.oneOf('cost', 'limit', 'place', 'type', 'queue') });
export const SideDefeated = defineEvent('side-defeated', { side: t.str() });
export const MatchOver = defineEvent('match-over', { winner: t.str() });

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
export const RTS_KINDS = [RtsResourceKind, RtsWeaponKind, RtsTypeKind, RtsAiKind, RtsSettingsKind, RtsControlsKind,
  RtsViewKind];
export const RTS_COMMANDS = [RtsOrder, RtsBuild, RtsTrain, RtsCancel];
export const RTS_EVENTS = [RtsOrdered, SitePlaced, Built, Trained, Deposited, RtsFired, Refused, SideDefeated, MatchOver];
