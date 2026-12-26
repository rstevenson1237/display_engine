// The names every strategy module shares (docs/design/E29-strategy-contract.md): the KDL fields, records, commands and
// events of the contract in packages/engine/contracts/strategy/SKILL.md, and the functions other code may call. A module
// that follows the contract uses these as they are. How it keeps its own state is its own business.

import {
  defineCommand, defineEvent, defineKind, t, type Component, type Entity, type Plugin, type World,
} from '../../../core/index.ts';

const deg = (d: number): number => (d * Math.PI) / 180;

/** The contract's version. It rises when a module that passed the checks before may no longer pass. */
export const STRATEGY_CONTRACT = 1;

// ---- Records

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

/**
 * How a computer side plays, for a module that follows the `strategy-opponent` contract. It is here because the `ai` of
 * an `rts-side` names one.
 */
export const RtsAiKind = defineKind('rts-ai', {
  /** Seconds between its decisions. */
  think: t.num(1),
  /** How many workers it wants. */
  workers: t.int(8),
  /** How many waiting fighters start an attack. */
  attackAt: t.int(8),
  /** An attack with fewer fighters than this goes home. */
  regroup: t.int(3),
  /** Metres from one of its buildings within which an enemy unit draws its waiting fighters. */
  defend: t.num(18),
  /** What to build: `count` of a type, once it has that many `workers`. */
  builds: t.list(t.struct({ type: t.ref('rts-type'), count: t.int(1), workers: t.int(0) }, { args: ['type'] }), { each: 'build' }),
  /** The fighters its producers keep training. */
  trains: t.list(t.struct({ type: t.ref('rts-type') }, { args: ['type'] }), { each: 'train' }),
});

/** The module's own numbers. The record `default` is read. */
export const RtsSettingsKind = defineKind('rts-settings', {
  /** Seconds between two looks at what each side sees. */
  fogEvery: t.num(0.25),
  /** Seconds between new goals while chasing. */
  repath: t.num(0.5),
  /** Seconds between two looks for a target. */
  acquire: t.num(0.5),
  /** Extra metres between the places of a group. */
  spacing: t.num(0.4),
  /** Building positions snap to this many metres. */
  placement: t.num(1),
  /** The steepest ground a building stands on. */
  slope: t.angle(deg(14)),
  /** The fraction of its health a new site starts with. */
  siteHealth: t.num(0.1),
  /** Metres a gatherer looks for another node of the same resource when its node runs out. */
  nextNode: t.num(20),
});

/** The actions the page's controls read. The record `default` is read. */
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

/** How the page draws discs, bars, the fog and the minimap. The record `default` is read. */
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

// ---- What KDL may set on each component. A module adds its own `.state()` fields after these.

const stock = t.struct({ resource: t.ref('rts-resource'), amount: t.num(0) }, { args: ['resource', 'amount'] });

/** `rts-side "<team>"`, on one entity for each side. */
export const RTS_SIDE_FIELDS = {
  team: t.str(),
  /** The command player that controls it; -1 for none. */
  player: t.int(-1),
  color: t.color('#4080ff'),
  /** The `rts-ai` record of a computer side; empty for a person. */
  ai: t.ref('rts-ai', ''),
  /** The most units it may have. */
  limit: t.int(50),
  /** It has lost with its last building, or with its last unit and building. */
  lose: t.oneOf('buildings', 'everything'),
  /** What it starts with. */
  stock: t.list(stock, { each: 'stock' }),
};

/** `rts-map`: the area that units, placement, fog and the minimap cover, centred on the entity. */
export const RTS_MAP_FIELDS = {
  size: t.vec2(128, 128),
  /** Metres across one square of the fog. */
  fogCell: t.num(2),
};

/** `rts-unit`: something a side can order. */
export const RTS_UNIT_FIELDS = {
  type: t.ref('rts-type', ''),
  speed: t.num(3),
  /** Metres it sees, for the fog and for finding targets. */
  sight: t.num(10),
  radius: t.num(0.4),
  /** Metres, for its health bar and for picking it on screen. */
  height: t.num(1.6),
};

/** `rts-armed`: a unit or building that fires. */
export const RTS_ARMED_FIELDS = {
  weapon: t.ref('rts-weapon'),
};

/** `gatherer`: a unit that brings resources home. */
export const GATHERER_FIELDS = {
  /** Amount a second. */
  rate: t.num(4),
  /** The most it holds. */
  carry: t.num(10),
  /** Metres from the edge of the node or drop-off it works from. */
  reach: t.num(0.8),
};

/** `builder`: a unit that builds the types it lists, `rate` times as fast as the type's `time`. */
export const BUILDER_FIELDS = {
  types: t.list(t.ref('rts-type'), { each: 'builds' }),
  rate: t.num(1),
};

/** `resource-node "<resource>"`: a field of a resource. */
export const RESOURCE_NODE_FIELDS = {
  resource: t.ref('rts-resource'),
  amount: t.num(1000),
  radius: t.num(1),
};

/** `drop-off`: where gatherers bring the resources it lists (none listed: all). */
export const DROP_OFF_FIELDS = {
  resources: t.list(t.str()),
};

/** `rts-building`: a building with a footprint, turned in quarter turns with its entity. */
export const RTS_BUILDING_FIELDS = {
  type: t.ref('rts-type', ''),
  size: t.vec2(4, 4),
  sight: t.num(10),
  height: t.num(3),
};

/** `producer`: a building that trains the types it lists. */
export const PRODUCER_FIELDS = {
  types: t.list(t.ref('rts-type'), { each: 'trains' }),
  queueLimit: t.int(5),
};

// ---- Commands

/**
 * An order for units of the sender's side. `gather` names a node, `attack` an enemy and `build` an unfinished site in
 * `target`; the others go to (x, z). `queue` puts it after the orders a unit has. `rally` is for producers: where new
 * units walk to.
 */
export const RtsOrder = defineCommand('rts-order', {
  units: t.list(t.entity()),
  order: t.oneOf('move', 'attack-move', 'attack', 'gather', 'build', 'stop', 'hold', 'rally'),
  x: t.num(0),
  z: t.num(0),
  target: t.entity(),
  queue: t.bool(false),
});
/** Places a building of `type` at (x, z) and sends the builders among `units` to it. */
export const RtsBuild = defineCommand('rts-build', {
  units: t.list(t.entity()),
  type: t.str(''),
  x: t.num(0),
  z: t.num(0),
  queue: t.bool(false),
});
/** Queues one of `type` at a producer. */
export const RtsTrain = defineCommand('rts-train', { building: t.entity(), type: t.str('') });
/** Takes the last one off a producer's queue. */
export const RtsCancel = defineCommand('rts-cancel', { building: t.entity() });

// ---- Events

/** Units of a side took an order: how many. */
export const RtsOrdered = defineEvent('rts-ordered', { side: t.str(), units: t.int(0), order: t.str() });
export const SitePlaced = defineEvent('site-placed', { entity: t.entity(), type: t.str(), side: t.str() });
/** A site was finished. */
export const Built = defineEvent('built', { entity: t.entity(), type: t.str(), side: t.str() });
export const Trained = defineEvent('trained', { entity: t.entity(), type: t.str(), side: t.str(), building: t.entity() });
export const Deposited = defineEvent('deposited', { side: t.str(), resource: t.str(), amount: t.num(0) });
/** A shot, which always hits. */
export const RtsFired = defineEvent('rts-fired', { attacker: t.entity(), target: t.entity() });
/** Something a side asked for that could not be done, and why. */
export const Refused = defineEvent('refused', { side: t.str(), reason: t.oneOf('cost', 'limit', 'place', 'type', 'queue') });
export const SideDefeated = defineEvent('side-defeated', { side: t.str() });
/** One side is left. `winner` is empty when none is. */
export const MatchOver = defineEvent('match-over', { winner: t.str() });

export const STRATEGY_KINDS = [RtsResourceKind, RtsWeaponKind, RtsTypeKind, RtsAiKind, RtsSettingsKind, RtsControlsKind,
  RtsViewKind];
export const STRATEGY_COMMANDS = [RtsOrder, RtsBuild, RtsTrain, RtsCancel];
export const STRATEGY_EVENTS = [RtsOrdered, SitePlaced, Built, Trained, Deposited, RtsFired, Refused, SideDefeated,
  MatchOver];

// ---- The shape of a module

export type OrderName = 'move' | 'attack-move' | 'attack' | 'gather' | 'build' | 'stop' | 'hold' | 'rally';

/** An order as code gives it: the fields of `rts-order` without the units. */
export interface OrderRequest {
  order: OrderName;
  x?: number;
  z?: number;
  target?: Entity;
  queue?: boolean;
}

/** Where a building would stand, snapped and on the ground, or why it cannot. */
export type Placement = { ok: true; x: number; y: number; z: number }
  | { ok: false; reason: 'type' | 'outside' | 'slope' | 'building' | 'resource' | 'blocked' };

/** What a unit is doing, as other code may see it. */
export interface UnitState {
  /** `move` is any walk but a chase; `chase` and `fire` are fighting; `gather` covers the way there and back. */
  doing: 'idle' | 'move' | 'chase' | 'fire' | 'gather' | 'build';
  /** The order it carries out, or '' with none. */
  order: '' | Exclude<OrderName, 'stop' | 'rally'>;
  /** How many orders it has, with the one it carries out. */
  orders: number;
  /** The enemy it fights, the node it gathers from or the site it builds; 0 for none. */
  target: Entity;
  /** What it carries. */
  held: number;
}

/** How a building stands, as other code may see it. */
export interface BuildingState {
  /** 0 to 1. A building a level places is finished. */
  progress: number;
  done: boolean;
  /** The types its producer trains, the present one first. */
  queue: readonly string[];
  /** How far the present one is, 0 to 1. */
  training: number;
}

/** The simulation half of a strategy module. */
export interface StrategySim {
  /** The components, commands, events and records, for `content.config.ts`. */
  content: Plugin;
  /** The same with the systems, for a sim or a page. It is named `kit-rts` in either form. */
  plugin: Plugin;
  /** The components, for queries. */
  Side: Component<any>;
  Map: Component<any>;
  Unit: Component<any>;
  Armed: Component<any>;
  Gatherer: Component<any>;
  Builder: Component<any>;
  ResourceNode: Component<any>;
  DropOff: Component<any>;
  Building: Component<any>;
  Producer: Component<any>;
  /** Does what `rts-order` does, for a team. Returns how many took the order. */
  order(world: World, team: string, units: readonly Entity[], request: OrderRequest): number;
  /** Does what `rts-build` does, for a team. Returns the site, or 0 when it is refused. */
  place(world: World, team: string, units: readonly Entity[], type: string, x: number, z: number, queue?: boolean): Entity;
  /** Does what `rts-train` does. False when it is refused. */
  train(world: World, building: Entity, type: string): boolean;
  /** Does what `rts-cancel` does. False with an empty queue. */
  cancel(world: World, building: Entity): boolean;
  /** Whether a building of `type` may stand at (x, z). It changes nothing, so a page may ask it every frame. */
  canPlace(world: World, type: string, x: number, z: number): Placement;
  /** Undefined for an entity with no `rts-unit`. */
  unit(world: World, e: Entity): UnitState | undefined;
  /** Undefined for an entity with no `rts-building`. */
  building(world: World, e: Entity): BuildingState | undefined;
  /** How much of a resource a team has. */
  stock(world: World, team: string, resource: string): number;
  /** How much of its unit limit a team uses, with what is in training, and the limit. */
  limit(world: World, team: string): { used: number; most: number };
  /** Whether a team sees a point now. True outside the map. */
  sees(world: World, team: string, x: number, z: number): boolean;
  /** Whether a team has ever seen a point. True outside the map. */
  explored(world: World, team: string, x: number, z: number): boolean;
  /** Whether a team has lost. */
  defeated(world: World, team: string): boolean;
  /** Whether the match is over, and who won: '' while it lasts, and when nobody did. */
  match(world: World): { over: boolean; winner: string };
}
