// display-engine/kit-common/sim: the simulation half of the shared kit (docs/design/E11-first-person-kit.md section 2):
// health and damage, teams, weapons, projectiles, pickups, zones, doors, spawners and waves. Game sim code imports this.

export {
  Health, Team, Armed, Arsenal, WeaponSwitched, Projectile, Collector, Pickup, Zone, Door, Spawner, WorldLabel,
  WeaponKind, Damaged, Died, Shot, PickedUp, ZoneEntered, DoorOpened, DoorLocked, Spawned, PlayerDied, KIT_COMMON_COMPONENTS, KIT_COMMON_EVENTS,
} from './components.ts';
export { damage, guard, heal, hostile, alive, corpsesSystem, teamColorsSystem } from './health.ts';
export {
  fireWeapon, weaponOf, ammoOf, weaponsSystem, projectilesSystem, carriedWeapons, switchWeapon, nextWeapon, giveWeapon,
} from './weapons.ts';
export {
  hasItem, giveItem, openDoor, pickupsSystem, zonesSystem, doorsSystem, spawnersSystem, OpenDoorAction, DamageAction,
} from './world-things.ts';
export {
  Waves, WaveGate, WaveKind, WaveStarted, WaveCleared, WavesDone, wavesOf, findWaves, wavesSystem,
} from './waves.ts';
export { kitCommon, kitCommonContent } from './plugin.ts';
