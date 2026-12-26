// Which strategy module and which computer opponent the skirmish plays on. The game knows them only through the contracts
// (display-engine/contracts/strategy and display-engine/contracts/strategy-opponent).

import { type StrategySim } from 'display-engine/contracts/strategy/sim';
import { type StrategyOpponent } from 'display-engine/contracts/strategy-opponent/sim';
import { kitRtsModule } from 'display-engine/kit-rts/sim';
import { rtsOpponent } from 'display-engine/kit-rts-opponent/sim';

export const strategy: StrategySim = kitRtsModule;
export const opponent: StrategyOpponent = rtsOpponent(strategy);
