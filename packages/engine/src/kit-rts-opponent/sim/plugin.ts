// The kit's computer opponent as a plugin for any strategy module (docs/design/E29-strategy-contract.md). List it after
// the module's own plugin.

import { type Plugin } from '../../core/index.ts';
import { type StrategySim } from '../../contracts/strategy/sim/names.ts';
import { type StrategyOpponent } from '../../contracts/strategy-opponent/sim/names.ts';
import { memorySystem, opponentSystem, RtsOpponent } from './opponent.ts';

/** The computer opponent, playing on `strategy`. */
export function rtsOpponent(strategy: StrategySim): StrategyOpponent {
  const content: Plugin = { name: 'strategy-opponent', components: [RtsOpponent] };
  return { strategy, content, plugin: { ...content, requires: ['kit-rts'], systems: [memorySystem(strategy), opponentSystem(strategy)] } };
}
