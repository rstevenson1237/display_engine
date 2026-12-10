// display-engine/kit-rts/sim: the simulation half of the strategy kit (docs/design/E14-strategy-kit.md section 2):
// sides and stock, order queues and formations, combat, gathering, building, production, fog of war, victory and the
// computer opponent. Game sim code imports this.

export * from './components.ts';
export {
  rtsSettings, groundAt, sideOf, sideEntity, teamOfPlayer, stockOf, typeOf, canAfford, pay, addStock, limitOf, usedLimit, mapOf,
  halfSize, radiusOf, edgeDistance, edgePoint,
} from './common.ts';
export { formationSlots, type FormationUnit, type Slot } from './formation.ts';
export {
  orderUnits, giveOrder, popOrder, walkEnded, rtsCommandsSystem, rtsOrdersSystem, type OrderName, type OrderRequest,
} from './orders.ts';
export {
  canPlace, footprintOf, placeBuilding, train, cancelTraining, nearestNode, rtsSettleSystem, rtsGatherSystem,
  rtsBuildSystem, rtsProduceSystem, type Placement,
} from './economy.ts';
export { CombatScratch, RtsScratch, combatSystem, fillHash, nearestHostile } from './combat.ts';
export { visibleTo, exploredBy, fogCell, bitAt, unpack, resetFog, updateFog, rtsFogSystem } from './fog.ts';
export { forces, rtsVictorySystem } from './victory.ts';
export { aiThink, rtsAiSystem } from './ai.ts';
export { kitRts, kitRtsContent } from './plugin.ts';
