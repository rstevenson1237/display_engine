// display-engine/contracts/fps-enemy/checks: the first-person enemy contract's tests (docs/design/E33-first-person-modules.md). They see a
// module only through the contract, and need no test library: a game's own test file runs them.
//
//   for (const c of fpsEnemyChecks) it(`${c.rule} ${c.name}`, () => c.run(module), 60_000);
//
// Each check names the rule it tests, as numbered in contracts/fps-enemy/SKILL.md.

import { Vector3 } from 'three';
import { Transform, wrapAngle } from '../../../core/index.ts';
import { NavAgent } from '../../../nav/index.ts';
import { makeNoise, Noise } from '../../../ai/index.ts';
import { Armed, damage, fireWeapon, Shot } from '../../../kit-common/sim/index.ts';
import { must, near, RATE, roundMathsDifferently, type ContractCheck } from '../../checking.ts';
import { FPS_ENEMY_FIELDS, type FpsEnemySim } from '../sim/names.ts';
import { play } from './stand-in.ts';
import { stage, type Stage } from './stage.ts';

export { type ContractCheck };

const checks: ContractCheck<FpsEnemySim>[] = [];
const check = (rule: string, name: string, run: (module: FpsEnemySim) => Promise<void>): void => {
  checks.push({ rule, name, run });
};

/** Every check of the contract, in the order of its rules. */
export const fpsEnemyChecks: readonly ContractCheck<FpsEnemySim>[] = checks;

const seconds = (s: number): number => Math.round(s * RATE);

const forward = new Vector3();
/** The heading an entity is drawn at, 0 along +z. */
function heading(s: Stage, name: string): number {
  forward.set(0, 0, 1).applyQuaternion(s.world.get(s.named(name), Transform)!.rotation);
  return Math.atan2(forward.x, forward.z);
}

// ---- Names

check('N1', 'the plugin carries the contract\'s names', async (m) => {
  for (const [half, plugin] of [['content', m.content], ['plugin', m.plugin]] as const) {
    must(plugin.name === 'fps-enemy', `${half} must be named "fps-enemy", not "${plugin.name}"`);
    must(plugin.components?.includes(m.Enemy) === true, `${half} must list the component ${m.Enemy.name}`);
  }
  must((m.content.systems ?? []).length === 0, 'content must have no systems');
  for (const r of ['kit-common', 'nav', 'ai']) must(m.plugin.requires?.includes(r) === true, `plugin must require "${r}"`);
  must(!(m.plugin.requires ?? []).some((r) => r === 'fps-player'), 'plugin must not require the other half of a first-person game');
});

check('N2', 'the component has the contract\'s fields', async (m) => {
  must(m.Enemy.name === 'FpsEnemy', `the component must be named FpsEnemy, not ${m.Enemy.name}`);
  const schema = m.Enemy.schema as Record<string, unknown>;
  for (const [field, type] of Object.entries(FPS_ENEMY_FIELDS)) must(schema[field] === type, `FpsEnemy.${field} must be the contract's own field`);
});

// ---- Enemies

check('E1', 'an enemy stands until it sees a hostile, then hunts it', async (m) => {
  const b = await stage(m, 'backs');
  b.sim.tick(90);
  for (const [n, z] of [['a', -10], ['b', -10], ['c', -10], ['d', -14]] as const) near(b.at(n).z, z, 0.05, `"${n}", which sees nobody, must stay where it is`);
  const s = await stage(m, 'hunt');
  s.harden('hero');
  s.sim.tick(300);
  must(s.apart('a', 'hero') < 2, 'an enemy that sees a hostile 10 m away must have come to it within 5 s');
  must(s.hp('hero') < 1_000_000, 'its blows must land on a player that stands still');
  // New goals come no faster than repath, however the target moves.
  const t = await stage(m, 'hunt');
  const goal = t.world.get(t.named('a'), NavAgent)!.goal;
  const last = goal.clone(), changes: number[] = [];
  for (let i = 0; i < 120; i++) {
    t.put('hero', Math.sin(i / 10) * 2, 0, 0);
    t.sim.tick();
    if (goal.distanceTo(last) > 1e-6) { changes.push(t.world.tick); last.copy(goal); }
  }
  must(changes.length >= 2, 'an enemy must follow a target that moves');
  for (let i = 1; i < changes.length; i++) must(changes[i]! - changes[i - 1]! >= seconds(0.5) - 1, 'an enemy must set a new path every repath seconds at most');
});

check('E2', 'an enemy attacks from its range, and only what it sees', async (m) => {
  const s = await stage(m, 'guns');
  s.harden('hero');
  const far: number[] = [];
  s.sim.on(Shot, () => far.push(s.apart('a', 'hero')));
  s.sim.tick(360);
  must(far.length > 10, `an enemy with a gun must fire at a hostile in sight, got ${far.length} shots in 6 s`);
  must(far[0]! <= 8.1 && far[0]! > 5, `the first shot must come at about the attack-range of 8, not at ${far[0]!.toFixed(1)} m`);
  s.put('hero', 0, 0, s.at('a').z + 9.4);
  far.length = 0;
  s.sim.tick(60);
  must(far.every((d) => d <= 8 * 1.25 + 0.1), 'no shot may come from farther than 1.25 times the attack-range');
  // With attack-range 0: 0.9 of the weapon's range, which is 1.6 for claws.
  const t = await stage(m, 'hunt');
  t.harden('hero');
  const close: number[] = [];
  t.sim.on(Shot, () => close.push(t.apart('a', 'hero')));
  t.sim.tick(360);
  must(close.length > 0 && close[0]! <= 1.6 * 0.9 + 0.1, 'with attack-range 0, the first blow must come within 0.9 of the weapon\'s range');
  // Behind a wall, near its end: it knows where the target is, and still holds its fire until it sees it.
  const w = await stage(m, 'behind');
  w.world.get(w.named('a'), Armed)!.weapon = 'gun';
  w.harden('hero');
  w.put('hero', 4, 0, -2);
  w.put('a', 4, 0, -8);
  w.sim.tick(5);
  let blind = 0, fired = 0;
  w.sim.on(Shot, (e) => { if (e.shooter !== w.named('a')) return; fired++; if (e.target !== w.hero) blind++; });
  damage(w.world, w.named('a'), 5, w.hero);
  w.sim.tick(600);
  must(fired > 0, 'an enemy behind a wall must come round it and fire');
  must(blind <= fired * 0.1, `an enemy must not fire at a target it cannot see; ${blind} of ${fired} shots struck something else`);
});

check('E3', 'an enemy goes after a hostile it hears', async (m) => {
  const s = await stage(m, 'behind');
  s.sim.tick(30);
  makeNoise(s.world, s.at('friend'), 20, s.named('friend'));
  s.sim.tick(60);
  near(s.at('a').distanceTo(new Vector3(0, 0, -10)), 0, 0.05, 'metres walked after a noise from its own team');
  makeNoise(s.world, s.at('hero'), 20, s.hero);
  s.sim.tick(60);
  must(s.at('a').distanceTo(new Vector3(0, 0, -10)) > 1, 'a noise of a hostile, heard through a wall, must bring the enemy');
});

check('E4', 'an enemy that is hurt goes after what hurt it', async (m) => {
  const s = await stage(m, 'backs');
  damage(s.world, s.named('a'), 5, s.hero);
  s.sim.tick(60);
  must(s.at('a').z > -9, 'an enemy hurt from behind must come for the attacker');
});

check('E5', 'the idle of its team nearby join the hunt', async (m) => {
  const s = await stage(m, 'backs');
  damage(s.world, s.named('a'), 5, s.hero);
  s.sim.tick(60);
  must(s.at('b').z > -9, 'a team mate 6 m away must join, with alert 8');
  near(s.at('c').z, -10, 0.05, 'where a team mate 10 m away stands, with alert 8');
  near(s.at('d').z, -14, 0.05, 'where an enemy of another team stands');
});

check('E6', 'an enemy gives up when its target stays out of sight', async (m) => {
  const s = await stage(m, 'hunt');
  s.sim.tick(60);
  // Out of its sight, which reaches 12 m.
  s.put('hero', 0, 0, 38);
  const lost = s.world.tick;
  let stopped = 0;
  const last = s.at('a').clone();
  for (let i = 0; i < 360 && stopped === 0; i++) {
    s.sim.tick(5);
    if (s.at('a').distanceTo(last) < 0.005) stopped = s.world.tick;
    last.copy(s.at('a'));
  }
  must(stopped > 0, 'an enemy must stop some time after it lost its target');
  near((stopped - lost) / RATE, 2, 0.4, 'seconds that the chase goes on out of sight, with give-up 2');
  s.sim.tick(120);
  near(s.at('a').distanceTo(last), 0, 0.05, 'metres walked after giving up');
});

check('E7', 'an enemy aims at its target, off by no more than its aim error', async (m) => {
  const angles = async (level: string): Promise<number[]> => {
    const s = await stage(m, level);
    s.harden('hero');
    const out: number[] = [];
    const from = new Vector3(), to = new Vector3();
    s.sim.on(Shot, (e) => {
      from.copy(s.at('a')).setY(s.at('a').y + 1.3);
      to.copy(s.at('hero')).setY(s.at('hero').y + 1.4);
      out.push(to.sub(from).angleTo((e.point as Vector3).clone().sub(from)));
      const p = s.at('a'), q = s.at('hero');
      must(Math.abs(wrapAngle(heading(s, 'a') - Math.atan2(q.x - p.x, q.z - p.z))) < 0.2, 'an enemy must face its target when it fires');
    });
    s.sim.tick(420);
    must(out.length > 10, `an enemy with a gun must keep firing, got ${out.length} shots in 7 s`);
    // The first may come while it still walks, between two places.
    return out.slice(3);
  };
  const steady = await angles('guns');
  must(steady.every((a) => a < 0.02), 'with aim-error 0, each shot must go from the shooter\'s armed eye to its target\'s noticeable eye');
  const shaky = await angles('shaky');
  const most = Math.max(...shaky) * 180 / Math.PI;
  must(most <= 10.2, `with aim-error 10, no shot may be more than 10 degrees off; one was ${most.toFixed(1)}`);
  must(most > 5 && new Set(shaky.map((a) => a.toFixed(4))).size > shaky.length / 2, 'with aim-error 10, shots must scatter');
});

check('E8', 'enemies stop when their target dies or is gone, and the dead do nothing', async (m) => {
  const s = await stage(m, 'hunt');
  s.harden('hero');
  const shots = s.heard(Shot);
  s.sim.tick(300);
  must(shots.length > 0, 'an enemy must be attacking within 5 s');
  damage(s.world, s.hero, 1_000_000, s.named('a'));
  s.sim.tick(5);
  shots.length = 0;
  const at = s.at('a').clone();
  s.sim.tick(120);
  must(shots.length === 0, 'no enemy may attack a dead player');
  near(s.at('a').distanceTo(at), 0, 0.05, 'metres walked with nobody to hunt');
  const t = await stage(m, 'guns');
  t.harden('hero');
  t.sim.tick(180);
  damage(t.world, t.named('a'), 1000, t.hero);
  t.sim.tick(5);
  const late = t.heard(Shot);
  const lies = t.at('a').clone();
  t.put('hero', 0, 0, lies.z + 4);
  t.sim.tick(120);
  must(late.length === 0, 'a dead enemy must not fire');
  near(t.at('a').distanceTo(lies), 0, 0.05, 'metres that a dead enemy moves');
  // A level rule may take the target out of the world between two ticks.
  for (const [level, ticks] of [['hunt', 60], ['guns', 240]] as const) {
    const g = await stage(m, level);
    g.harden('hero');
    g.sim.tick(ticks);
    g.world.despawn(g.hero);
    let fault = '';
    try { g.sim.tick(30); } catch (e) { fault = String(e); }
    must(fault === '', `an enemy must go on when its target is removed from the world, not fail with: ${fault}`);
    const stood = g.at('a').clone();
    g.sim.tick(60);
    near(g.at('a').distanceTo(stood), 0, 0.05, 'metres walked after its target was removed');
  }
});

check('E9', 'an enemy with no nav-agent attacks from where it stands', async (m) => {
  const s = await stage(m, 'turret');
  s.harden('hero');
  const shots = s.heard(Shot);
  s.sim.tick(120);
  must(shots.length > 5, `an enemy that cannot walk must fire at a hostile in range, got ${shots.length} shots in 2 s`);
  near(s.at('a').z, -10, 0.05, 'where an enemy with no nav-agent stands');
});

check('E10', 'an enemy\'s shot makes its weapon\'s noise, where the enemy stands', async (m) => {
  const s = await stage(m, 'turret');
  s.harden('hero');
  s.world.get(s.named('a'), Armed)!.weapon = 'pistol';
  const noises = s.heard(Noise), shots = s.heard(Shot);
  s.sim.tick(60);
  must(shots.length > 0 && noises.length === shots.length, `each shot with loudness 20 must make one noise, got ${noises.length} for ${shots.length} shots`);
  must(noises.every((n) => n.data.source === s.named('a') && n.data.loudness === 20 && (n.data.at as Vector3).distanceTo(s.at('a')) < 2),
    'the noise must be as loud as the weapon, from the enemy, and where it stands');
  const q = await stage(m, 'turret');
  q.harden('hero');
  const quiet = q.heard(Noise), fired = q.heard(Shot);
  q.sim.tick(60);
  must(fired.length > 0 && quiet.length === 0, 'a shot with loudness 0 must make no noise');
  const t = await stage(m, 'backs');
  const other = t.heard(Noise);
  t.world.get(t.hero, Armed)!.weapon = 'pistol';
  fireWeapon(t.world, t.hero, new Vector3(0, 1.4, 0), new Vector3(0, 0, 1));
  t.sim.tick(3);
  must(other.length === 0, 'the shot of an entity that is no enemy must make no noise here, or it would be heard twice');
});

// ---- The same game every time

check('R1', 'the same seed and commands give the same state', async (m) => {
  const a = await stage(m, 'rooms'), b = await stage(m, 'rooms');
  const shots = a.heard(Shot);
  for (const s of [a, b]) s.harden('hero');
  // Side by side, so that state kept outside the world shows.
  for (let t = 100; t <= 900; t += 100) must(play(a, t) === play(b, t), `two runs of the same game differ by tick ${t}`);
  must(shots.some((s) => s.data.shooter !== a.hero), 'the keepers must have fired at the stand-in on its way');
});

check('R2', 'a game saved in the middle goes on the same', async (m) => {
  const start = async (): Promise<Stage> => { const s = await stage(m, 'rooms'); s.harden('hero'); return s; };
  const wanted = play(await start(), 900);
  // Moments when enemies stand, hunt, fire and search.
  for (const half of [20, 90, 200, 400, 560]) {
    const s = await start();
    play(s, half);
    const r = await start();
    r.sim.restore(s.sim.snapshot());
    must(r.sim.hash() === s.sim.hash(), `a save from tick ${half} must restore to the same state`);
    must(play(r, 900) === wanted, `a game restored at tick ${half} must go on as if it had not been saved: some state is not in the save`);
  }
  // And while it searches for a target that it lost, which it gives up 2 seconds later.
  const lost = async (): Promise<Stage> => {
    const s = await stage(m, 'hunt');
    s.sim.tick(60);
    s.put('hero', 0, 0, 38);
    s.sim.tick(60);
    return s;
  };
  const whole = await lost(), saved = await lost(), again = await stage(m, 'hunt');
  again.sim.restore(saved.sim.snapshot());
  for (const s of [whole, again]) s.sim.tick(120);
  must(again.sim.hash() === whole.sim.hash(), 'a game restored while an enemy has lost its target must go on as if it had not been saved: some state is not in the save');
});

check('R3', 'nothing depends on the browser\'s own maths, clock or random numbers', async (m) => {
  const plain = play(await stage(m, 'rooms'), 700);
  const s = await stage(m, 'rooms');
  const other = roundMathsDifferently(() => play(s, 700));
  must(other === plain, 'the game changed when Math.sin and its like rounded differently: use sameSin and the others in display-engine/core');
});
