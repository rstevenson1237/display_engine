// display-engine/contracts/fps-player/checks: the first-person player contract's tests (docs/design/E33-first-person-modules.md). They see a
// module only through the contract, and need no test library: a game's own test file runs them.
//
//   for (const c of fpsPlayerChecks) it(`${c.rule} ${c.name}`, () => c.run(module), 60_000);
//
// Each check names the rule it tests, as numbered in contracts/fps-player/SKILL.md.

import { Vector3 } from 'three';
import { Transform } from '../../../core/index.ts';
import { CharacterBody } from '../../../physics/index.ts';
import { Noise } from '../../../ai/index.ts';
import {
  alive, Collector, damage, Door, DoorLocked, DoorOpened, fireWeapon, PlayerDied, Shot,
} from '../../../kit-common/sim/index.ts';
import { must, near, nearAngle, RATE, roundMathsDifferently, type ContractCheck } from '../../checking.ts';
import { FirstPersonBot } from '../sim/bot.ts';
import {
  FPS_PLAYER_FIELDS, FpsFire, FpsJump, FpsMove, FpsSwitch, FpsUse, WeaponViewKind, type FpsPlayerSim,
} from '../sim/names.ts';
import { stage, type Stage } from './stage.ts';

export { type ContractCheck };

const checks: ContractCheck<FpsPlayerSim>[] = [];
const check = (rule: string, name: string, run: (module: FpsPlayerSim) => Promise<void>): void => {
  checks.push({ rule, name, run });
};

/** Every check of the contract, in the order of its rules. */
export const fpsPlayerChecks: readonly ContractCheck<FpsPlayerSim>[] = checks;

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
    must(plugin.name === 'fps-player', `${half} must be named "fps-player", not "${plugin.name}"`);
    must(plugin.components?.includes(m.Player) === true, `${half} must list the component ${m.Player.name}`);
    for (const c of [FpsMove, FpsJump, FpsFire, FpsUse, FpsSwitch]) must(plugin.commands?.includes(c) === true, `${half} must list the contract's own ${c.name} command`);
    must(plugin.kinds?.includes(WeaponViewKind) === true, `${half} must list the contract's own weapon-view record`);
  }
  must((m.content.systems ?? []).length === 0, 'content must have no systems');
  for (const r of ['kit-common', 'physics', 'ai']) must(m.plugin.requires?.includes(r) === true, `plugin must require "${r}"`);
  must(!(m.plugin.requires ?? []).some((r) => r === 'fps-enemy'), 'plugin must not require the other half of a first-person game');
});

check('N2', 'the component has the contract\'s fields', async (m) => {
  must(m.Player.name === 'FpsPlayer', `the component must be named FpsPlayer, not ${m.Player.name}`);
  const schema = m.Player.schema as Record<string, unknown>;
  for (const [field, type] of Object.entries(FPS_PLAYER_FIELDS)) must(schema[field] === type, `FpsPlayer.${field} must be the contract's own field`);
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

check('A3', 'the player\'s shot makes its weapon\'s noise, where the player stands', async (m) => {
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
  // A shot that another module's entity fires is that module's to sound.
  const other = s.named('east');
  fireWeapon(s.world, other, s.at('east').clone().setY(1.4), new Vector3(0, 0, 1));
  s.sim.tick(3);
  must(noises.length === 1, 'the shot of an entity that is no player must make no noise here, or it would be heard twice');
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

// ---- The same game every time

/** Plays with the scripted player from now until `tick`, and says how the world stands. */
function play(s: Stage, bot: FirstPersonBot, tick: number): string {
  while (s.world.tick < tick) {
    bot.step(s.world, (type, data) => s.sim.send(type, data as never));
    s.sim.tick();
  }
  return s.sim.hash();
}
const bot = (m: FpsPlayerSim): FirstPersonBot => new FirstPersonBot(m, { player: 'hero' });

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
  // Moments when the player walks, and when it fires.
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

check('W1', 'the scripted player crosses two rooms and a door, and shoots what it sees', async (m) => {
  const s = await stage(m, 'house');
  const b = bot(m);
  while (b.state !== 'arrived' && s.world.tick < 60 * RATE) play(s, b, s.world.tick + 1);
  must(b.state === 'arrived', `it must reach the far side within a minute; it is ${b.state}`);
  must(s.world.get(s.named('door'), Door)!.open, 'it must have opened the door');
  must(['a', 'b', 'c'].every((n) => !alive(s.world, s.named(n))), 'the three targets must have fallen on the way');
});
