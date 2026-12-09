// display-engine/kit-common: the shared kit for pages (docs/design/E11-first-person-kit.md section 2): the simulation
// half, and labels over characters. Game sim code imports display-engine/kit-common/sim instead.

export * from './sim/index.ts';
export { worldLabels, type WorldLabels, type WorldLabelsOptions, type LabelInfo } from './labels.ts';
export { weaponSounds } from './sounds.ts';
