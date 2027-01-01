import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SIM_EXCEPTIONS } from './config.ts';
import { lintFile, placeOf, type Violation } from './lint.ts';

const lint = (path: string, text: string): Violation[] => lintFile({ path, text });
const rules = (path: string, text: string): string[] => lint(path, text).map((v) => v.rule);

describe('placeOf', () => {
  it('puts engine modules in their layers', () => {
    expect(placeOf('packages/engine/src/core/world.ts')).toMatchObject({ layer: 'core', sim: true });
    expect(placeOf('packages/engine/src/physics/world.ts')).toMatchObject({ layer: 'simulation', sim: true });
    expect(placeOf('packages/engine/src/render/views.ts')).toMatchObject({ layer: 'client', sim: false });
  });

  it('splits procgen into simulation generators and client workers', () => {
    expect(placeOf('packages/engine/src/procgen/gen/terrain.ts')).toMatchObject({ layer: 'simulation', sim: true });
    expect(placeOf('packages/engine/src/procgen/pool.ts')).toMatchObject({ layer: 'client', sim: false });
  });

  it('splits kits into a sim half and a view half', () => {
    expect(placeOf('packages/engine/src/kit-fps-player/sim/weapons.ts')).toMatchObject({ layer: 'kit', sim: true });
    expect(placeOf('packages/engine/src/kit-fps-player/view/hud.ts')).toMatchObject({ layer: 'kit', sim: false });
  });

  it('puts contracts with the kits, with their names under the sim rules', () => {
    expect(placeOf('packages/engine/src/contracts/third-person/sim/names.ts')).toMatchObject({ layer: 'kit', sim: true });
    expect(placeOf('packages/engine/src/contracts/third-person/checks/index.ts')).toMatchObject({ layer: 'kit', sim: false });
    expect(rules('packages/engine/src/kit-tps/sim/melee.ts', `import { Swing } from '../../contracts/third-person/sim/names.ts';`)).toEqual([]);
    expect(rules('packages/engine/src/contracts/third-person/sim/bot.ts', `import { x } from '../../../kit-tps/sim/melee.ts';`)).toEqual(['kit-to-kit']);
    expect(placeOf('packages/engine/src/contracts/strategy/sim/bot.ts')).toMatchObject({ layer: 'kit', sim: true });
    expect(placeOf('packages/engine/src/contracts/strategy-opponent/sim/names.ts')).toMatchObject({ layer: 'kit', sim: true });
    // An opponent sees a strategy module only through the contract.
    expect(rules('packages/engine/src/kit-rts-opponent/sim/opponent.ts', `import { order } from '../../kit-rts/sim/orders.ts';`)).toEqual(['kit-to-kit']);
    // A game's own module takes the names by package name.
    expect(rules('examples/arena/src/third-person/sim/melee.ts', `import { Swing } from 'display-engine/contracts/third-person/sim';`)).toEqual([]);
  });

  it('treats example games as the game layer, with sim/ folders under the sim rules', () => {
    expect(placeOf('examples/crypt/src/main.ts')).toMatchObject({ layer: 'game', sim: false });
    expect(placeOf('examples/crypt/src/sim/regen.ts')).toMatchObject({ layer: 'game', sim: true });
  });

  it('ignores files outside the engine and the examples', () => {
    expect(placeOf('tools/session/cli.ts')).toBeUndefined();
  });
});

describe('layers', () => {
  it('lets a layer import from itself and from the layers above it', () => {
    expect(lint('packages/engine/src/render/views.ts', `import { x } from '../core/world.ts';`)).toEqual([]);
    expect(lint('packages/engine/src/physics/world.ts', `import { x } from 'display-engine/core';`)).toEqual([]);
    expect(lint('examples/crypt/src/main.ts', `import { render } from 'display-engine/render';`)).toEqual([]);
  });

  it('stops core from importing a lower layer', () => {
    const v = lint('packages/engine/src/core/world.ts', `import { draw } from '../render/index.ts';`);
    expect(v).toHaveLength(1);
    expect(v[0]).toMatchObject({ rule: 'layer', line: 1, column: 1 });
    expect(v[0]!.message).toContain('core code may not import client code');
  });

  it('stops the simulation layer from importing the client layer by package name', () => {
    expect(rules('packages/engine/src/nav/grid.ts', `export { thing } from 'display-engine/render';`)).toEqual(['layer']);
  });

  it('checks dynamic imports too', () => {
    expect(rules('packages/engine/src/core/sim.ts', `const m = await import('../ui/index.ts');`)).toEqual(['layer']);
  });

  it('stops simulation code in a kit or game from importing client code', () => {
    expect(rules('packages/engine/src/kit-fps-player/sim/weapons.ts', `import { x } from '../view/hud.ts';`))
      .toEqual(['sim-imports-client']);
    expect(rules('examples/crypt/src/sim/regen.ts', `import { x } from 'display-engine/render';`))
      .toEqual(['sim-imports-client']);
  });

  it('lets a kit view import its own sim half, and kits import kit-common only', () => {
    expect(rules('packages/engine/src/kit-fps-player/view/hud.ts', `import { x } from '../sim/weapons.ts';`)).toEqual([]);
    expect(rules('packages/engine/src/kit-fps-player/sim/a.ts', `import { x } from '../../kit-common/sim/health.ts';`)).toEqual([]);
    expect(rules('packages/engine/src/kit-tps/sim/a.ts', `import { x } from '../../kit-fps-player/sim/weapons.ts';`))
      .toEqual(['kit-to-kit']);
  });

  it('makes a game import the engine by package name, not by relative path', () => {
    expect(rules('examples/crypt/src/main.ts', `import { x } from '../../../packages/engine/src/core/index.ts';`))
      .toEqual(['cross-package']);
  });

  it('reports a module folder that has no layer yet', () => {
    expect(rules('packages/engine/src/netcode/index.ts', `export const x = 1;`)).toEqual(['unknown-module']);
    expect(rules('packages/engine/src/loose.ts', `export const x = 1;`)).toEqual(['unknown-module']);
  });
});

describe('simulation rules', () => {
  const core = 'packages/engine/src/core/x.ts';

  it('bans clocks, timers and Math.random', () => {
    const v = lint(core, [
      'export function f() {',
      '  const a = Date.now();',
      '  const b = performance.now();',
      '  setTimeout(() => {}, 1);',
      '  return Math.random() + a + b;',
      '}',
    ].join('\n'));
    expect(v.map((x) => [x.rule, x.line])).toEqual([['sim-global', 2], ['sim-global', 3], ['sim-global', 4], ['sim-global', 5]]);
    expect(v[3]!.message).toContain('seeded random stream');
  });

  it('bans inexact Math functions, ** and three.js methods that use them, except in same-maths itself', () => {
    const v = lint(core, [
      'export function f(q: any, v: any, x: number) {',
      '  q.setFromAxisAngle(v, x);',
      '  v.applyAxisAngle(v, Math.sin(x));',
      '  return Math.hypot(x, x) + x ** 2 + Math.sqrt(x) + Math.floor(x);',
      '}',
    ].join('\n'));
    expect(v.map((x) => [x.rule, x.line])).toEqual([
      ['sim-maths', 2], ['sim-maths', 3], ['sim-maths', 3], ['sim-maths', 4], ['sim-maths', 4],
    ]);
    expect(v[0]!.message).toContain('setYaw or setAxisAngle');
    expect(v[2]!.message).toContain('sameSin');
    expect(rules('packages/engine/src/core/same-maths.ts', 'export const a = (y: number, x: number) => Math.atan2(y, x);'))
      .toEqual([]);
    expect(rules('packages/engine/src/core/same-maths.ts', 'export const r = () => Math.random();')).toEqual(['sim-global']);
    expect(rules('packages/engine/src/render/x.ts', 'export const s = (x: number) => Math.sin(x) ** 2;')).toEqual([]);
  });

  it('lets a file listed in SIM_EXCEPTIONS use the names listed for it, and no others', () => {
    const drawing = 'packages/engine/src/maps/dungeon/render.ts';
    expect(rules(drawing, 'export const a = (x: number) => Math.sin(x) + Math.hypot(x, 1);')).toEqual([]);
    expect(rules(drawing, 'export const a = (x: number) => Math.exp(x);')).toEqual(['sim-maths']);
    expect(rules(drawing, 'export const a = () => Date.now() + Math.random();')).toEqual(['sim-global', 'sim-global']);
    expect(rules('packages/engine/src/maps/dungeon/generate.ts', 'export const a = (x: number) => Math.sin(x);')).toEqual(['sim-maths']);
    for (const file of Object.keys(SIM_EXCEPTIONS)) expect(existsSync(new URL(`../../${file}`, import.meta.url)), file).toBe(true);
  });

  it('bans browser objects', () => {
    expect(rules(core, `export const w = window.innerWidth;`)).toEqual(['sim-global']);
    expect(rules(core, `export const el = () => document.body;`)).toEqual(['sim-global']);
    expect(rules(core, `export const n = () => navigator.userAgent;`)).toEqual(['sim-global']);
  });

  it('allows the same names as properties, keys, locals and types', () => {
    const text = [
      'export interface Clock { performance: number }',
      'export function f(window: number, o: { document: string }) {',
      '  const x = { Date: 1, setTimeout: 2 };',
      '  const d: Document | undefined = undefined;',
      '  return o.document + window + x.Date + Math.floor(1.5) + String(d);',
      '}',
    ].join('\n');
    expect(lint(core, text)).toEqual([]);
  });

  it('bans module-level let and var, but allows const', () => {
    expect(rules(core, `let counter = 0;\nexport const next = () => ++counter;`)).toEqual(['sim-module-state']);
    expect(rules(core, `var x = 0;`)).toEqual(['sim-module-state']);
    expect(rules(core, `export const LIMIT = 10;\nexport function f() { let i = 0; return i; }`)).toEqual([]);
  });

  it('allows only the maths classes from three.js', () => {
    expect(rules(core, `import { Vector3, Quaternion, type Object3D } from 'three';`)).toEqual([]);
    expect(rules(core, `import type { Scene } from 'three';`)).toEqual([]);
    expect(rules(core, `import { Vector3, Mesh } from 'three';`)).toEqual(['sim-three']);
    expect(rules(core, `import * as THREE from 'three';`)).toEqual(['sim-three']);
    expect(rules(core, `import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';`)).toEqual(['sim-three']);
    expect(rules(core, `export * from 'three';`)).toEqual(['sim-three']);
  });

  it('does not apply to client code', () => {
    const text = `import * as THREE from 'three';\nlet t = performance.now();\nexport const w = window;`;
    expect(lint('packages/engine/src/render/x.ts', text)).toEqual([]);
  });

  it('does not apply the global rules to test files, which may time themselves', () => {
    expect(lint('packages/engine/src/core/x.test.ts', `const t0 = performance.now();`)).toEqual([]);
  });

  it('applies to sim folders in example games', () => {
    expect(rules('examples/crypt/src/sim/regen.ts', `export const r = () => Math.random();`)).toEqual(['sim-global']);
    expect(rules('examples/crypt/src/main.ts', `export const r = () => Math.random();`)).toEqual([]);
  });
});
