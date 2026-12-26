// display-engine/contracts/strategy/checks: the strategy contract's tests (docs/design/E29-strategy-contract.md). They see a
// module only through the contract, and need no test library: a game's own test file runs them.
//
//   for (const c of strategyChecks) it(`${c.rule} ${c.name}`, () => c.run(strategy), 60_000);
//
// Each check names the rule it tests, as numbered in contracts/strategy/SKILL.md.

import { Vector3 } from 'three';
import { Transform, type Entity } from '../../../core/index.ts';
import { loadLevel } from '../../../content/index.ts';
import { navOf } from '../../../nav/index.ts';
import { heightAt } from '../../../procgen/gen/index.ts';
import { alive, damage, Damaged, Health, Team } from '../../../kit-common/sim/index.ts';
import { must, near, nearAngle, roundMathsDifferently, type ContractCheck } from '../../checking.ts';
import { StrategyBot } from '../sim/bot.ts';
import {
  BUILDER_FIELDS, Built, Deposited, DROP_OFF_FIELDS, GATHERER_FIELDS, MatchOver, PRODUCER_FIELDS, Refused, RESOURCE_NODE_FIELDS,
  RTS_ARMED_FIELDS, RTS_BUILDING_FIELDS, RTS_MAP_FIELDS, RTS_SIDE_FIELDS, RTS_UNIT_FIELDS, RtsBuild, RtsCancel, RtsFired, RtsOrder,
  RtsOrdered, RtsTrain, SideDefeated, SitePlaced, STRATEGY_COMMANDS, STRATEGY_EVENTS, STRATEGY_KINDS, Trained, type StrategySim,
} from '../sim/names.ts';
import { stage, TICKS, type Stage } from './stage.ts';

const checks: ContractCheck<StrategySim>[] = [];
const check = (rule: string, name: string, run: (module: StrategySim) => Promise<void>): void => {
  checks.push({ rule, name, run });
};

/** Every check of the contract, in the order of its rules. */
export const strategyChecks: readonly ContractCheck<StrategySim>[] = checks;

/** Metres on the ground between two points. */
const apart = (a: { x: number; z: number }, b: { x: number; z: number }): number => Math.hypot(a.x - b.x, a.z - b.z);
const reasons = (refused: { data: any }[]): string => refused.map((r) => r.data.reason).join(' ');

/** Sends an order for units given by name. */
function order(s: Stage, names: string[], name: string, more: Record<string, unknown> = {}, player = 0): void {
  s.sim.send(RtsOrder, { units: names.map((n) => s.named(n)), order: name, ...more } as never, { player });
}

// ---- Names

check('N1', 'the plugin carries the contract\'s names', async (m) => {
  const parts = [m.Side, m.Map, m.Unit, m.Armed, m.Gatherer, m.Builder, m.ResourceNode, m.DropOff, m.Building, m.Producer];
  for (const [half, plugin] of [['content', m.content], ['plugin', m.plugin]] as const) {
    must(plugin.name === 'kit-rts', `${half} must be named "kit-rts", not "${plugin.name}"`);
    for (const c of parts) must(plugin.components?.includes(c) === true, `${half} must list the component ${c.name}`);
    for (const c of STRATEGY_COMMANDS) must(plugin.commands?.includes(c) === true, `${half} must list the contract's own ${c.name} command`);
    for (const e of STRATEGY_EVENTS) must(plugin.events?.includes(e) === true, `${half} must list the contract's own ${e.name} event`);
    for (const k of STRATEGY_KINDS) must(plugin.kinds?.includes(k) === true, `${half} must list the contract's own ${k.name} record`);
  }
  must((m.content.systems ?? []).length === 0, 'content must have no systems');
  for (const r of ['kit-common', 'nav']) must(m.plugin.requires?.includes(r) === true, `plugin must require "${r}"`);
});

check('N2', 'the components have the contract\'s fields', async (m) => {
  for (const [component, name, fields] of [
    [m.Side, 'RtsSide', RTS_SIDE_FIELDS], [m.Map, 'RtsMap', RTS_MAP_FIELDS], [m.Unit, 'RtsUnit', RTS_UNIT_FIELDS],
    [m.Armed, 'RtsArmed', RTS_ARMED_FIELDS], [m.Gatherer, 'Gatherer', GATHERER_FIELDS], [m.Builder, 'Builder', BUILDER_FIELDS],
    [m.ResourceNode, 'ResourceNode', RESOURCE_NODE_FIELDS], [m.DropOff, 'DropOff', DROP_OFF_FIELDS],
    [m.Building, 'RtsBuilding', RTS_BUILDING_FIELDS], [m.Producer, 'Producer', PRODUCER_FIELDS],
  ] as const) {
    must(component.name === name, `the component must be named ${name}, not ${component.name}`);
    const schema = component.schema as Record<string, unknown>;
    for (const [field, type] of Object.entries(fields)) must(schema[field] === type, `${name}.${field} must be the contract's own field`);
  }
});

// ---- Orders

check('O1', 'a player commands its own side only', async (m) => {
  const s = await stage(m, 'economy');
  order(s, ['foe'], 'move', { x: 0, z: 30 });
  order(s, ['w'], 'move', { x: 0, z: 30 }, 1);
  order(s, ['w'], 'move', { x: 0, z: 30 }, 5);
  s.sim.send(RtsTrain, { building: s.named('hall'), type: 'worker' }, { player: 1 });
  s.sim.send(RtsBuild, { units: [s.named('w')], type: 'hall', x: -12, z: -12 }, { player: 1 });
  s.sim.tick(3);
  must(s.unit('foe').orders === 0 && s.unit('w').orders === 0, 'a unit must ignore an order from a player whose side it is not on');
  must(s.building(s.named('hall')).queue.length === 0 && s.stock() === 500 && s.stock('red') === 500, 'a producer must ignore another side\'s player, and nobody pays');
  s.sim.send(RtsTrain, { building: s.named('hall'), type: 'worker' });
  s.sim.tick(2);
  s.sim.send(RtsCancel, { building: s.named('hall') }, { player: 1 });
  s.sim.tick(2);
  must(s.building(s.named('hall')).queue.length === 1, 'a producer must ignore another player\'s rts-cancel');
  must(m.order(s.world, 'blue', [s.named('foe'), s.named('w')], { order: 'move', x: 0, z: 30 }) === 1, 'order() must count only the team\'s own units');
});

check('O2', 'a move walks there at the unit\'s speed and fights nothing on the way', async (m) => {
  const s = await stage(m, 'field');
  const shots = s.heard(RtsFired);
  order(s, ['b'], 'move', { x: 0, z: 32 });
  s.sim.tick(20);
  const u = s.unit('b');
  must(u.doing === 'move' && u.order === 'move' && u.orders === 1, `unit() must show one move under way, not ${JSON.stringify(u)}`);
  const z = s.at('b').z;
  s.sim.tick(60);
  near(s.at('b').z - z, 6, 0.4, 'metres walked in 2 seconds at speed 3');
  s.until(() => s.unit('b').orders === 0, 600, 'a move must end on arrival');
  near(apart(s.at('b'), { x: 0, z: 32 }), 0, 0.6, 'metres from where it was sent');
  must(shots.length === 0, 'a unit on a move must not fire at the enemies it passes');
  must(s.unit('b').doing !== 'move' && s.unit('b').order === '', 'unit() must show no order once it is done');
});

check('O3', 'queued orders run in turn, a new order replaces them, and stop clears them', async (m) => {
  const s = await stage(m, 'field');
  order(s, ['a'], 'move', { x: -12, z: 0 });
  order(s, ['a'], 'move', { x: -12, z: -10, queue: true });
  s.sim.tick(3);
  must(s.unit('a').orders === 2, `two orders after a queued one, not ${s.unit('a').orders}`);
  s.until(() => s.unit('a').orders === 1, 300, 'the first order must end');
  near(apart(s.at('a'), { x: -12, z: 0 }), 0, 0.6, 'metres from the first goal when the second order starts');
  s.until(() => s.unit('a').orders === 0, 300, 'the second order must end');
  near(apart(s.at('a'), { x: -12, z: -10 }), 0, 0.6, 'metres from the second goal at the end');
  order(s, ['a'], 'move', { x: 20, z: -10 });
  order(s, ['a'], 'move', { x: 20, z: -20, queue: true });
  s.sim.tick(10);
  order(s, ['a'], 'move', { x: -20, z: -10 });
  s.sim.tick(2);
  must(s.unit('a').orders === 1, 'an order that is not queued must replace the ones a unit has');
  s.sim.tick(20);
  order(s, ['a'], 'move', { x: -20, z: -20, queue: true });
  order(s, ['a'], 'stop');
  s.sim.tick(3);
  must(s.unit('a').orders === 0 && s.unit('a').doing === 'idle', 'stop must clear the queue and leave the unit idle');
  const at = s.at('a').clone();
  s.sim.tick(30);
  near(apart(s.at('a'), at), 0, 0.3, 'metres walked after a stop');
});

check('O4', 'a group keeps together, and each has a place of its own', async (m) => {
  const s = await stage(m, 'group');
  const names = ['a', 'b', 'c', 'd'];
  order(s, names, 'move', { x: -10, z: 0 });
  const arrived = new Map<string, number>();
  let ahead = 0;
  s.until(() => {
    for (const n of names) if (!arrived.has(n) && s.unit(n).orders === 0 && s.world.tick > 5) arrived.set(n, s.world.tick);
    if (arrived.size === 0) ahead = Math.max(ahead, s.at('a').x - s.at('c').x);
    return arrived.size === 4;
  }, 900, 'a group\'s move must end');
  must(ahead < 3, `a unit twice as fast must walk with its group, not ${ahead.toFixed(1)} m ahead`);
  const ticks = [...arrived.values()];
  must(Math.max(...ticks) - Math.min(...ticks) <= 2 * TICKS, 'a group must arrive together');
  for (const n of names) must(apart(s.at(n), { x: -10, z: 0 }) < 4, `each must stop near the goal; ${n} is ${apart(s.at(n), { x: -10, z: 0 }).toFixed(1)} m off`);
  names.forEach((n, i) => names.slice(i + 1).forEach((o) =>
    must(apart(s.at(n), s.at(o)) > 0.8 + 0.2, `${n} and ${o} must have places of their own, their bodies and some of the spacing apart`)));
  must(s.at('a').z < s.at('b').z && s.at('b').z < s.at('c').z, 'units must not cross their group: the left stays left and the right stays right');
});

check('O5', 'an attack-move fights what it meets and walks on', async (m) => {
  const s = await stage(m, 'field');
  s.world.get(s.named('foe'), Health)!.hp = 100;
  order(s, ['a', 'b', 'c'], 'attack-move', { x: 0, z: 34 });
  s.until(() => s.unit('b').doing === 'fire', 400, 'a unit on an attack-move must fire at an enemy in its sight');
  must(s.unit('b').target === s.named('foe') && s.unit('b').order === 'attack-move', 'unit() must name the enemy and keep the order while it fights');
  s.until(() => ['a', 'b', 'c'].every((n) => s.unit(n).orders === 0), 900, 'an attack-move must go on and end');
  must(!s.stands('foe') || s.hp('foe') === 0, 'the enemy on the way must be dead');
  for (const n of ['a', 'b', 'c']) must(apart(s.at(n), { x: 0, z: 34 }) < 3.5, 'each must walk on to the goal after the fight');
});

check('O6', 'an attack goes after its target until that is dead', async (m) => {
  const s = await stage(m, 'field');
  const shots = s.heard(RtsFired);
  s.world.get(s.named('foe'), Health)!.hp = 100;
  const foe = s.named('foe');
  order(s, ['b', 'w'], 'attack', { target: foe });
  s.sim.tick(20);
  must(s.unit('b').order === 'attack' && s.unit('b').target === foe, 'unit() must show the attack and its target, though the target is out of sight');
  s.put('foe', 16, 16);
  s.until(() => shots.length > 0, 600, 'it must follow a target that moves, and fire');
  must(shots.every((x) => x.data.attacker === s.named('b') && x.data.target === foe), 'only the armed unit may fire, at the target named');
  s.until(() => s.unit('b').orders === 0, 600, 'the order must end with its target\'s death');
  s.until(() => s.unit('w').orders === 0, 600, 'a unit that cannot attack must walk there instead');
  must(apart(s.at('w'), { x: 0, z: 20 }) < 3, 'a unit that cannot attack must walk to where the target was');
});

check('O7', 'a unit on hold fires in range and never leaves its place', async (m) => {
  const s = await stage(m, 'field');
  const shots = s.heard(RtsFired);
  order(s, ['b'], 'hold');
  s.sim.tick(5);
  for (const n of ['a', 'c']) s.put(n, -30, -30);
  s.put('foe', 0, 8);
  s.sim.tick(90);
  must(shots.length === 0, 'a unit on hold must not fire past its range');
  near(apart(s.at('b'), { x: 0, z: 0 }), 0, 0.3, 'metres a unit on hold moved toward an enemy in its sight');
  s.put('foe', 0, 4);
  s.sim.tick(30);
  must(shots.length > 0 && s.unit('b').doing === 'fire', 'a unit on hold must fire at an enemy in range');
  must(s.unit('b').order === 'hold', 'hold must last until another order');
});

check('O8', 'an idle unit takes on an enemy in its sight, then goes back', async (m) => {
  const s = await stage(m, 'range');
  s.world.get(s.named('foe'), Health)!.hp = 50;
  s.put('foe', 0, 8.5);
  s.until(() => s.unit('b').doing === 'fire', 120, 'an idle unit must go for an enemy it can see');
  must(s.unit('b').order === '', 'fighting on its own must not count as an order');
  must(s.at('b').z > 1, 'it must close in when the enemy is out of its range');
  s.until(() => apart(s.at('b'), { x: 0, z: 0 }) < 0.8 && s.unit('b').doing === 'idle', 400, 'it must go back to where it stood once the enemy is dead');
});

check('O9', 'each order is told once', async (m) => {
  const s = await stage(m, 'field');
  const told = s.heard(RtsOrdered);
  order(s, ['a', 'b', 'foe'], 'move', { x: 0, z: -10 });
  s.sim.tick(3);
  must(told.length === 1, `one rts-ordered for one order to three units, not ${told.length}`);
  must(told[0]!.data.side === 'blue' && told[0]!.data.units === 2 && told[0]!.data.order === 'move', 'rts-ordered must name the side, the order and how many took it');
  order(s, ['foe'], 'move', { x: 0, z: -10 });
  s.sim.tick(3);
  must(told.length === 1, 'an order that nobody took must not be told');
});

// ---- Fighting

check('F1', 'a shot hits at once, every cooldown, for the weapon\'s damage', async (m) => {
  const s = await stage(m, 'range');
  const shots = s.heard(RtsFired), hurt = s.heard(Damaged);
  s.put('foe', 4, 0);
  s.until(() => shots.length > 0, 60, 'an idle unit must fire at an enemy in range');
  s.sim.tick(5 * TICKS);
  near(shots.length, 11, 1, 'shots in 5 seconds with a cooldown of 0.5');
  must(hurt.length === shots.length && hurt.every((h) => h.data.amount === 10 && h.data.source === s.named('b')),
    'each shot must do the weapon\'s damage once, through kit-common\'s damage(), in the shooter\'s name');
  const forward = new Vector3(0, 0, 1).applyQuaternion(s.world.get(s.named('b'), Transform)!.rotation);
  nearAngle(Math.atan2(forward.x, forward.z), Math.PI / 2, 0.15, 'the way it faces while it fires along +x');
  const t = await stage(m, 'range');
  const knocks = t.heard(Damaged);
  t.put('house', 0, -6);
  t.until(() => knocks.length > 0, 120, 'an idle unit must fire at an enemy building');
  must(knocks[0]!.data.amount === 5, `a weapon with building=0.5 must do half its damage to a building, not ${knocks[0]!.data.amount}`);
});

check('F2', 'range goes from the shooter\'s centre to the target\'s edge', async (m) => {
  const fires = async (name: string, x: number, z: number): Promise<boolean> => {
    const s = await stage(m, 'range');
    const shots = s.heard(RtsFired);
    order(s, ['b'], 'hold');
    s.sim.tick(2);
    s.put(name, x, z);
    s.sim.tick(45);
    return shots.length > 0;
  };
  // Range 5: the post's radius is 0.4; the house is 4 by 4; the long house is 8 by 2, turned so that it is long in z.
  must(await fires('foe', 5.2, 0), 'a unit whose edge is in range must be fired at');
  must(!await fires('foe', 5.8, 0), 'a unit whose edge is out of range must not be fired at');
  must(await fires('house', 6.7, 0), 'a building is in range when its nearest wall is');
  must(!await fires('house', 7.4, 0), 'a building whose nearest wall is out of range must not be fired at');
  must(await fires('long', 0, 8.7), 'a footprint turns with its building: its long side reaches the shooter');
  must(!await fires('long', 7, 0), 'a footprint turns with its building: its short side does not reach the shooter');
});

check('F3', 'a finished armed building fires from its edge', async (m) => {
  const s = await stage(m, 'towers');
  const shots = s.heard(RtsFired);
  // Range 5 from the edge of a 2 by 2 tower, to the edge of a body of radius 0.4.
  s.put('foe', 0, 6.7);
  s.sim.tick(45);
  must(shots.length === 0, 'a tower must not fire past its range');
  s.put('foe', 0, 6.1);
  s.sim.tick(45);
  must(shots.length > 0 && shots[0]!.data.attacker === s.named('tower'), 'a tower must fire at an enemy within its range of its own edge');
  s.put('foe', 0, 30);
  const site = m.place(s.world, 'blue', [s.named('w')], 'tower', -20, 20);
  must(site !== 0, 'place() must return the site of a tower that is paid for');
  order(s, ['w'], 'stop');
  s.sim.tick(5);
  shots.length = 0;
  s.put('foe', -20, 23);
  s.sim.tick(60);
  must(shots.length === 0, 'an unfinished tower must not fire');
});

check('F4', 'the dead neither fire, obey nor train', async (m) => {
  const s = await stage(m, 'field');
  const shots = s.heard(RtsFired);
  order(s, ['b'], 'move', { x: 0, z: -20 });
  s.sim.tick(20);
  s.kill('b');
  s.sim.tick(2);
  const at = s.at('b').clone();
  must(s.unit('b').orders === 0 && s.unit('b').doing === 'idle', 'the dead must have no orders');
  must(m.order(s.world, 'blue', [s.named('b')], { order: 'move', x: 0, z: 30 }) === 0, 'the dead must take no orders');
  s.put('foe', at.x, at.z + 3);
  s.put('a', -30, -30);
  s.put('c', -30, -34);
  s.sim.tick(20);
  must(apart(s.at('b'), at) < 0.3, 'the dead must lie still');
  must(shots.every((x) => x.data.attacker !== s.named('b')), 'the dead must not fire');
  const e = await stage(m, 'economy');
  const trained = e.heard(Trained);
  must(m.train(e.world, e.named('hall'), 'worker'), 'train() must take a type the producer offers');
  const hall = e.named('hall');
  e.sim.tick(50);
  e.kill('hall');
  must(!m.train(e.world, hall, 'worker'), 'a dead building must take no training');
  // The unit was due in 10 ticks, and the ruin stays for a second.
  e.sim.tick(25);
  must(trained.length === 0, 'a dead building must not finish what it was training');
});

// ---- Gathering

check('E1', 'a gatherer fills up at the node, carries it home and goes back', async (m) => {
  const s = await stage(m, 'economy');
  const brought = s.heard(Deposited);
  order(s, ['w'], 'gather', { target: s.named('n1') });
  s.until(() => s.unit('w').held > 0, 300, 'a gatherer must reach its node and start');
  must(s.unit('w').doing === 'gather' && s.unit('w').order === 'gather' && s.unit('w').target === s.named('n1'), 'unit() must show the gathering and its node');
  const n = s.until(() => s.unit('w').held >= 10 - 1e-6, 90, 'it must fill up to carry');
  near(n, TICKS - 1, 2, 'ticks to gather 10 at 10 a second');
  must(s.stock() === 500, 'nothing may count before it is home');
  s.until(() => brought.length > 0, 300, 'it must carry what it holds to a drop-off');
  const d = brought[0]!.data;
  must(d.side === 'blue' && d.resource === 'crystal' && Math.abs(d.amount - 10) < 1e-6, 'deposited must name the side, the resource and the amount');
  near(s.stock(), 510, 1e-6, 'the side\'s stock after the first load');
  s.until(() => brought.length > 1, 600, 'it must go back for more by itself');
});

check('E2', 'it brings a load to the nearest finished drop-off of its side that takes it', async (m) => {
  const s = await stage(m, 'drops');
  const brought = s.heard(Deposited);
  const site = m.place(s.world, 'blue', [s.named('w')], 'hall', 0, 8);
  must(site !== 0, 'place() must return the site of a hall that is paid for');
  order(s, ['w'], 'gather', { target: s.named('n1') });
  s.until(() => brought.length > 0, 900, 'a gatherer must bring its load home');
  must(s.at('w').z < -9 && s.at('w').z > -15, `it must pass by an enemy's, one that does not take the resource and an unfinished one, to the nearest that will do; it stands at ${s.at('w').x.toFixed(1)}, ${s.at('w').z.toFixed(1)}`);
});

check('E3', 'when a node runs out it goes to the next one near, then stops', async (m) => {
  const s = await stage(m, 'economy');
  const brought = s.heard(Deposited);
  order(s, ['w'], 'gather', { target: s.named('n1') });
  s.until(() => !s.stands('n1'), 900, 'an empty node must be removed');
  s.until(() => s.unit('w').orders === 0, 1800, 'it must stop when no node is left within next-node');
  must(!s.stands('n2'), 'it must go on to the next node of the same resource');
  must(s.stands('n3'), 'a node farther than next-node must be left alone');
  near(brought.reduce((sum, b) => sum + b.data.amount, 0), 50, 1e-6, 'all that two nodes of 25 held, brought home');
  near(s.stock(), 550, 1e-6, 'the stock at the end');
});

// ---- Building

check('E4', 'says where a building may stand', async (m) => {
  const s = await stage(m, 'economy');
  const why = (x: number, z: number, type = 'hall'): string => { const p = m.canPlace(s.world, type, x, z); return p.ok ? 'ok' : p.reason; };
  const spot = m.canPlace(s.world, 'hall', -10.3, -9.8);
  must(spot.ok && spot.x === -10 && spot.z === -10 && Math.abs(spot.y) < 0.01, `a free spot must be snapped to the placement step: ${JSON.stringify(spot)}`);
  const far = m.canPlace(s.world, 'tower', -10.3, -9.8);
  must(far.ok && far.x === -10 && far.z === -10, 'a tower of 2 by 2 snaps to the same step');
  for (const [x, z, reason] of [[1, 1, 'building'], [10, 0, 'resource'], [39, 0, 'outside'], [20, -20, 'blocked']] as const) {
    must(why(x, z) === reason, `canPlace at ${x}, ${z} must say "${reason}", not "${why(x, z)}"`);
  }
  must(why(-10, -10, 'worker') === 'type' && why(-10, -10, 'nothing') === 'type', 'canPlace must say "type" for what is not a building');
  const h = await stage(m, 'hills');
  const seen = { flat: 0, steep: 0 };
  for (let x = -30; x <= 30; x += 3) for (let z = -30; z <= 30; z += 3) {
    const at = [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, 0]].map(([i, j]) => heightAt(h.world, x + i!, z + j!)!);
    const rise = Math.max(...at) - Math.min(...at);
    const p = m.canPlace(h.world, 'tower', x, z);
    // 14 degrees over 2 m is a rise of half a metre. Leave the ground near that to the module.
    if (rise > 0.75) { seen.steep++; must(!p.ok, `a tower must not stand where its ground rises ${rise.toFixed(2)} m in 2`); }
    if (rise < 0.25 && p.ok) { seen.flat++; must(Math.abs(p.y - at[4]!) < 0.3, 'canPlace must give the height of the ground'); }
    if (rise < 0.25 && !p.ok) must(p.reason !== 'slope', `ground that rises ${rise.toFixed(2)} m in 2 must not count as too steep`);
  }
  must(seen.steep > 5 && seen.flat > 5, `the checks' hills need steep and flat ground: ${JSON.stringify(seen)}`);
});

check('E5', 'placing pays, puts up a site and sends the builders, or is refused with the reason', async (m) => {
  const s = await stage(m, 'economy');
  const placed = s.heard(SitePlaced), refused = s.heard(Refused);
  const build = (type: string, x: number, z: number, unit = 'w'): void => {
    s.sim.send(RtsBuild, { units: [s.named(unit)], type, x, z });
    s.sim.tick(2);
  };
  build('hall', -10.3, -9.8);
  must(placed.length === 1 && placed[0]!.data.type === 'hall' && placed[0]!.data.side === 'blue', 'one site-placed with the type and the side');
  const site = placed[0]!.data.entity as Entity;
  must(s.stock() === 400, `the side must pay at once: 400 left, not ${s.stock()}`);
  must(!s.building(site).done && s.building(site).progress < 0.05, 'a site must start unfinished');
  near(s.world.get(site, Health)!.hp, 40, 1, 'the health of a new site, with site-health 0.1 of 400');
  must(s.world.get(site, Team)?.name === 'blue', 'a site must be on its side\'s team');
  must(apart(s.world.get(site, Transform)!.position, { x: -10, z: -10 }) < 0.01, 'a site must stand where canPlace says');
  must(s.unit('w').order === 'build' && s.unit('w').target === site, 'the builder must be sent to it');
  const grid = navOf(s.world).gridAt(-10, -10)!;
  must(!grid.open(grid.cellAt(-10, -10)), 'a site must block the way');
  build('hall', -10, -10);
  must(reasons(refused) === 'place', `a taken spot must be refused with "place"; refused: ${reasons(refused)}`);
  build('palace', -24, 0);
  must(reasons(refused) === 'place cost', `what the side cannot pay for must be refused with "cost"; refused: ${reasons(refused)}`);
  build('hall', -24, 0, 's');
  must(reasons(refused) === 'place cost type', `a building that none of the units builds must be refused with "type"; refused: ${reasons(refused)}`);
  must(s.stock() === 400 && placed.length === 1, 'what is refused must cost nothing and place nothing');
});

check('E6', 'a builder finishes a site in its time, and keeps the damage it took', async (m) => {
  const s = await stage(m, 'economy');
  const built = s.heard(Built);
  const site = m.place(s.world, 'blue', [s.named('w')], 'hall', -10, -10);
  s.until(() => s.building(site).progress > 0, 400, 'a builder must reach its site and start');
  must(s.unit('w').doing === 'build', 'unit() must show the building');
  const from = s.world.tick;
  s.sim.tick(30);
  near(s.building(site).progress, 31 / 120, 0.02, 'progress after a second of 4');
  damage(s.world, site, 50);
  s.until(() => built.length > 0, 200, 'the site must be finished');
  near(s.world.tick - from, 4 * TICKS, 2, 'ticks to build with time 4');
  must(s.building(site).done && built[0]!.data.entity === site && built[0]!.data.type === 'hall' && built[0]!.data.side === 'blue', 'built must name the building, its type and its side');
  near(s.world.get(site, Health)!.hp, 350, 1, 'health at the end: 400 less the 50 it lost');
  s.sim.tick(10);
  must(built.length === 1 && s.unit('w').orders === 0, 'built must be told once, and the builder must be free');
});

check('E7', 'builders sent to a site help, and it is no use until it is done', async (m) => {
  const s = await stage(m, 'economy');
  const built = s.heard(Built);
  const site = m.place(s.world, 'blue', [s.named('w')], 'hall', -10, -10);
  s.until(() => s.building(site).progress > 0, 400, 'a builder must reach its site and start');
  order(s, ['w'], 'stop');
  s.sim.tick(2);
  const at = s.building(site).progress;
  s.sim.tick(30);
  must(s.building(site).progress === at, 'a site must not go on without a builder');
  must(!m.train(s.world, site, 'worker'), 'an unfinished building must not train');
  s.put('w2', -10, -6.5);
  order(s, ['w', 'w2', 's'], 'build', { target: site });
  s.until(() => s.unit('w').doing === 'build' && s.unit('w2').doing === 'build', 400, 'both builders must build');
  const both = s.building(site).progress;
  s.sim.tick(15);
  near(s.building(site).progress - both, 2 * 15 / 120, 0.02, 'progress in half a second with two builders');
  s.until(() => built.length > 0, 200, 'the site must be finished');
  must(m.train(s.world, site, 'worker'), 'a finished building must train');
  s.until(() => s.unit('s').orders === 0, 400, 'the walk of a unit that cannot build must end');
  must(apart(s.at('s'), { x: -10, z: -10 }) < 6, 'a unit that cannot build must walk there instead');
});

// ---- Training

check('T1', 'a producer is paid at once and trains one at a time', async (m) => {
  const s = await stage(m, 'economy');
  const trained = s.heard(Trained);
  const hall = s.named('hall');
  s.sim.send(RtsTrain, { building: hall, type: 'worker' });
  s.sim.send(RtsTrain, { building: hall, type: 'worker' });
  s.sim.tick(2);
  must(s.stock() === 400, `two workers at 50 must be paid for when they are queued: 400 left, not ${s.stock()}`);
  must(s.building(hall).queue.join(' ') === 'worker worker', 'building() must show the queue');
  s.sim.tick(29);
  near(s.building(hall).training, 0.5, 0.05, 'building().training after 1 second of 2');
  s.until(() => trained.length === 2, 200, 'both must be trained');
  near(trained[1]!.tick - trained[0]!.tick, 2 * TICKS, 1, 'ticks from one to the next with time 2');
  const t = trained[0]!.data;
  must(t.building === hall && t.type === 'worker' && t.side === 'blue', 'trained must name the unit, its type, its side and the building');
  must(s.world.has(t.entity, m.Unit) && s.world.get(t.entity, Team)?.name === 'blue', 'the new unit must be on its producer\'s side');
  const p = s.world.get(t.entity as Entity, Transform)!.position;
  const out = Math.max(Math.abs(p.x), Math.abs(p.z)) - 2;
  must(out > 0 && out < 4, `the new unit must stand just outside the building, not ${out.toFixed(1)} m from its wall`);
});

check('T2', 'training is refused with the reason, and costs nothing then', async (m) => {
  const s = await stage(m, 'economy');
  const refused = s.heard(Refused);
  const hall = s.named('hall');
  const ask = (type: string, reason: string): void => {
    const before = [s.stock(), s.building(hall).queue.length];
    refused.length = 0;
    s.sim.send(RtsTrain, { building: hall, type });
    s.sim.tick();
    must(reasons(refused) === reason && refused[0]!.data.side === 'blue', `asking for a ${type} must be refused once with "${reason}", not "${reasons(refused)}"`);
    must(s.stock() === before[0] && s.building(hall).queue.length === before[1], 'what is refused must change nothing');
  };
  ask('tower', 'type');
  // Blue has three units and a limit of 7.
  for (let i = 0; i < 4; i++) must(m.train(s.world, hall, 'worker'), 'train() must take four more units');
  ask('worker', 'limit');
  const side = s.world.get(s.named('blue'), m.Side)!;
  side['limit'] = 50;
  must(m.train(s.world, hall, 'worker'), 'train() must take a fifth with room for it');
  ask('worker', 'queue');
  for (let i = 0; i < 5; i++) m.cancel(s.world, hall);
  const palace = m.place(s.world, 'blue', [s.named('w')], 'hall', -10, -10);
  must(palace !== 0 && m.place(s.world, 'blue', [s.named('w')], 'hall', -10, 10) !== 0 && m.place(s.world, 'blue', [s.named('w')], 'hall', -20, 10) !== 0
    && m.place(s.world, 'blue', [s.named('w')], 'hall', -20, -10) !== 0, 'four halls at 100 must be paid for');
  must(m.train(s.world, hall, 'worker'), 'a worker at 50 must be paid for');
  ask('soldier', 'cost');
});

check('T3', 'a new unit walks to the rally point', async (m) => {
  const s = await stage(m, 'economy');
  const trained = s.heard(Trained);
  order(s, ['hall'], 'rally', { x: -4, z: -16 });
  s.sim.tick(2);
  m.train(s.world, s.named('hall'), 'worker');
  s.until(() => trained.length > 0, 90, 'the unit must be trained');
  const e = trained[0]!.data.entity as Entity;
  s.sim.tick(8 * TICKS);
  near(apart(s.world.get(e, Transform)!.position, { x: -4, z: -16 }), 0, 1, 'metres from the rally point');
  must(m.unit(s.world, e)!.orders === 0, 'the walk to the rally point must end');
});

check('T4', 'cancelling drops the last one and gives its cost back', async (m) => {
  const s = await stage(m, 'economy');
  const trained = s.heard(Trained);
  const hall = s.named('hall');
  m.train(s.world, hall, 'worker');
  m.train(s.world, hall, 'soldier');
  s.sim.tick(30);
  const training = s.building(hall).training;
  s.sim.send(RtsCancel, { building: hall });
  s.sim.tick(2);
  must(s.building(hall).queue.join(' ') === 'worker', `rts-cancel must drop the last of the queue; left: ${s.building(hall).queue.join(' ')}`);
  must(s.stock() === 450, `the soldier's 60 must come back: 450, not ${s.stock()}`);
  must(s.building(hall).training >= training, 'the one in training must go on');
  must(m.cancel(s.world, hall) && s.stock() === 500, 'cancelling the one in training must give its cost back too');
  must(!m.cancel(s.world, hall), 'cancel() must return false with an empty queue');
  s.sim.tick(90);
  must(trained.length === 0, 'what was cancelled must not appear');
});

check('T5', 'the unit limit counts the living and those in training', async (m) => {
  const s = await stage(m, 'economy');
  const used = (): string => { const l = m.limit(s.world, 'blue'); return `${l.used} of ${l.most}`; };
  must(used() === '3 of 7', `limit() must say 3 of 7 for three units, not ${used()}`);
  m.train(s.world, s.named('hall'), 'worker');
  must(used() === '4 of 7', `one in training must count: 4 of 7, not ${used()}`);
  s.sim.tick(70);
  must(used() === '4 of 7', `it must count once when it is trained: 4 of 7, not ${used()}`);
  s.kill('w2');
  s.sim.tick();
  must(used() === '3 of 7', `the dead must not count: 3 of 7, not ${used()}`);
});

// ---- The ground

check('B1', 'units and buildings stand on the ground, and a building blocks its footprint while it stands', async (m) => {
  const s = await stage(m, 'hills');
  for (const n of ['a', 'w', 'foe']) near(s.at(n).y, heightAt(s.world, s.at(n).x, s.at(n).z)!, 0.1, `the height of unit "${n}" on a hill`);
  const p = s.at('hall');
  const under = [[-2, -2], [2, -2], [-2, 2], [2, 2]].map(([x, z]) => heightAt(s.world, p.x + x!, p.z + z!)!);
  must(p.y >= Math.min(...under) - 0.1 && p.y <= Math.max(...under) + 0.1, 'a building must stand at the height of its ground');
  const t = await stage(m, 'range', 4);
  const open = (x: number, z: number): boolean => { const g = navOf(t.world).gridAt(x, z)!; return g.open(g.cellAt(x, z)); };
  must(!open(-30, 30) && !open(-28.5, 31.5), 'a building must block its footprint');
  must(!open(30, -26.5) && open(33, -30), 'a turned building must block its turned footprint');
  t.kill('house');
  t.sim.tick(3);
  must(open(-30, 30), 'a fallen building must stop blocking');
});

// ---- Sight

check('S1', 'a side sees round its own units and buildings', async (m) => {
  const s = await stage(m, 'range', 12);
  const sees = (team: string, x: number, z: number): boolean => m.sees(s.world, team, x, z);
  must(sees('blue', 0, 7) && !sees('blue', 0, 12), 'a unit with sight 9 must see 7 m away and not 12');
  must(!sees('red', 0, 0) && sees('red', 30, 30), 'each side must see for itself');
  must(sees('red', -30, 22) && !sees('red', -30, 17), 'a building with sight 10 must see 8 m away and not 13');
  must(sees('blue', 500, 0), 'outside the map everything counts as seen');
  s.put('b', 20, 0);
  s.sim.tick(12);
  must(sees('blue', 20, 5) && !sees('blue', 0, 0), 'what a side sees must follow its units within fog-every');
  s.kill('b');
  s.sim.tick(12);
  must(!sees('blue', 20, 5), 'the dead must see nothing');
});

check('S2', 'what a side has seen stays explored', async (m) => {
  const s = await stage(m, 'range', 12);
  must(!m.explored(s.world, 'blue', 20, 5), 'ground nobody has seen must not be explored');
  s.put('b', 20, 0);
  s.sim.tick(12);
  s.put('b', 0, 0);
  s.sim.tick(12);
  must(m.explored(s.world, 'blue', 20, 5) && !m.sees(s.world, 'blue', 20, 5), 'ground seen before must be explored and no longer seen');
  must(!m.explored(s.world, 'red', 20, 5), 'each side must explore for itself');
});

// ---- Winning

check('M1', 'a side loses with its last building, or with everything', async (m) => {
  const s = await stage(m, 'match');
  const lost = s.heard(SideDefeated);
  const told = (): string => lost.map((x) => x.data.side).join(' ');
  s.world.get(s.named('blue'), m.Side)!['lose'] = 'buildings';
  s.kill('hall-red');
  s.sim.tick(3);
  must(told() === '' && !m.defeated(s.world, 'red'), 'a side with lose="everything" must live on with units');
  for (const n of ['w0', 'w1', 'w2', 's0', 's1']) s.kill(`${n}-red`);
  s.sim.tick(3);
  must(told() === 'red' && m.defeated(s.world, 'red'), 'it must be defeated with its last unit and building');
  s.kill('hall-blue');
  s.sim.tick(30);
  must(told() === 'red blue', 'a side with lose="buildings" must be defeated with its last building, and each side once');
});

check('M2', 'the match ends once, when one side is left', async (m) => {
  const s = await stage(m, 'range');
  const over = s.heard(MatchOver);
  s.sim.tick(5);
  must(!m.match(s.world).over && m.match(s.world).winner === '', 'match() must not be over while two sides stand');
  s.kill('foe');
  s.kill('house');
  s.kill('long');
  s.sim.tick(3);
  must(over.length === 1 && over[0]!.data.winner === 'blue', 'one match-over with the side that is left');
  must(m.match(s.world).over && m.match(s.world).winner === 'blue', 'match() must name the winner');
  s.sim.tick(60);
  must(over.length === 1, 'match-over must be told once');
});

check('M3', 'a newly loaded level starts afresh', async (m) => {
  const s = await stage(m, 'field', 12);
  s.kill('foe');
  s.sim.tick(5);
  must(m.match(s.world).over, 'the match must be over once red has nothing');
  loadLevel(s.world, 'range');
  s.sim.tick(12);
  must(!m.match(s.world).over && m.match(s.world).winner === '', 'a new level must start a new match');
  must(!m.explored(s.world, 'blue', 8, -11), 'a new level must start unexplored');
});

// ---- The same game every time

/** Two scripted players, and the match they play. */
const bots = (m: StrategySim): StrategyBot[] => [new StrategyBot(m, { player: 0, army: 3 }), new StrategyBot(m, { player: 1, army: 4 })];

/** Plays on until `tick`, and says how it stands. */
function play(s: Stage, players: readonly StrategyBot[], tick: number): string {
  while (s.world.tick < tick) {
    players.forEach((b, player) => b.step(s.world, (type, data) => s.sim.send(type, data as never, { player })));
    s.sim.tick();
  }
  return s.sim.hash();
}

check('R1', 'the same seed and commands give the same state', async (m) => {
  const a = await stage(m, 'match'), b = await stage(m, 'match');
  const botsA = bots(m), botsB = bots(m);
  // Side by side, so that state kept outside the world shows.
  for (let t = 200; t <= 2000; t += 200) must(play(a, botsA, t) === play(b, botsB, t), `two runs of the same match differ by tick ${t}`);
  const c = await stage(m, 'match', 0);
  c.sim.replay(a.sim.recording());
  c.sim.tick(2000);
  must(c.sim.hash() === a.sim.hash(), 'replaying the recording must end in the same state');
});

check('R2', 'a game saved in the middle of a match goes on the same', async (m) => {
  const whole = await stage(m, 'match');
  const end = play(whole, bots(m), 1800);
  // Moments when loads are carried, sites are up, units are in training and shots are cooling down.
  for (const half of [140, 420, 1100, 1310]) {
    const s = await stage(m, 'match');
    play(s, bots(m), half);
    const r = await stage(m, 'match');
    r.sim.restore(s.sim.snapshot());
    must(r.sim.hash() === s.sim.hash(), `a save from tick ${half} must restore to the same state`);
    must(play(r, bots(m), 1800) === end, `a game restored at tick ${half} must go on as if it had not been saved: some state is not in the save`);
  }
});

check('R3', 'nothing depends on the browser\'s own maths, clock or random numbers', async (m) => {
  const plain = play(await stage(m, 'match'), bots(m), 1800);
  const s = await stage(m, 'match');
  const other = roundMathsDifferently(() => play(s, bots(m), 1800));
  must(other === plain, 'the match changed when Math.sin and its like rounded differently: use sameSin and the others in display-engine/core');
});

// ---- The whole

check('W1', 'the scripted player gathers, builds, trains and takes an outpost', async (m) => {
  const s = await stage(m, 'outpost');
  const b = new StrategyBot(m, { army: 4 });
  while (!m.match(s.world).over && s.world.tick < 5 * 60 * TICKS) play(s, [b], s.world.tick + 1);
  must(m.match(s.world).winner === 'blue', `the scripted player must win within five minutes: ${JSON.stringify({ ...m.match(s.world), ...b.counts })}`);
  must(b.counts.gathers >= 3 && b.counts.builds >= 1 && b.counts.trains >= 4 && b.counts.attacks >= 1, `it must gather, build, train and attack: ${JSON.stringify(b.counts)}`);
  must(!s.stands('outpost') || !alive(s.world, s.named('outpost')), 'the outpost must be gone');
});
