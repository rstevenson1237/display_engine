// The core module: entities, components, systems, the fixed-tick loop, events, commands, seeded random numbers,
// resources, plugins, and snapshot and restore. Built in phase E1 from docs/design/E1-E2-data-contract.md.

export { ENGINE_VERSION } from './version.ts';

export {
  t, Field, defineComponent, defineEvent, defineCommand, defineResource, defineKind, defineLevelBlock, defineGenerator, kebab, createData, cloneData,
  saveData, loadData,
  type FieldKind, type FieldInfo, type FieldValue, type Schema, type DataOf, type SaveValue, type FileData, type Component,
  type ComponentInit, type ComponentOptions, type VersionOptions, type Migration, type EventType, type CommandType, type Resource, type Kind, type KindOptions, type LevelBlock, type Generator, type GeneratorRun, type GenerateContext,
} from './schema.ts';
export { indexOf, generationOf, makeId, MAX_ENTITIES, type Entity } from './entity.ts';
export { World, Query, type Hook, type SpawnPart, type Instantiator } from './world.ts';
export {
  defineSystem, orderSystems, TICK_STAGES, FRAME_STAGES, type System, type Stage, type TickStage, type FrameStage,
} from './schedule.ts';
export { type Delivered, type CommandRecord } from './commands.ts';
export { Random, hash32, seedFor, type RandomState } from './random.ts';
export { canonicalJson, fnv64, SNAPSHOT_FORMAT, type Snapshot } from './snapshot.ts';
export { SpatialHash } from './spatial.ts';
export {
  sameSin, sameCos, sameTan, sameAtan2, sameHypot, wrapAngle, setYaw, setAxisAngle, rotateAxisAngle, setEulerYXZ,
} from './same-maths.ts';
export { Transform, Parent, Name, Origin, CORE_COMPONENTS, worldTransform } from './components.ts';
export { registerPlugins, type Plugin, type Action, type ActionContext, type Registry } from './plugin.ts';
export {
  createSim, corePlugin, type Sim, type SimOptions, type SendOptions, type ContentSource, type RestoreOptions,
  type RestoreReport,
} from './sim.ts';
export { migrateSnapshot, currentVersions, type MigrationNotes, type UnknownNames } from './migrate.ts';
export { makeSave, readSave, loadSave, levelOf, SAVE_KIND, SAVE_FORMAT, type SaveFile } from './save.ts';
export {
  Recorder, playBundle, startBundle, checkBundle, readBundle, REPLAY_KIND, REPLAY_FORMAT, type ReplayBundle, type HeadlessGame,
  type ReplayResult,
} from './replay.ts';
