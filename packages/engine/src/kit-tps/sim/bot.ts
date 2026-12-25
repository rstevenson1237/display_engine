// The contract's scripted player, playing this kit (docs/design/E23-contract-trial.md).

import { ThirdPersonBot, type TpsBotOptions } from '../../contracts/third-person/sim/index.ts';
import { kitTpsModule } from './plugin.ts';

export type { TpsBotOptions, TpsBotSend, TpsBotState } from '../../contracts/third-person/sim/index.ts';

export class TpsBot extends ThirdPersonBot {
  constructor(options: TpsBotOptions = {}) {
    super(kitTpsModule, options);
  }
}
