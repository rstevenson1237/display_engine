// The kit-rts plugin (docs/design/E14-strategy-kit.md section 2): content configs list `kitRtsContent`; sims and pages
// list `kitRts` after `kitCommon`, with the nav and ai plugins (units walk `path` agents with steering).

import { type Plugin } from '../../core/index.ts';
import { type StrategySim } from '../../contracts/strategy/sim/names.ts';
import {
  Builder, DropOff, Gatherer, Producer, ResourceNode, RTS_COMMANDS, RTS_COMPONENTS, RTS_EVENTS, RTS_KINDS, RtsArmed, RtsBuilding, RtsFog,
  RtsMap, RtsMatch, RtsSide, RtsUnit,
} from './components.ts';
import { sideEntity, stockOf, typeOf, usedLimit } from './common.ts';
import { orderUnits, rtsCommandsSystem, rtsOrdersSystem } from './orders.ts';
import { combatSystem, RtsScratch } from './combat.ts';
import {
  cancelTraining, canPlace, placeBuilding, rtsBuildSystem, rtsGatherSystem, rtsProduceSystem, rtsSettleSystem, train,
} from './economy.ts';
import { exploredBy, rtsFogSystem, visibleTo } from './fog.ts';
import { rtsVictorySystem } from './victory.ts';

/** The records, components, commands and events: what content checking needs. */
export const kitRtsContent: Plugin = {
  name: 'kit-rts',
  components: RTS_COMPONENTS,
  kinds: RTS_KINDS,
  commands: RTS_COMMANDS,
  events: RTS_EVENTS,
};

/** The kit with its systems, for sims and pages. */
export const kitRts: Plugin = {
  ...kitRtsContent,
  requires: ['kit-common', 'nav', 'ai'],
  resources: [RtsFog, RtsMatch, RtsScratch],
  systems: [rtsCommandsSystem, rtsSettleSystem, rtsOrdersSystem, combatSystem, rtsGatherSystem,
    rtsBuildSystem, rtsProduceSystem, rtsFogSystem, rtsVictorySystem],
};

/** This kit as the strategy contract describes one (docs/design/E29-strategy-contract.md). */
export const kitRtsModule: StrategySim = {
  content: kitRtsContent,
  plugin: kitRts,
  Side: RtsSide,
  Map: RtsMap,
  Unit: RtsUnit,
  Armed: RtsArmed,
  Gatherer,
  Builder,
  ResourceNode,
  DropOff,
  Building: RtsBuilding,
  Producer,
  order: orderUnits,
  place: placeBuilding,
  train,
  cancel: cancelTraining,
  canPlace,
  unit(world, e) {
    const u = world.get(e, RtsUnit);
    if (u === undefined) return undefined;
    const head = u.orders[0];
    const named = head?.order === 'attack' || head?.order === 'gather' || head?.order === 'build';
    return {
      doing: u.busy,
      order: head?.order ?? '',
      orders: u.orders.length,
      target: named ? head.target : u.target,
      held: world.get(e, Gatherer)?.held ?? 0,
    };
  },
  building(world, e) {
    const b = world.get(e, RtsBuilding);
    if (b === undefined) return undefined;
    const p = world.get(e, Producer);
    const head = p?.queue[0];
    const time = head === undefined ? 0 : typeOf(world, head)?.time ?? 0;
    return { progress: b.progress, done: b.done, queue: p?.queue ?? [], training: time > 0 ? Math.min(1, p!.progress / time) : 0 };
  },
  stock: stockOf,
  limit: (world, team) => ({ used: usedLimit(world, team), most: world.get(sideEntity(world, team), RtsSide)?.limit ?? 0 }),
  sees: visibleTo,
  explored: exploredBy,
  defeated: (world, team) => world.get(sideEntity(world, team), RtsSide)?.defeated ?? false,
  match(world) {
    const { over, winner } = world.resource(RtsMatch);
    return { over, winner };
  },
};
