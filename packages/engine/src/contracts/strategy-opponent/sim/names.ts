// The shape of a computer opponent for strategy games (docs/design/E29-strategy-contract.md). It is written for any module
// that follows the strategy contract, and sees one only through it. The rules are in
// packages/engine/contracts/strategy-opponent/SKILL.md; the record it reads, `rts-ai`, is in the strategy contract's names.

import { type Plugin } from '../../../core/index.ts';
import { type StrategySim } from '../../strategy/sim/names.ts';

/** The contract's version. It rises when an opponent that passed the checks before may no longer pass. */
export const STRATEGY_OPPONENT_CONTRACT = 1;

/** A computer opponent, made for one strategy module. */
export interface StrategyOpponent {
  /** The module it plays on. It uses this one and no other. */
  strategy: StrategySim;
  /** The components it keeps its memory in, for `content.config.ts`. No systems. */
  content: Plugin;
  /** The same with the systems. It is named `strategy-opponent` in either form. List it after `strategy.plugin`. */
  plugin: Plugin;
}
