// The content module: KDL content files checked against the schemas plugins register, compiled to one data file, and
// read at run time. Built in phase E2 from docs/design/E1-E2-data-contract.md section 5.

export {
  type ErrorCode, type ContentError, type ContentWarning, type Place, formatError, formatWarning, nearest, editDistance,
  MAX_ERRORS,
} from './errors.ts';
export { type Partial, type DecodeContext, resolveEntities } from './decode.ts';
export {
  PrefabKind, LevelKind, LanguageKind, GameKind, CORE_KINDS, CONTENT_FORMAT, contentHash,
  type GameSettings, type CompiledContent, type PrefabRecord, type ChildRecord, type SpawnRecord, type RuleRecord,
  type ActionRecord, type LevelRecord, type GenerateRecord, type ComponentsRecord,
} from './kinds.ts';
export {
  Content, ContentRef, contentOf, findByName, instantiatePrefab, type InstantiateOptions,
} from './store.ts';
export { LevelState, LevelAnchors, LevelLoaded, Persist, loadLevel, publishHandAnchors } from './level.ts';
export { memoryFiles, parseDataFile, scenePlacements, type DataFiles, type ScenePlacement } from './scene.ts';
export {
  Generated, GenerateStats, levelRequests, requestKey, resultOf, runLevelGenerators, republishLevel,
  type GenerateRequest,
} from './generate.ts';
export { defineAction, CORE_ACTIONS, rulesSystem, levelChangeSystem } from './rules.ts';
export { contentPluginBase, contentPluginFor, loadContent } from './plugin.ts';
export {
  compileContent, compileRegistry, contentJson, contentTs, sortKeys,
  type SourceFile, type ContentLayer, type CompileResult, type CompileOptions,
} from './compile.ts';
export { fitLevelState, reloadContent, type ReloadResult } from './reload.ts';
export { contentReference } from './reference.ts';
