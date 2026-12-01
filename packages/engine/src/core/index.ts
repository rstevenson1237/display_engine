// The core module: entities, components, systems, the fixed-tick loop and the rest of the data model.
// Phase E1 builds it from docs/design/E1-E2-data-contract.md. Until then it exports only the engine version,
// so the package, its entry point and the boundary lint have something real to check.

/** The engine's version. It goes into saved games and reproduction bundles from E15. */
export const ENGINE_VERSION = '0.0.0';
