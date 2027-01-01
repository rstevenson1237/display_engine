// display-engine/kit-fps-enemy/sim: the kit's first-person enemies (docs/design/E11-first-person-kit.md section 3.2): one state
// machine that stands, chases and attacks.
// Not a released entry point: the example module of the fps-enemy contract (docs/design/E31-kits-as-examples.md).

export { FpsEnemy, fpsEnemyMachine, fpsEnemyAlarmSystem, fpsEnemyNoiseSystem, attackRange } from './enemy.ts';
export { kitFpsEnemy, kitFpsEnemyContent, kitFpsEnemyModule } from './plugin.ts';
