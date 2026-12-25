// display-engine/contracts/third-person/checks: the third-person contract's tests (docs/design/E23-contract-trial.md). They
// see a module only through the contract, and need no test library: a game's own test file runs them.
//
//   for (const c of thirdPersonChecks) it(`${c.rule} ${c.name}`, () => c.run(module), 60_000);
//
// Each check names the rule it tests, as numbered in contracts/third-person/SKILL.md.

import { Vector3 } from 'three';
import { Transform } from '../../../core/index.ts';
import { Animator } from '../../../scene/index.ts';
import { CharacterBody } from '../../../physics/index.ts';
import { alive, damage, Damaged, Health, PlayerDied } from '../../../kit-common/sim/index.ts';
import { ThirdPersonBot } from '../sim/bot.ts';
import {
  Dodged, MELEE_FIELDS, MeleeAttackKind, Staggered, Struck, Swing, TPS_ENEMY_FIELDS, TPS_PLAYER_FIELDS, TpsAttack, TpsDodge, TpsJump,
  TpsLock, TpsMove, type ThirdPersonSim,
} from '../sim/names.ts';
import { must, near, nearAngle, RATE, stage, type Stage } from './stage.ts';

export interface ContractCheck {
  /** The rule in SKILL.md it tests, such as `S2`. */
  rule: string;
  name: string;
  /** Throws, or rejects, with what the module got wrong. */
  run(module: ThirdPersonSim): Promise<void>;
}

const checks: ContractCheck[] = [];
const check = (rule: string, name: string, run: (module: ThirdPersonSim) => Promise<void>): void => {
  checks.push({ rule, name, run });
};

/** Every check of the contract, in the order of its rules. */
export const thirdPersonChecks: readonly ContractCheck[] = checks;

const seconds = (s: number): number => Math.round(s * RATE);
const forward = new Vector3();
/** The heading an entity is drawn at. */
function drawnHeading(s: Stage, name: string): number {
  forward.set(0, 0, 1).applyQuaternion(s.world.get(s.named(name), Transform)!.rotation);
  return Math.atan2(forward.x, forward.z);
}

// ---- Names

check('N1', 'the plugin carries the contract\'s names', async (m) => {
  for (const [half, plugin] of [['content', m.content], ['plugin', m.plugin]] as const) {
    must(plugin.name === 'kit-tps', `${half} must be named "kit-tps", not "${plugin.name}"`);
    for (const c of [m.Player, m.Melee, m.Enemy]) must(plugin.components?.includes(c) === true, `${half} must list the component ${c.name}`);
    for (const c of [TpsMove, TpsJump, TpsAttack, TpsLock, TpsDodge]) must(plugin.commands?.includes(c) === true, `${half} must list the contract's own ${c.name} command`);
    for (const e of [Swing, Struck, Staggered, Dodged]) must(plugin.events?.includes(e) === true, `${half} must list the contract's own ${e.name} event`);
    must(plugin.kinds?.includes(MeleeAttackKind) === true, `${half} must list the contract's own melee-attack record`);
  }
  must((m.content.systems ?? []).length === 0, 'content must have no systems');
  for (const r of ['kit-common', 'physics', 'nav', 'ai']) must(m.plugin.requires?.includes(r) === true, `plugin must require "${r}"`);
});

check('N2', 'the components have the contract\'s fields', async (m) => {
  for (const [component, name, fields] of [
    [m.Player, 'TpsPlayer', TPS_PLAYER_FIELDS], [m.Melee, 'Melee', MELEE_FIELDS], [m.Enemy, 'TpsEnemy', TPS_ENEMY_FIELDS],
  ] as const) {
    must(component.name === name, `the component must be named ${name}, not ${component.name}`);
    const schema = component.schema as Record<string, unknown>;
    for (const [field, type] of Object.entries(fields)) must(schema[field] === type, `${name}.${field} must be the contract's own field`);
  }
});

// ---- The player

check('P1', 'walks at its speed, in the direction last sent', async (m) => {
  const s = await stage(m, 'alone');
  s.sim.send(TpsMove, { x: -1, z: 0 });
  s.sim.tick(10);
  const from = s.at('hero').x;
  s.sim.tick(60);
  near(from - s.at('hero').x, 5, 0.1, 'metres walked in a second at speed 5 after one tps-move');
  s.sim.send(TpsMove, { x: 0, z: 3 });
  s.sim.tick(10);
  const z = s.at('hero').z;
  s.sim.tick(60);
  near(s.at('hero').z - z, 5, 0.1, 'metres walked in a second when the direction sent is longer than 1');
  s.sim.send(TpsMove, { x: 0, z: 0 });
  s.sim.tick(5);
  const still = s.at('hero').z;
  s.sim.tick(30);
  near(s.at('hero').z, still, 0.01, 'where it stands after a tps-move of 0 0');
});

check('P2', 'hears only its own player number', async (m) => {
  const s = await stage(m, 'duel');
  const swings = s.heard(Swing), dodges = s.heard(Dodged);
  s.sim.send(TpsMove, { x: 1, z: 0 }, { player: 1 });
  s.sim.send(TpsJump, {}, { player: 1 });
  s.sim.send(TpsAttack, {}, { player: 1 });
  s.sim.send(TpsLock, { yaw: Math.PI }, { player: 1 });
  s.sim.send(TpsDodge, { x: 1, z: 0 }, { player: 1 });
  s.sim.tick(20);
  near(s.at('hero').x, 0, 0.02, 'player 0 after player 1 sent a move and a dodge');
  must(swings.length === 0 && dodges.length === 0 && s.target() === 0, 'player 0 must ignore player 1\'s commands');
});

check('P3', 'turns to face its way, no faster than its turn rate', async (m) => {
  const s = await stage(m, 'alone');
  nearAngle(s.facing(), 0, 0.01, 'the heading it was spawned with');
  s.sim.send(TpsMove, { x: -1, z: 0 });
  s.sim.tick(4);
  // 720 degrees a second is 12 a tick.
  near(Math.abs(s.facing()), (4 * 12 * Math.PI) / 180, 0.22, 'radians turned in 4 ticks');
  s.sim.tick(30);
  nearAngle(s.facing(), -Math.PI / 2, 0.01, 'walking along -x');
  nearAngle(drawnHeading(s, 'hero'), -Math.PI / 2, 0.01, 'the Transform while walking along -x');
  s.sim.send(TpsMove, { x: 0, z: 0 });
  s.sim.tick(30);
  nearAngle(s.facing(), -Math.PI / 2, 0.01, 'standing still keeps the last heading');
});

check('P4', 'jumps from the ground only', async (m) => {
  const s = await stage(m, 'alone', 10);
  s.sim.send(TpsJump, {});
  s.sim.tick(10);
  const up = s.at('hero').y;
  must(up > 0.3, `a jump must leave the ground; it stands at ${up} after 10 ticks`);
  const speed = s.world.get(s.hero, CharacterBody)!.velocity.y;
  s.sim.send(TpsJump, {});
  s.sim.tick(2);
  must(s.world.get(s.hero, CharacterBody)!.velocity.y < speed, 'a jump in the air must do nothing');
});

check('P5', 'a dead player does nothing, and its death is told once', async (m) => {
  const s = await stage(m, 'duel');
  const deaths = s.heard(PlayerDied), swings = s.heard(Swing), dodges = s.heard(Dodged);
  s.sim.send(TpsMove, { x: 1, z: 0 });
  s.sim.send(TpsLock, { yaw: Math.PI });
  s.sim.tick(2);
  damage(s.world, s.hero, 1000, s.named('front'));
  s.sim.tick(2);
  const x = s.at('hero').x;
  s.sim.send(TpsAttack, {});
  s.sim.send(TpsDodge, { x: 1, z: 0 });
  s.sim.send(TpsLock, { yaw: 0 });
  s.sim.tick(30);
  must(deaths.length === 1 && deaths[0]!.data.entity === s.hero, `player-died must be raised once with the player; raised ${deaths.length} times`);
  near(s.at('hero').x, x, 0.02, 'where a dead player lies');
  must(swings.length === 0 && dodges.length === 0, 'a dead player must not swing or dodge');
  must(s.target() === 0, 'a dead player must hold no target');
});

// ---- Dodging

check('D1', 'dodges along the direction sent, for its time at its speed', async (m) => {
  const s = await stage(m, 'alone', 10);
  const dodges = s.heard(Dodged);
  s.sim.send(TpsDodge, { x: 1, z: 0 });
  s.sim.tick(40);
  near(s.at('hero').x, 9 * 0.35, 0.3, 'metres dodged at 9 m/s for 0.35 s');
  must(dodges.length === 1 && dodges[0]!.data.entity === s.hero, 'one dodged event with the player');
  nearAngle(s.facing(), 0, 0.02, 'a dodge must not turn the body');
});

check('D2', 'takes no damage at the start of a dodge', async (m) => {
  const s = await stage(m, 'alone', 10);
  s.sim.send(TpsDodge, { x: 1, z: 0 });
  s.sim.tick();
  must(damage(s.world, s.hero, 30) === 0, 'no damage in the first tick of a dodge');
  s.sim.tick(seconds(0.3) - 4);
  must(damage(s.world, s.hero, 30) === 0, 'no damage until dodge-guard has passed');
  s.sim.tick(8);
  must(damage(s.world, s.hero, 30) === 30, 'full damage once dodge-guard has passed');
});

check('D3', 'rests after a dodge before the next', async (m) => {
  const s = await stage(m, 'alone', 10);
  const dodges = s.heard(Dodged);
  // A dodge asked for on every tick: one each dodge-time plus dodge-rest.
  for (let i = 0; i < 60; i++) { s.sim.send(TpsDodge, { x: 1, z: 0 }); s.sim.tick(); }
  must(dodges.length === 2, `2 dodges in a second when asked every tick, got ${dodges.length}`);
  near(dodges[1]!.tick - dodges[0]!.tick, seconds(0.85), 2, 'ticks from one dodge to the next');
});

check('D4', 'steps straight back when no direction is sent', async (m) => {
  const s = await stage(m, 'alone', 10);
  s.sim.send(TpsMove, { x: 1, z: 0 });
  s.sim.tick(30);
  s.sim.send(TpsMove, { x: 0, z: 0 });
  s.sim.tick(5);
  const x = s.at('hero').x;
  s.sim.send(TpsDodge, {});
  s.sim.tick(40);
  near(s.at('hero').x - x, -9 * 0.35, 0.3, 'metres along x when facing +x');
});

check('D5', 'cannot dodge while swinging, staggered or in the air', async (m) => {
  const s = await stage(m, 'duel', 10);
  const dodges = s.heard(Dodged);
  s.sim.send(TpsAttack, {});
  s.sim.tick(5);
  s.sim.send(TpsDodge, { x: 1, z: 0 });
  s.sim.tick(5);
  must(dodges.length === 0, 'no dodge during a swing');
  const t = await stage(m, 'duel', 10);
  const air = t.heard(Dodged), hurt = t.heard(Staggered);
  t.module.attack(t.world, t.named('front'), Math.PI);
  for (let i = 0; i < 40 && hurt.length === 0; i++) t.sim.tick();
  must(hurt.length === 1, 'a blow must stagger the player');
  t.sim.send(TpsDodge, { x: 1, z: 0 });
  t.sim.tick(5);
  must(air.length === 0, 'no dodge while staggered');
  const j = await stage(m, 'alone', 10);
  const up = j.heard(Dodged);
  j.sim.send(TpsJump, {});
  j.sim.tick(8);
  j.sim.send(TpsDodge, { x: 1, z: 0 });
  j.sim.tick(5);
  must(up.length === 0, 'no dodge in the air');
});

// ---- Swings

/** Ticks a fighter's swing lasts from now. */
function swingTicks(s: Stage, name: string): number {
  must(s.module.attack(s.world, s.named(name)), `attack() must start a swing for a free fighter ("${name}")`);
  let n = 0;
  while (s.fighter(name).doing === 'swinging' && n < 600) { s.sim.tick(); n++; }
  return n;
}

check('S1', 'a swing lasts as long as the model\'s clip, or the record\'s duration', async (m) => {
  const s = await stage(m, 'duel');
  near(swingTicks(s, 'hero'), seconds(0.8), 1, 'ticks of a swing whose model has a 0.8 s attack clip');
  near(swingTicks(s, 'rock'), seconds(0.6), 1, 'ticks of a swing with no model and duration 0.6');
  s.sim.tick(60);
  s.world.get(s.hero, Animator)!.rate = 2;
  near(swingTicks(s, 'hero'), seconds(0.4), 1, 'ticks of a swing at animator rate 2');
});

check('S2', 'a swing hits once, inside its window', async (m) => {
  const s = await stage(m, 'duel');
  const hits = s.heard(Struck), swings = s.heard(Swing), hurt = s.heard(Damaged);
  const start = s.world.tick;
  s.sim.send(TpsAttack, {});
  s.sim.tick(47);
  must(swings.length === 1 && swings[0]!.data.entity === s.hero && swings[0]!.data.attack === 'blade', 'one swing event with the fighter and its attack');
  must(hits.length === 1, `one struck event for one target in reach, got ${hits.length}`);
  near(hits[0]!.tick - start, seconds(0.4), 1, 'ticks from the swing to its hit, with hit-from 0.5 of 0.8 s');
  const h = hits[0]!.data;
  must(h.attacker === s.hero && h.target === s.named('front') && h.amount === 20, 'struck must name the attacker, the target and the damage done');
  must(hurt.length === 1 && s.hp('front') === 80, 'the blow must take the record\'s damage once, through kit-common\'s damage()');
});

check('S3', 'a swing hits what is in its arc, reach and height, and hostile', async (m) => {
  const s = await stage(m, 'duel');
  s.sim.send(TpsAttack, {});
  s.sim.tick(80);
  must(s.hp('behind') === 100, 'a target behind must not be hit');
  must(s.hp('friend') === 100, 'a team mate in the arc must not be hit');
  const swing = async (name: string, x: number, y: number, z: number): Promise<number> => {
    const t = await stage(m, 'duel');
    t.put('front', 20, 0, 20);
    t.put(name, x, y, z);
    t.sim.tick();
    const before = t.hp(name);
    must(t.module.attack(t.world, t.hero, 0), 'attack() must start a swing for a free fighter');
    t.sim.tick(50);
    return before - t.hp(name);
  };
  // Reach 1.8 is measured to the body's edge: radius 0.35 for the dummy, 0.9 for the wide one.
  must(await swing('front', 0, 0, 2.05) === 20, 'a body whose edge is inside the reach must be hit');
  must(await swing('front', 0, 0, 2.4) === 0, 'a body whose edge is past the reach must not be hit');
  must(await swing('wide', 0, 0, 2.6) === 20, 'reach goes to the edge of a wide body, not its centre');
  // The arc is 120 degrees: 60 to each side.
  must(await swing('front', -Math.sin(0.9) * 1.6, 0, Math.cos(0.9) * 1.6) === 20, 'a target 52 degrees off must be hit');
  must(await swing('front', -Math.sin(1.25) * 1.6, 0, Math.cos(1.25) * 1.6) === 0, 'a target 72 degrees off must not be hit');
  const high = await stage(m, 'duel');
  high.module.attack(high.world, high.hero, 0);
  for (let i = 0; i < 47; i++) { high.put('front', 0, 3, 1.5); high.sim.tick(); }
  must(high.hp('front') === 100, 'a target 3 m up must not be hit when height is 1.5');
});

check('S4', 'no new swing while swinging or cooling down', async (m) => {
  const s = await stage(m, 'alone');
  const swings = s.heard(Swing);
  for (let i = 0; i < 100; i++) { s.sim.send(TpsAttack, {}); s.sim.tick(); }
  must(swings.length === 2, `2 swings in 100 ticks when asked every tick, got ${swings.length}`);
  near(swings[1]!.tick - swings[0]!.tick, seconds(0.8 + 0.5), 2, 'ticks from one swing to the next: the clip and the cooldown');
  must(!s.module.attack(s.world, s.hero), 'attack() must return false during a swing');
});

check('S5', 'a swinging player is slowed and holds its facing', async (m) => {
  const s = await stage(m, 'alone');
  s.sim.send(TpsAttack, {});
  s.sim.tick(2);
  s.sim.send(TpsMove, { x: 1, z: 0 });
  s.sim.tick(5);
  const x = s.at('hero').x;
  s.sim.tick(30);
  near(s.at('hero').x - x, 5 * 0.3 * 0.5, 0.1, 'metres walked in half a second of a swing, at swing-speed 0.3');
  nearAngle(drawnHeading(s, 'hero'), 0, 0.01, 'the heading held through a swing');
  nearAngle(s.fighter('hero').aim, 0, 0.01, 'fighter().aim during a swing');
});

check('S6', 'a target that steps away before the window is not hit', async (m) => {
  const s = await stage(m, 'duel');
  s.sim.send(TpsAttack, {});
  s.sim.tick(5);
  const early = s.fighter('hero');
  must(early.doing === 'swinging' && early.threatens, 'fighter().threatens must be true from the start of a swing');
  near(early.seconds, 5 / RATE, 2 / RATE, 'fighter().seconds, 5 ticks into a swing');
  s.put('front', 0, 0, 6);
  s.sim.tick(33);
  must(!s.fighter('hero').threatens, 'fighter().threatens must be false once the window has closed');
  s.put('front', 0, 0, 1.5);
  s.sim.tick(20);
  must(s.hp('front') === 100, 'a target out of reach for the whole window must not be hit');
});

check('S7', 'the animator shows idle, walk, attack and hurt', async (m) => {
  const s = await stage(m, 'duel');
  const a = s.world.get(s.hero, Animator)!;
  const shows = (state: string, when: string): void => must(a.state === state, `the animator must show ${state} ${when}, not ${a.state}`);
  s.sim.send(TpsMove, { x: 1, z: 0 });
  s.sim.tick(5);
  shows('walk', 'while it walks');
  s.sim.send(TpsMove, { x: 0, z: 0 });
  s.sim.tick(5);
  shows('idle', 'while it stands');
  s.put('hero', 0, 0, 0);
  const at = s.world.tick;
  s.sim.send(TpsAttack, {});
  s.sim.tick(3);
  shows('attack', 'while it swings');
  must(a.since >= at, 'the attack clip must start from its beginning');
  s.sim.tick(60);
  shows('idle', 'once the swing is over');
  s.module.attack(s.world, s.named('front'), Math.PI);
  s.sim.tick(25);
  shows('hurt', 'while it is staggered');
  s.sim.tick(40);
  shows('idle', 'once the stagger is over');
});

// ---- Staggers

check('G1', 'a hit cancels the target\'s swing and it stands for its hurt time', async (m) => {
  const s = await stage(m, 'duel');
  const staggers = s.heard(Staggered);
  s.sim.send(TpsAttack, {});
  s.sim.tick(10);
  must(s.module.attack(s.world, s.named('front'), Math.PI), 'attack() must start a swing for a free fighter');
  s.sim.tick(16);
  must(staggers.length === 1 && staggers[0]!.data.entity === s.named('front'), 'one staggered event with the fighter that was hit');
  must(s.fighter('front').doing === 'staggered', `the fighter that was hit must be staggered, not ${s.fighter('front').doing}`);
  must(!s.module.attack(s.world, s.named('front')), 'attack() must return false while staggered');
  while (s.fighter('front').doing === 'staggered' && s.world.tick < 200) s.sim.tick();
  near(s.world.tick - staggers[0]!.tick, seconds(0.3), 2, 'ticks staggered with no hurt clip and hurt 0.3');
  s.sim.tick(60);
  must(s.hp('hero') === 100, 'a cancelled swing must not land');
  // The hero has a 0.5 s hurt clip.
  s.module.attack(s.world, s.named('front'), Math.PI);
  while (s.fighter('hero').doing !== 'staggered' && s.world.tick < 400) s.sim.tick();
  const from = s.world.tick;
  s.sim.send(TpsMove, { x: 1, z: 0 });
  s.sim.tick(20);
  near(s.at('hero').x, 0, 0.1, 'a staggered player must stand still');
  while (s.fighter('hero').doing === 'staggered' && s.world.tick < 400) s.sim.tick();
  near(s.world.tick - from, seconds(0.5), 2, 'ticks staggered with a 0.5 s hurt clip');
});

check('G2', 'a fighter with stagger off swings through a hit', async (m) => {
  const s = await stage(m, 'duel');
  s.put('front', 20, 0, 20);
  s.put('rock', 0, 0, 1.5);
  s.sim.tick();
  const staggers = s.heard(Staggered);
  s.sim.send(TpsAttack, {});
  s.sim.tick(15);
  s.module.attack(s.world, s.named('rock'), Math.PI);
  s.sim.tick(30);
  must(s.hp('rock') === 80 && s.hp('hero') === 90, 'both blows must land when the first cannot stagger');
  must(staggers.length === 1 && staggers[0]!.data.entity === s.hero, 'only the hero must be staggered');
});

check('G3', 'a blow that does no damage neither strikes nor staggers', async (m) => {
  const s = await stage(m, 'duel');
  const hits = s.heard(Struck), staggers = s.heard(Staggered);
  s.world.get(s.named('front'), Health)!.guard = 5;
  s.sim.send(TpsAttack, {});
  s.sim.tick(47);
  must(hits.length === 0 && staggers.length === 0, 'no struck or staggered event against a guarded target');
});

// ---- Target lock

check('L1', 'locks the hostile nearest the camera\'s aim', async (m) => {
  const s = await stage(m, 'lock');
  s.sim.send(TpsLock, { yaw: 0 });
  s.sim.tick();
  must(s.target() === s.named('north'), 'a camera at yaw 0 looks along -z, so it must lock the target there, not a nearer one to the side');
  s.sim.send(TpsLock, { yaw: 0 });
  s.sim.tick();
  must(s.target() === 0, 'a second tps-lock must let go');
  s.sim.send(TpsLock, { yaw: -Math.PI / 2 });
  s.sim.tick();
  must(s.target() === s.named('east'), 'a camera at yaw -90 degrees looks along +x');
});

check('L2', 'moves a held lock right and left, wrapping round', async (m) => {
  const s = await stage(m, 'lock');
  // From left to right as a camera at yaw 0 sees them: "far" (moved to the west), "north", "east".
  s.put('far', -5, 0, 0);
  s.sim.tick();
  const step = (n: number, to: string, rule: string): void => {
    s.sim.send(TpsLock, { yaw: 0, step: n });
    s.sim.tick();
    must(s.target() === s.named(to), rule);
  };
  step(1, 'north', 'a step with nothing held must lock as usual');
  step(1, 'east', 'step +1 must take the next target to the camera\'s right');
  step(1, 'far', 'step +1 past the last must wrap round to the leftmost');
  step(1, 'north', 'step +1 must take the nearest to the right, not the farthest');
  step(-1, 'far', 'step -1 must take the next target to the left');
  step(-1, 'east', 'step -1 past the last must wrap round to the rightmost');
  s.kill('north');
  s.kill('far');
  step(1, 'east', 'a step with one target must keep it');
});

check('L3', 'passes a dead target\'s lock to the nearest, unless relock is off', async (m) => {
  const s = await stage(m, 'lock');
  s.sim.send(TpsLock, { yaw: 0 });
  s.sim.tick();
  s.kill('north');
  s.sim.tick(2);
  must(s.target() === s.named('east'), 'the next nearest must be locked when the target dies');
  s.kill('east');
  s.sim.tick(2);
  must(s.target() === 0, 'nothing must be locked when no hostile is left in range');
  const l = await stage(m, 'loyal');
  l.sim.send(TpsLock, { yaw: 0 }, { player: 1 });
  l.sim.tick();
  must(l.target() === l.named('north'), 'player 1 must lock from its own commands');
  l.kill('north');
  l.sim.tick(2);
  must(l.target() === 0, 'with relock off, a dead target\'s lock must end');
});

check('L4', 'locks within its range and lets go past 1.5 times it', async (m) => {
  const s = await stage(m, 'lock');
  s.kill('north');
  s.kill('east');
  s.sim.send(TpsLock, { yaw: Math.PI });
  s.sim.tick();
  must(s.target() === 0, 'a target 30 m away must not be locked with lock-range 12');
  s.put('far', 0, 0, 11);
  s.sim.tick();
  s.sim.send(TpsLock, { yaw: Math.PI });
  s.sim.tick();
  must(s.target() === s.named('far'), 'a target 11 m away must be locked with lock-range 12');
  s.put('far', 0, 0, 16);
  s.sim.tick(3);
  must(s.target() === s.named('far'), 'a held target 16 m away must be kept (1.5 times 12 is 18)');
  s.put('far', 0, 0, 20);
  s.sim.tick(3);
  must(s.target() === 0, 'a held target 20 m away must be let go');
});

check('L5', 'faces its target while it walks, and swings straight at it', async (m) => {
  const s = await stage(m, 'lock');
  s.sim.send(TpsLock, { yaw: 0 });
  s.sim.send(TpsMove, { x: 1, z: 0 });
  s.sim.tick(30);
  const p = s.at('hero'), q = s.at('north');
  nearAngle(s.facing(), Math.atan2(q.x - p.x, q.z - p.z), 0.1, 'facing while circling a locked target');
  const t = await stage(m, 'lock');
  t.put('east', 1.5, 0, 0);
  t.sim.send(TpsLock, { yaw: -Math.PI / 2 });
  t.sim.tick();
  // It has had no time to turn: the swing goes at the target all the same.
  t.sim.send(TpsAttack, {});
  t.sim.tick(45);
  must(t.hp('east') === 80, 'a swing must go straight at the locked target');
});

// ---- Enemies

check('E1', 'an enemy notices a player in range and comes to fight', async (m) => {
  const s = await stage(m, 'one');
  s.sim.tick(60);
  near(s.at('a').z, -16, 0.1, 'an enemy 16 m away with notice 10 must stay where it is');
  s.put('hero', 0, 0, -8);
  const swings = s.heard(Swing);
  s.sim.tick(300);
  must(swings.some((e) => e.data.entity === s.named('a')), 'an enemy 8 m away must close in and swing within 5 s');
  must(s.hp('hero') < 100, 'its blows must land on a player that stands still');
});

check('E2', 'an enemy that is hurt goes after what hurt it', async (m) => {
  const s = await stage(m, 'one');
  damage(s.world, s.named('a'), 5, s.hero);
  s.sim.tick(120);
  must(s.at('a').z > -13, 'an enemy hurt from beyond its notice must come for the attacker');
});

check('E3', 'no more than the crowd swing at once, and the rest wait at their space', async (m) => {
  const s = await stage(m, 'pack');
  s.world.get(s.hero, Health)!.max = s.world.get(s.hero, Health)!.hp = 100_000;
  const names = ['a', 'b', 'c'];
  const swung = new Set<number>();
  let waiting = 0, samples = 0;
  s.sim.on(Swing, (e) => swung.add(e.entity));
  for (let i = 0; i < 1500; i++) {
    s.sim.tick();
    const busy = names.filter((n) => s.fighter(n).doing === 'swinging').length;
    must(busy <= 1, `at most 1 may swing at once with crowd 1; ${busy} did at tick ${s.world.tick}`);
    if (i < 400) continue;
    for (const n of names) {
      if (s.fighter(n).doing !== 'free') continue;
      samples++;
      const p = s.at(n), q = s.at('hero');
      const d = Math.hypot(p.x - q.x, p.z - q.z);
      if (d < 6) waiting++;
    }
  }
  must(swung.size === 3, `each of the three must get its turn within 25 s; ${swung.size} did`);
  must(waiting / samples > 0.9, 'enemies that wait must stay near the fight');
});

check('E4', 'an enemy rests after a swing, and only briefly after one cut short', async (m) => {
  const s = await stage(m, 'one');
  s.put('hero', 0, 0, -14);
  s.world.get(s.hero, Health)!.max = s.world.get(s.hero, Health)!.hp = 100_000;
  const swings = s.heard(Swing);
  s.sim.tick(600);
  must(swings.length >= 3, `at least 3 swings in 10 s with rest 2, got ${swings.length}`);
  for (let i = 1; i < swings.length; i++) {
    must(swings[i]!.tick - swings[i - 1]!.tick >= seconds(0.6 + 2) - 2, 'an enemy must rest for its rest between swings');
  }
  // Now cut one short: the player's blow lands first.
  const e = s.named('a');
  s.world.get(e, Health)!.hp = s.world.get(e, Health)!.max = 1000;
  const cut = async (): Promise<number> => {
    const n = swings.length;
    while (swings.length === n && s.world.tick < 3000) s.sim.tick();
    const p = s.at('a'), q = s.at('hero');
    s.world.get(s.hero, Animator)!.rate = 4;
    s.module.attack(s.world, s.hero, Math.atan2(p.x - q.x, p.z - q.z));
    s.sim.tick(14);
    must(s.fighter('a').doing === 'staggered', 'a quick blow must stagger the enemy in its swing');
    const at = s.world.tick, k = swings.filter((w) => w.data.entity === e).length;
    while (swings.filter((w) => w.data.entity === e).length === k && s.world.tick < at + 600) s.sim.tick();
    return s.world.tick - at;
  };
  // The player's own stagger from earlier blows may refuse the swing, so wait until it is free.
  while (s.fighter('hero').doing !== 'free' && s.world.tick < 3000) s.sim.tick();
  must(await cut() < seconds(1.7), 'after a swing cut short, the rest must be about a quarter of the full one');
});

check('E5', 'enemies stop when their target dies', async (m) => {
  const s = await stage(m, 'pack');
  s.sim.tick(120);
  damage(s.world, s.hero, 1000, s.named('a'));
  s.sim.tick(60);
  const swings = s.heard(Swing);
  const before = ['a', 'b', 'c'].map((n) => s.at(n).clone());
  s.sim.tick(120);
  must(swings.length === 0, 'no enemy may swing at a dead player');
  ['a', 'b', 'c'].forEach((n, i) => must(s.at(n).distanceTo(before[i]!) < 0.2, 'enemies with nobody to fight must stand still'));
  const t = await stage(m, 'one');
  t.put('hero', 0, 0, -10);
  t.sim.tick(20);
  damage(t.world, t.named('a'), 1000, t.hero);
  t.sim.tick(5);
  const at = t.at('a').clone();
  t.sim.tick(60);
  must(t.at('a').distanceTo(at) < 0.05, 'a dead enemy must not move');
});

// ---- The same game every time

/** Plays the fight with the scripted player from now until `tick`, and says how it stands. */
function fight(s: Stage, bot: ThirdPersonBot, tick: number): string {
  while (s.world.tick < tick) {
    bot.step(s.world, (type, data) => s.sim.send(type, data as never));
    s.sim.tick();
  }
  return s.sim.hash();
}
const bot = (m: ThirdPersonSim): ThirdPersonBot => new ThirdPersonBot(m, { player: 'hero' });

check('R1', 'the same seed and commands give the same state', async (m) => {
  const a = await stage(m, 'fight'), b = await stage(m, 'fight');
  const botA = bot(m), botB = bot(m);
  // Side by side, so that state kept outside the world shows.
  for (let t = 100; t <= 900; t += 100) must(fight(a, botA, t) === fight(b, botB, t), `two runs of the same fight differ by tick ${t}`);
  const c = await stage(m, 'fight', 0);
  c.sim.replay(a.sim.recording());
  c.sim.tick(900);
  must(c.sim.hash() === a.sim.hash(), 'replaying the recording must end in the same state');
});

check('R2', 'a game saved in the middle of a fight goes on the same', async (m) => {
  const whole = await stage(m, 'fight');
  const wholeBot = bot(m);
  // Save at a moment when a swing, a stagger and a lock may be under way.
  for (const half of [150, 233, 310]) {
    const s = await stage(m, 'fight');
    const b = bot(m);
    fight(s, b, half);
    const r = await stage(m, 'fight');
    r.sim.restore(s.sim.snapshot());
    must(r.sim.hash() === s.sim.hash(), `a save from tick ${half} must restore to the same state`);
    must(fight(r, b, 700) === fight(whole, half === 150 ? wholeBot : b, 700), `a game restored at tick ${half} must go on as if it had not been saved: some state is not in the save`);
  }
});

check('R3', 'nothing depends on the browser\'s own maths, clock or random numbers', async (m) => {
  const plain = fight(await stage(m, 'fight'), bot(m), 700);
  const s = await stage(m, 'fight');
  // Browsers and Node round these differently in the last digit. Do the same here, and the fight must not notice.
  const names = ['sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'atan2', 'exp', 'log', 'pow', 'hypot', 'cbrt'] as const;
  const maths = Math as unknown as Record<string, (...a: number[]) => number>;
  const kept = new Map<string, (...a: number[]) => number>(names.map((n) => [n, maths[n]!]));
  const random = Math.random, now = Date.now;
  let other: string;
  try {
    for (const n of names) maths[n] = (...a) => kept.get(n)!(...a) * (1 + 1e-12);
    Math.random = () => 0.5;
    Date.now = () => 0;
    other = fight(s, bot(m), 700);
  } finally {
    for (const n of names) maths[n] = kept.get(n)!;
    Math.random = random;
    Date.now = now;
  }
  must(other === plain, 'the fight changed when Math.sin and its like rounded differently: use sameSin and the others in display-engine/core');
});

// ---- The whole

check('W1', 'the scripted player wins a fight with walking, swings, locks and steps away', async (m) => {
  const s = await stage(m, 'fight');
  const b = bot(m);
  const names = ['a', 'b', 'c'];
  const down = (): boolean => names.every((n) => !alive(s.world, s.named(n)));
  while (!down() && alive(s.world, s.hero) && s.world.tick < 60 * RATE) fight(s, b, s.world.tick + 1);
  must(alive(s.world, s.hero), 'the scripted player died');
  must(down(), 'three enemies must fall within a minute');
  must(b.counts.locks >= 1 && b.counts.attacks >= 4 && b.counts.dodges >= 1, `it must lock, swing and step away: ${JSON.stringify(b.counts)}`);
});
