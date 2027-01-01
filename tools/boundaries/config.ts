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
  // The theme record and what assets get of it (E25): menus, light, sound and the content compiler all read it.
  'theme/': { layer: 'core', sim: true },
  // Makers (E27): what code that makes an asset gives, and the files it becomes. Plain functions, so an asset is the same wherever it is made.
  'makers/': { layer: 'core', sim: true },
  // The content compiler's Node and Vite entry points: they read files and watch folders, so the simulation rules
  // do not apply. Nothing in the sim imports them.
  'content/dev/': { layer: 'client', sim: false },
  // Moved in from artgen (E24): the seeded random numbers, exact maths, grids and line tracing that `maps` and `soundgen` share.
  'primitives/': { layer: 'core', sim: true },
  // Sounds and tunes as samples (E24): plain functions with no imports, which the audio workers call.
  'soundgen/': { layer: 'core', sim: true },
  // Terrain, dungeon and tile maps (E24): `procgen/gen` builds levels from them, so the same seed must always give the same map.
  'maps/': { layer: 'simulation', sim: true },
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
  // The review page (E20, E26): a tool for people, never part of a running game.
  'review/': { layer: 'client', sim: false },
  'ui/': { layer: 'client', sim: false },
  'artgen/': { layer: 'client', sim: false },
  // The sprite player and its adapters (E24).
  'sprites/': { layer: 'client', sim: false },
  'debug/': { layer: 'client', sim: false },
  // Effects (E16): the records, component, action and event the sim names are game data; drawing them is client work.
  'effects/sim/': { layer: 'simulation', sim: true },
  'effects/': { layer: 'client', sim: false },
  // Save slots in browser storage (E15): client state, never seen by the sim.
  'save/': { layer: 'client', sim: false },
  // Contracts (E23): the names a module of a game shares with the rest, and the checks it must pass. They sit with the
  // kits, which use them. The checks measure time, so only the `sim/` halves follow the simulation rules.
  'contracts/': { layer: 'kit', sim: false },
  'contracts/first-person/sim/': { layer: 'kit', sim: true },
  'contracts/fps-player/sim/': { layer: 'kit', sim: true },
  'contracts/fps-enemy/sim/': { layer: 'kit', sim: true },
  'contracts/third-person/sim/': { layer: 'kit', sim: true },
  'contracts/strategy/sim/': { layer: 'kit', sim: true },
  'contracts/strategy-opponent/sim/': { layer: 'kit', sim: true },
};

/** Kit modules. Each kit has a simulation half in `<kit>/sim/` and a view half everywhere else. */
export const KITS = ['kit-common', 'kit-fps-player', 'kit-fps-enemy', 'kit-tps', 'kit-rts', 'kit-rts-opponent'] as const;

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

const SAME_MATHS_WHY = 'Node and browsers round it differently, so a browser recording replays to another state in Node:'
  + ' use sameSin, sameCos, sameTan, sameAtan2 or sameHypot from display-engine/core (E13, E15)';

/** `Math.<name>` calls that simulation code may not make. */
export const BANNED_MATH: Record<string, string> = {
  random: 'unseeded random numbers make runs differ: use the seeded random stream from the sim',
  ...Object.fromEntries([
    'sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'atan2', 'sinh', 'cosh', 'tanh', 'asinh', 'acosh', 'atanh', 'exp',
    'expm1', 'log', 'log1p', 'log2', 'log10', 'pow', 'cbrt', 'hypot',
  ].map((name) => [name, SAME_MATHS_WHY])),
};

/** The three.js names simulation code may import: the maths classes, which run in Node. */
export const THREE_MATHS = new Set([
  'Box2', 'Box3', 'Color', 'Cylindrical', 'Euler', 'Frustum', 'Line3', 'MathUtils', 'Matrix2', 'Matrix3', 'Matrix4',
  'Plane', 'Quaternion', 'Ray', 'Sphere', 'Spherical', 'SphericalHarmonics3', 'Triangle', 'Vector2', 'Vector3',
  'Vector4',
]);

/**
 * Methods that call inexact `Math` functions inside three.js. The lint has no types, so the method name is enough.
 * Each line says what to use instead, from `display-engine/core`.
 */
export const BANNED_METHODS: Record<string, string> = {
  setFromAxisAngle: 'setYaw or setAxisAngle',
  setFromEuler: 'setEulerYXZ',
  applyAxisAngle: 'rotateAxisAngle',
  applyEuler: 'setEulerYXZ then applyQuaternion',
  makeRotationX: 'setAxisAngle then makeRotationFromQuaternion',
  makeRotationY: 'setYaw then makeRotationFromQuaternion',
  makeRotationZ: 'setAxisAngle then makeRotationFromQuaternion',
  makeRotationAxis: 'setAxisAngle then makeRotationFromQuaternion',
  makeRotationFromEuler: 'setEulerYXZ then makeRotationFromQuaternion',
  setFromQuaternion: 'sameAtan2 on the quaternion\'s parts',
  angleTo: 'sameAtan2 of the cross and dot products',
  slerp: 'a normalised lerp, or setAxisAngle',
  slerpQuaternions: 'a normalised lerp, or setAxisAngle',
  rotateTowards: 'setAxisAngle',
  setFromSphericalCoords: 'sameSin and sameCos',
  setFromCylindricalCoords: 'sameSin and sameCos',
  setFromSpherical: 'sameSin and sameCos',
  setFromCylindrical: 'sameSin and sameCos',
  rotateAround: 'sameSin and sameCos',
};

/** Files that implement the same maths, and so may use the functions they replace for exact cases. */
export const SAME_MATHS_FILES = new Set(['packages/engine/src/core/same-maths.ts']);

/**
 * Files moved in from artgen (E24) that break a simulation rule on purpose, the names each may use, and why that is safe. Rewriting them
 * would change what they draw, and no generated level comes from them.
 */
export const SIM_EXCEPTIONS: Record<string, { names: readonly string[]; why: string }> = {
  'packages/engine/src/primitives/noise.ts': { names: ['hypot'], why: 'cell noise for textures, which no map generator calls' },
  'packages/engine/src/maps/dungeon/render.ts': { names: ['sin', 'cos', 'atan2', 'hypot'], why: 'draws a map to SVG' },
  'packages/engine/src/maps/dungeon/edit.ts': { names: ['random'], why: 'an editing command asked for a new seed without naming one' },
  'packages/engine/src/maps/dungeon/nested.ts': { names: ['Date'], why: 'the report says how long each step took' },
  'packages/engine/src/maps/settlement/layout.ts': { names: ['sin', 'cos', 'atan2', 'hypot'], why: 'settlement maps are not generated here, only shown as tiles' },
  'packages/engine/src/maps/settlement/fixtures.ts': { names: ['sin', 'cos'], why: 'draws furniture to SVG' },
};
