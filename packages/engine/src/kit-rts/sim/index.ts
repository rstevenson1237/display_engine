// display-engine/kit-rts/sim: the simulation half of the strategy kit (docs/design/E14-strategy-kit.md section 2):
// sides and stock, order queues and formations, combat, gathering, building, production, fog of war and victory. Game sim
// code imports this. The computer opponent is display-engine/kit-rts-opponent/sim.
// Not a released entry point: the example module of the strategy contract (docs/design/E31-kits-as-examples.md).

export * from './components.ts';
export { type OrderName, type OrderRequest, type Placement } from '../../contracts/strategy/sim/names.ts';
export {
  rtsSettings, groundAt, sideOf, sideEntity, teamOfPlayer, stockOf, typeOf, canAfford, pay, addStock, limitOf, usedLimit, mapOf,
  halfSize, radiusOf, edgeDistance, edgePoint,
} from './common.ts';
export { formationSlots, type FormationUnit, type Slot } from './formation.ts';
export {
  orderUnits, giveOrder, popOrder, walkEnded, rtsCommandsSystem, rtsOrdersSystem,
} from './orders.ts';
export {
  canPlace, footprintOf, placeBuilding, train, cancelTraining, nearestNode, rtsSettleSystem, rtsGatherSystem,
  rtsBuildSystem, rtsProduceSystem,
} from './economy.ts';
export { CombatScratch, RtsScratch, combatSystem, fillHash, nearestHostile } from './combat.ts';
export { visibleTo, exploredBy, fogCell, bitAt, unpack, resetFog, updateFog, rtsFogSystem } from './fog.ts';
export { forces, rtsVictorySystem } from './victory.ts';
export { kitRts, kitRtsContent, kitRtsModule } from './plugin.ts';
