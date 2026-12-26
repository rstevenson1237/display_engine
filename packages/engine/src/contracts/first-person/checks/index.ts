// display-engine/contracts/first-person/checks: the first-person contract's tests
// (docs/design/E28-first-person-contract.md). They see a module only through the contract, and need no test library: a
// game's own test file runs them.
//
//   for (const c of firstPersonChecks) it(`${c.rule} ${c.name}`, () => c.run(module), 60_000);
//
// Each check names the rule it tests, as numbered in contracts/first-person/SKILL.md.

import { Vector3 } from 'three';
import { Transform, wrapAngle } from '../../../core/index.ts';
import { CharacterBody } from '../../../physics/index.ts';
import { NavAgent } from '../../../nav/index.ts';
import { makeNoise, Noise } from '../../../ai/index.ts';
import { alive, Armed, Collector, damage, Door, DoorLocked, DoorOpened, PlayerDied, Shot } from '../../../kit-common/sim/index.ts';
import { must, near, nearAngle, RATE, roundMathsDifferently, type ContractCheck } from '../../checking.ts';
import { FirstPersonBot } from '../sim/bot.ts';
import {
  FPS_ENEMY_FIELDS, FPS_PLAYER_FIELDS, FpsFire, FpsJump, FpsMove, FpsSwitch, FpsUse, WeaponViewKind, type FirstPersonSim,
} from '../sim/names.ts';
import { stage, type Stage } from './stage.ts';

export { type ContractCheck };

const checks: ContractCheck<FirstPersonSim>[] = [];
const check = (rule: string, name: string, run: (module: FirstPersonSim) => Promise<void>): void => {
  checks.push({ rule, name, run });
};

/** Every check of the contract, in the order of its rules. */
export const firstPersonChecks: readonly ContractCheck<FirstPersonSim>[] = checks;

const seconds = (s: number): number => Math.round(s * RATE);
const EAST = -Math.PI / 2;
const WEST = Math.PI / 2;
const SOUTH = Math.PI;

const forward = new Vector3();
/** The heading an entity is drawn at, 0 along +z. */
function heading(s: Stage, name: string): number {
  forward.set(0, 0, 1).applyQuaternion(s.world.get(s.named(name), Transform)!.rotation);
  return Math.atan2(forward.x, forward.z);
}

// ---- Names

check('N1', 'the plugin carries the contract\'s names', async (m) => {
  for (const [half, plugin] of [['content', m.content], ['plugin', m.plugin]] as const) {
    must(plugin.name === 'kit-fps', `${half} must be named "kit-fps", not "${plugin.name}"`);
    for (const c of [m.Player, m.Enemy]) must(plugin.components?.includes(c) === true, `${half} must list the component ${c.name}`);
    for (const c of [FpsMove, FpsJump, FpsFire, FpsUse, FpsSwitch]) must(plugin.commands?.includes(c) === true, `${half} must list the contract's own ${c.name} command`);
    must(plugin.kinds?.includes(WeaponViewKind) === true, `${half} must list the contract's own weapon-view record`);
  }
  must((m.content.systems ?? []).length === 0, 'content must have no systems');
  for (const r of ['kit-common', 'physics', 'nav', 'ai']) must(m.plugin.requires?.includes(r) === true, `plugin must require "${r}"`);
});

check('N2', 'the components have the contract\'s fields', async (m) => {
  for (const [component, name, fields] of [[m.Player, 'FpsPlayer', FPS_PLAYER_FIELDS], [m.Enemy, 'FpsEnemy', FPS_ENEMY_FIELDS]] as const) {
    must(component.name === name, `the component must be named ${name}, not ${component.name}`);
    const schema = component.schema as Record<string, unknown>;
    for (const [field, type] of Object.entries(fields)) must(schema[field] === type, `${name}.${field} must be the contract's own field`);
  }
});

// ---- The player

check('P1', 'walks at its speed, in the direction last sent', async (m) => {
  const s = await stage(m, 'alone');
  s.sim.send(FpsMove, { x: -1, z: 0 });
  s.sim.tick(20);
  const from = s.at('hero').x;
  s.sim.tick(60);
  near(from - s.at('hero').x, 5, 0.1, 'metres walked in a second at speed 5 after one fps-move');
  s.sim.send(FpsMove, { x: 0, z: 3 });
  s.sim.tick(20);
  const z = s.at('hero').z;
  s.sim.tick(60);
  near(s.at('hero').z - z, 5, 0.1, 'metres walked in a second when the direction sent is longer than 1');
  s.sim.send(FpsMove, { x: 0, z: 0 });
  s.sim.tick(20);
  const still = s.at('hero').z;
  s.sim.tick(30);
  near(s.at('hero').z, still, 0.01, 'where it stands after an fps-move of 0 0');
});

check('P2', 'hears only its own player number', async (m) => {
  const s = await stage(m, 'doors', 10);
  const shots = s.heard(Shot);
  const height = s.at('hero').y;
  const other = { player: 1 };
  s.sim.send(FpsMove, { x: 0, z: 1 }, other);
  s.sim.send(FpsJump, {}, other);
  s.sim.send(FpsSwitch, { slot: 2 }, other);
  s.sim.send(FpsUse, { yaw: EAST, pitch: -0.2 }, other);
  s.sim.send(FpsFire, { yaw: 0, pitch: 0 }, other);
  s.sim.tick(10);
  near(s.at('hero').z, 0, 0.02, 'player 0 after player 1 sent a move');
  near(s.at('hero').y, height, 0.05, 'the height of player 0 after player 1 sent a jump');
  must(shots.length === 0 && s.weapon('hero') === 'pistol', 'player 0 must not fire or switch on player 1\'s commands');
  must(!s.world.get(s.named('near'), Door)!.open, 'player 0 must not open a door on player 1\'s command');
});

check('P3', 'jumps from the ground only', async (m) => {
  const s = await stage(m, 'alone', 10);
  s.sim.send(FpsJump, {});
  s.sim.tick(10);
  const up = s.at('hero').y;
  must(up > 0.3, `a jump must leave the ground; it stands at ${up} after 10 ticks`);
  const speed = s.world.get(s.hero, CharacterBody)!.velocity.y;
  s.sim.send(FpsJump, {});
  s.sim.tick(2);
  must(s.world.get(s.hero, CharacterBody)!.velocity.y < speed, 'a jump in the air must do nothing');
});

check('P4', 'a dead player does nothing, and its death is told once', async (m) => {
  const s = await stage(m, 'doors', 10);
  const deaths = s.heard(PlayerDied), shots = s.heard(Shot);
  s.sim.send(FpsMove, { x: 0, z: 1 });
  s.sim.tick(2);
  damage(s.world, s.hero, 1000);
  s.sim.tick(20);
  const z = s.at('hero').z;
  s.sim.send(FpsMove, { x: 0, z: -1 });
  s.sim.send(FpsFire, { yaw: 0, pitch: 0 });
  s.sim.send(FpsUse, { yaw: EAST, pitch: -0.2 });
  s.sim.send(FpsSwitch, { slot: 2 });
  s.sim.tick(30);
  must(deaths.length === 1 && deaths[0]!.data.entity === s.hero, `player-died must be raised once with the player; raised ${deaths.length} times`);
  near(s.at('hero').z, z, 0.02, 'where a dead player lies');
  must(shots.length === 0, 'a dead player must not fire');
  must(s.weapon('hero') === 'pistol' && !s.world.get(s.named('near'), Door)!.open, 'a dead player must not switch weapons or open doors');
});

check('P5', 'the body faces the aim of each shot and use', async (m) => {
  const s = await stage(m, 'alone', 10);
  s.sim.send(FpsFire, { yaw: EAST, pitch: 0.5 });
  s.sim.tick();
  nearAngle(heading(s, 'hero'), Math.PI / 2, 0.01, 'the body after a shot to +x');
  s.sim.send(FpsUse, { yaw: 0, pitch: -0.5 });
  s.sim.tick();
  nearAngle(heading(s, 'hero'), Math.PI, 0.01, 'the body after a use to -z');
});

// ---- Shooting

check('A1', 'a shot leaves the rig\'s eye along the aim sent', async (m) => {
  const s = await stage(m, 'range', 60);
  const shots = s.heard(Shot);
  const fire = (yaw: number, pitch: number, player = 0): Vector3 => {
    shots.length = 0;
    s.sim.send(FpsFire, { yaw, pitch }, { player });
    s.sim.tick(30);
    must(shots.length === 1, `one shot for one fps-fire, got ${shots.length}`);
    return shots[0]!.data.point as Vector3;
  };
  // The wall's near face is at z = -4.8.
  const level = fire(0, 0);
  near(level.z, -4.8, 0.05, 'yaw 0 looks along -z, where the wall stops the shot');
  near(level.y - s.at('hero').y, 1.4, 0.02, 'metres above the feet that a level shot flies, with eye-height 1.4');
  near(fire(0, 0.2).y - s.at('hero').y, 1.4 + 4.8 * Math.tan(0.2), 0.03, 'metres above the feet that a shot lands, 4.8 m away at pitch 0.2');
  fire(EAST, 0);
  must(shots[0]!.data.target === s.named('east') && s.hp('east') === 90, 'a shot at yaw -90 degrees must hit the target at +x, through kit-common\'s fireWeapon()');
  near(fire(0, 0, 1).y - s.at('rigless').y, 1.6, 0.02, 'metres above the feet that a shot flies when the player names no camera');
  near(m.eyeHeight(s.world, s.hero), 1.4, 1e-6, 'eyeHeight() of a player whose rig has eye-height 1.4');
  near(m.eyeHeight(s.world, s.named('rigless')), 1.6, 1e-6, 'eyeHeight() of a player that names no camera');
});

check('A2', 'fires as often as the weapon allows, and once for one command', async (m) => {
  const s = await stage(m, 'range', 10);
  const shots = s.heard(Shot);
  s.sim.send(FpsFire, { yaw: 0, pitch: 0 });
  s.sim.tick(60);
  must(shots.length === 1, `one fps-fire must give one shot, got ${shots.length}`);
  shots.length = 0;
  for (let i = 0; i < 60; i++) { s.sim.send(FpsFire, { yaw: 0, pitch: 0 }); s.sim.tick(); }
  must(shots.length === 4, `4 shots in a second with cooldown 0.3 when asked every tick, got ${shots.length}`);
});

check('A3', 'a shot makes its weapon\'s noise, at the shooter', async (m) => {
  const s = await stage(m, 'range', 10);
  const noises = s.heard(Noise);
  s.sim.send(FpsFire, { yaw: 0, pitch: 0 });
  s.sim.tick(3);
  must(noises.length === 1 && noises[0]!.data.source === s.hero && noises[0]!.data.loudness === 20, 'a shot with loudness 20 must make one noise that loud, from the shooter');
  must((noises[0]!.data.at as Vector3).distanceTo(s.at('hero')) < 2, 'the noise must be where the shooter stands, not where the shot lands');
  s.sim.send(FpsSwitch, { slot: 2 });
  s.sim.tick(30);
  s.sim.send(FpsFire, { yaw: 0, pitch: 0 });
  s.sim.tick(3);
  must(noises.length === 1, 'a shot with loudness 0 must make no noise');
  const t = await stage(m, 'turret');
  t.world.get(t.named('a'), Armed)!.weapon = 'pistol';
  const enemy = t.heard(Noise);
  t.sim.tick(60);
  must(enemy.some((n) => n.data.source === t.named('a')), 'an enemy\'s shots must be heard too');
});

check('A4', 'takes a carried weapon in hand by its place or by a step', async (m) => {
  const s = await stage(m, 'alone', 10);
  const to = (data: { slot?: number; step?: number }, weapon: string, rule: string): void => {
    s.sim.send(FpsSwitch, data);
    s.sim.tick(2);
    must(s.weapon('hero') === weapon, `${rule}: expected "${weapon}" in hand, not "${s.weapon('hero')}"`);
  };
  to({ slot: 2 }, 'quiet', 'slot 2 must take the second carried weapon');
  to({ step: 1 }, 'spare', 'step +1 must take the next');
  to({ step: 1 }, 'pistol', 'step +1 past the last must wrap round to the first');
  to({ step: -1 }, 'spare', 'step -1 before the first must wrap round to the last');
  to({ slot: 1 }, 'pistol', 'slot 1 must take the first');
  to({ slot: 9 }, 'pistol', 'a slot with nothing in it must change nothing');
});

// ---- Using things

check('U1', 'opens the door it looks at, within reach', async (m) => {
  const s = await stage(m, 'doors', 10);
  const opened = s.heard(DoorOpened), locked = s.heard(DoorLocked);
  const open = (name: string): boolean => s.world.get(s.named(name), Door)!.open;
  const use = (yaw: number, pitch = -0.2): void => { s.sim.send(FpsUse, { yaw, pitch }); s.sim.tick(3); };
  use(SOUTH);
  must(!open('near'), 'a door beside the aim must stay shut');
  use(EAST, -1.3);
  must(!open('near'), 'a door must stay shut when the aim is at the floor before it');
  use(WEST);
  must(!open('far'), 'a door 3.5 m away must stay shut with reach 2');
  use(EAST);
  must(open('near') && opened.length === 1 && opened[0]!.data.by === s.hero, 'a door in the aim and in reach must open, with door-opened naming the player');
  s.put('hero', 0, 0, -20);
  s.sim.tick(5);
  use(0);
  must(!open('hidden'), 'a door behind a wall must stay shut');
  s.put('hero', 0, 0, 10);
  s.sim.tick(5);
  use(EAST);
  must(!open('vault') && locked.length === 1 && locked[0]!.data.by === s.hero, 'a locked door must stay shut without its key, and raise door-locked with the player');
  s.world.get(s.hero, Collector)!.items.push('key');
  use(EAST);
  must(open('vault'), 'a locked door must open for a player that holds its key');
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
  s.sim.send(FpsFire, { yaw: 0, pitch: 0 });
  s.sim.tick(60);
  must(s.at('a').distanceTo(new Vector3(0, 0, -10)) > 1, 'a shot heard through a wall must bring the enemy');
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

check('E8', 'enemies stop when their target dies, and the dead do nothing', async (m) => {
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
});

check('E9', 'an enemy with no nav-agent attacks from where it stands', async (m) => {
  const s = await stage(m, 'turret');
  s.harden('hero');
  const shots = s.heard(Shot);
  s.sim.tick(120);
  must(shots.length > 5, `an enemy that cannot walk must fire at a hostile in range, got ${shots.length} shots in 2 s`);
  near(s.at('a').z, -10, 0.05, 'where an enemy with no nav-agent stands');
});

// ---- The same game every time

/** Plays with the scripted player from now until `tick`, and says how the world stands. */
function play(s: Stage, bot: FirstPersonBot, tick: number): string {
  while (s.world.tick < tick) {
    bot.step(s.world, (type, data) => s.sim.send(type, data as never));
    s.sim.tick();
  }
  return s.sim.hash();
}
const bot = (m: FirstPersonSim): FirstPersonBot => new FirstPersonBot(m, { player: 'hero' });

check('R1', 'the same seed and commands give the same state', async (m) => {
  const a = await stage(m, 'house'), b = await stage(m, 'house');
  const botA = bot(m), botB = bot(m);
  // Side by side, so that state kept outside the world shows.
  for (let t = 100; t <= 900; t += 100) must(play(a, botA, t) === play(b, botB, t), `two runs of the same game differ by tick ${t}`);
  const c = await stage(m, 'house', 0);
  c.sim.replay(a.sim.recording());
  c.sim.tick(900);
  must(c.sim.hash() === a.sim.hash(), 'replaying the recording must end in the same state');
});

check('R2', 'a game saved in the middle goes on the same', async (m) => {
  const wanted = play(await stage(m, 'house'), bot(m), 900);
  // Moments when the player walks, and when enemies hunt and fire.
  for (const half of [20, 60, 130, 260, 400]) {
    const s = await stage(m, 'house');
    const b = bot(m);
    play(s, b, half);
    const r = await stage(m, 'house');
    r.sim.restore(s.sim.snapshot());
    must(r.sim.hash() === s.sim.hash(), `a save from tick ${half} must restore to the same state`);
    must(play(r, b, 900) === wanted, `a game restored at tick ${half} must go on as if it had not been saved: some state is not in the save`);
  }
});

check('R3', 'nothing depends on the browser\'s own maths, clock or random numbers', async (m) => {
  const plain = play(await stage(m, 'house'), bot(m), 700);
  const s = await stage(m, 'house');
  const other = roundMathsDifferently(() => play(s, bot(m), 700));
  must(other === plain, 'the game changed when Math.sin and its like rounded differently: use sameSin and the others in display-engine/core');
});

// ---- The whole

check('W1', 'the scripted player shoots its way through two rooms and a door', async (m) => {
  const s = await stage(m, 'house');
  const b = bot(m);
  while (b.state !== 'arrived' && alive(s.world, s.hero) && s.world.tick < 60 * RATE) play(s, b, s.world.tick + 1);
  must(alive(s.world, s.hero), 'the scripted player died');
  must(b.state === 'arrived', `it must reach the far side within a minute; it is ${b.state}`);
  must(s.world.get(s.named('door'), Door)!.open, 'it must have opened the door');
  must(['a', 'b', 'c'].every((n) => !alive(s.world, s.named(n))), 'the three keepers must have fallen on the way');
});
