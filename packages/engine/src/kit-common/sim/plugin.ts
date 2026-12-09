// The kit-common plugin (docs/design/E11-first-person-kit.md section 2): content configs list `kitCommonContent`;
// sims and pages list `kitCommon`, which adds the systems. It needs the physics plugin for rays and sensors.

import { type Plugin } from '../../core/index.ts';
import { KIT_COMMON_COMPONENTS, KIT_COMMON_EVENTS, WeaponKind } from './components.ts';
import { corpsesSystem } from './health.ts';
import { projectilesSystem, weaponsSystem } from './weapons.ts';
import {
  DamageAction, doorsSystem, OpenDoorAction, pickupsSystem, spawnersSystem, zonesSystem,
} from './world-things.ts';

/** The components, the weapons table, the events and the actions: what content checking needs. */
export const kitCommonContent: Plugin = {
  name: 'kit-common',
  components: KIT_COMMON_COMPONENTS,
  kinds: [WeaponKind],
  events: KIT_COMMON_EVENTS,
  actions: [OpenDoorAction, DamageAction],
};

/** The kit with its systems, for sims and pages. */
export const kitCommon: Plugin = {
  ...kitCommonContent,
  requires: ['physics'],
  systems: [weaponsSystem, spawnersSystem, projectilesSystem, doorsSystem, pickupsSystem, zonesSystem, corpsesSystem],
};
