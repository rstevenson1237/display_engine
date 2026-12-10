// The kit-common plugin (docs/design/E11-first-person-kit.md section 2): content configs list `kitCommonContent`;
// sims and pages list `kitCommon`, which adds the systems. It needs the physics plugin for rays and sensors.

import { type Plugin } from '../../core/index.ts';
import { KIT_COMMON_COMPONENTS, KIT_COMMON_EVENTS, WeaponKind } from './components.ts';
import { corpsesSystem, teamColorsSystem } from './health.ts';
import { WaveCleared, WaveGate, WaveKind, Waves, WavesDone, WaveStarted, wavesSystem } from './waves.ts';
import { projectilesSystem, weaponsSystem } from './weapons.ts';
import {
  DamageAction, doorsSystem, OpenDoorAction, pickupsSystem, spawnersSystem, zonesSystem,
} from './world-things.ts';

/** The components, the weapons table, the events and the actions: what content checking needs. */
export const kitCommonContent: Plugin = {
  name: 'kit-common',
  components: [...KIT_COMMON_COMPONENTS, Waves, WaveGate],
  kinds: [WeaponKind, WaveKind],
  events: [...KIT_COMMON_EVENTS, WaveStarted, WaveCleared, WavesDone],
  actions: [OpenDoorAction, DamageAction],
};

/** The kit with its systems, for sims and pages. */
export const kitCommon: Plugin = {
  ...kitCommonContent,
  requires: ['physics'],
  systems: [wavesSystem, weaponsSystem, spawnersSystem, projectilesSystem, doorsSystem, pickupsSystem, zonesSystem, corpsesSystem,
    teamColorsSystem],
};
