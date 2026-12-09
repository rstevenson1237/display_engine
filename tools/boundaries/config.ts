// Which layer each part of the engine belongs to, from docs/PLAN.md section 5.1, and which parts must follow the rules
// for simulation code from docs/design/E1-E2-data-contract.md section 4.11.
//
// A new module folder under packages/engine/src must be added here, or the lint fails. That is deliberate: someone has
// to decide where a module sits before it can import anything.

/** Layers from the top of the plan's table down. A file may import from its own layer or any layer above it. */
export const LAYERS = ['core', 'simulation', 'client', 'kit', 'game'] as const;
export type Layer = (typeof LAYERS)[number];

export interface Area {
  /** The layer this area belongs to. */
  layer: Layer;
  /** True when the area must follow the rules for simulation code: no clocks, no browser objects, no free state. */
  sim: boolean;
}

/**
 * Engine areas by path prefix under packages/engine/src. The longest matching prefix wins, so `procgen/gen/` can be
 * simulation code while the rest of `procgen/` is client code.
 */
export const ENGINE_AREAS: Record<string, Area> = {
  'core/': { layer: 'core', sim: true },
  'content/': { layer: 'core', sim: true },
  // The data side of drawing: components and kinds that prefabs name and game systems set (E3 design note 3).
  'scene/': { layer: 'core', sim: true },
  // The content compiler's Node and Vite entry points: they read files and watch folders, so the simulation rules
  // do not apply. Nothing in the sim imports them.
  'content/dev/': { layer: 'client', sim: false },
  'physics/': { layer: 'simulation', sim: true },
  'nav/': { layer: 'simulation', sim: true },
  'ai/': { layer: 'simulation', sim: true },
  'procgen/gen/': { layer: 'simulation', sim: true },
  'procgen/': { layer: 'client', sim: false },
  'render/': { layer: 'client', sim: false },
  'assets/': { layer: 'client', sim: false },
  'input/': { layer: 'client', sim: false },
  // Components, actions and events that ask for sound (E9 design note 2.2): game state, so the sim rules apply.
  'audio/sim/': { layer: 'simulation', sim: true },
  'audio/': { layer: 'client', sim: false },
  'ui/': { layer: 'client', sim: false },
  'artgen/': { layer: 'client', sim: false },
  'debug/': { layer: 'client', sim: false },
};

/** Kit modules. Each kit has a simulation half in `<kit>/sim/` and a view half everywhere else. */
export const KITS = ['kit-common', 'kit-fps', 'kit-tps', 'kit-rts'] as const;

/**
 * Names that simulation code may not use as free identifiers. Clocks and timers make runs differ, and browser objects
 * do not exist in Node, where simulation tests run.
 */
export const BANNED_GLOBALS: Record<string, string> = {
  Date: 'clocks make runs differ: use the tick number from the sim',
  performance: 'clocks make runs differ: measure time in the debug module, outside the sim',
  setTimeout: 'timers run outside ticks: use a timer component counted in ticks',
  setInterval: 'timers run outside ticks: use a timer component counted in ticks',
  setImmediate: 'timers run outside ticks: use a timer component counted in ticks',
  queueMicrotask: 'work outside ticks breaks repeatability: do it inside a system',
  requestAnimationFrame: 'frames are a client idea: put frame work in a client module',
  cancelAnimationFrame: 'frames are a client idea: put frame work in a client module',
  window: 'browser objects do not exist in Node: move this to a client module',
  document: 'browser objects do not exist in Node: move this to a client module',
  navigator: 'browser objects do not exist in Node: move this to a client module',
  location: 'browser objects do not exist in Node: move this to a client module',
  localStorage: 'browser storage is client state: saving goes through sim.snapshot()',
  sessionStorage: 'browser storage is client state: saving goes through sim.snapshot()',
  indexedDB: 'browser storage is client state: saving goes through sim.snapshot()',
  fetch: 'loading is client work: the sim reads content that is already loaded',
  XMLHttpRequest: 'loading is client work: the sim reads content that is already loaded',
  WebSocket: 'networking is out of scope for version 1 and belongs in a client module',
  Worker: 'workers are client work: see the procgen worker pool',
  crypto: 'crypto random numbers make runs differ: use the seeded random stream',
};

/** `Math.<name>` calls that simulation code may not make. */
export const BANNED_MATH: Record<string, string> = {
  random: 'unseeded random numbers make runs differ: use the seeded random stream from the sim',
};

/** The three.js names simulation code may import: the maths classes, which run in Node. */
export const THREE_MATHS = new Set([
  'Box2', 'Box3', 'Color', 'Cylindrical', 'Euler', 'Frustum', 'Line3', 'MathUtils', 'Matrix2', 'Matrix3', 'Matrix4',
  'Plane', 'Quaternion', 'Ray', 'Sphere', 'Spherical', 'SphericalHarmonics3', 'Triangle', 'Vector2', 'Vector3',
  'Vector4',
]);
