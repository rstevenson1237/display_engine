// The kit-rts plugin (docs/design/E14-strategy-kit.md section 2): content configs list `kitRtsContent`; sims and pages
// list `kitRts` after `kitCommon`, with the nav and ai plugins (units walk `path` agents with steering).

import { type Plugin } from '../../core/index.ts';
import { RTS_COMMANDS, RTS_COMPONENTS, RTS_EVENTS, RTS_KINDS, RtsFog, RtsMatch } from './components.ts';
import { rtsCommandsSystem, rtsOrdersSystem } from './orders.ts';
import { combatSystem, RtsScratch } from './combat.ts';
import { rtsBuildSystem, rtsGatherSystem, rtsProduceSystem, rtsSettleSystem } from './economy.ts';
import { rtsFogSystem } from './fog.ts';
import { rtsVictorySystem } from './victory.ts';
import { rtsAiSystem } from './ai.ts';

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
  systems: [rtsCommandsSystem, rtsSettleSystem, rtsAiSystem, rtsOrdersSystem, combatSystem, rtsGatherSystem,
    rtsBuildSystem, rtsProduceSystem, rtsFogSystem, rtsVictorySystem],
};
