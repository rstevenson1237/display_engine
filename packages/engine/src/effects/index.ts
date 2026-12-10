// display-engine/effects: shader particles and artgen effect sprites, played at entity anchors when the sim asks
// (docs/design/E16-effects-and-performance.md).

export { effectsPlugin, type EffectsOptions, type EffectsPlugin, type EffectsStats } from './plugin.ts';
export { ParticleField, type ParticlesData } from './particles.ts';
export {
  ParticlesKind, EffectKind, Effects, EffectRequested, SpawnEffect, effectsContent,
} from './sim/index.ts';
