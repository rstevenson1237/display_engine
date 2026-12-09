// display-engine/ai: steering and separation, state machines, small behaviour trees, and sight and hearing
// (docs/design/E10-navigation-and-ai.md section 3).

export { Steering, steer, SteerScratch } from './steering.ts';
export { Brain, defineMachine, type MachineContext, type MachineState, type MachineDefinition } from './machine.ts';
export {
  Behaviour, defineBehaviour, sequence, selector, invert, condition, action, type Status, type LeafContext,
  type BehaviourNode,
} from './behaviour.ts';
export {
  Sight, Hearing, Noticeable, Spotted, Lost, Noise, Heard, MakeNoise, makeNoise, canSee, sense, type LineCheck,
} from './senses.ts';
export { aiPlugin, aiContent, aiOf, AiRef, AiState, steerSystem, sensesSystem, aiDebugSystem, type AiPlugin, type AiHost } from './plugin.ts';
