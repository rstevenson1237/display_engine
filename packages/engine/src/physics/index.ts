// display-engine/physics: Rapier bodies and colliders kept in step with components, casts, events, layers, debug
// lines, state save, and the character body (docs/design/E5-physics-and-character.md).

export { RigidBody, Collider, CharacterBody, PHYSICS_COMPONENTS } from './components.ts';
export {
  PhysicsSettingsKind, PhysicsLayerKind, Collision, Trigger, Landed, PHYSICS_KINDS, PHYSICS_EVENTS, physicsContent,
} from './kinds.ts';
export { layerTable, MAX_LAYERS, type LayerTable } from './layers.ts';
export { loadRapier, type Rapier } from './rapier.ts';
export {
  stepCharacter, type CharacterCaster, type CharacterData, type CastHit, type Push, type StepResult,
} from './character.ts';
export {
  PhysicsWorld, type PhysicsSettings, type Hit, type CastFilter, type LineSink, type PhysicsSave,
} from './world.ts';
export {
  physicsPlugin, physicsOf, PhysicsRef, physicsSystem, physicsDebugSystem, type PhysicsPlugin, type PhysicsHost,
} from './plugin.ts';
