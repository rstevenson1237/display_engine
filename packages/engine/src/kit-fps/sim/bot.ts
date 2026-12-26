// The contract's scripted player, playing this kit (docs/design/E28-first-person-contract.md section 4).

import { FirstPersonBot, type FpsBotOptions } from '../../contracts/first-person/sim/index.ts';
import { kitFpsModule } from './plugin.ts';

export type { BotSend, BotState, FpsBotOptions } from '../../contracts/first-person/sim/index.ts';

export class FpsBot extends FirstPersonBot {
  constructor(options: FpsBotOptions = {}) {
    super(kitFpsModule, options);
  }
}
