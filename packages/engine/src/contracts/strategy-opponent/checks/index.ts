// display-engine/contracts/strategy-opponent/checks: the tests of a computer opponent for strategy games
// (docs/design/E29-strategy-contract.md). They see it, and the strategy module it plays on, only through their contracts.
// The module should pass the strategy contract's own checks first.
//
//   for (const c of strategyOpponentChecks) it(`${c.rule} ${c.name}`, () => c.run(opponent), 60_000);
//
// Each check names the rule it tests, as numbered in contracts/strategy-opponent/SKILL.md.

import { Transform, type Entity } from '../../../core/index.ts';
import { contentOf } from '../../../content/index.ts';
import { alive, Team } from '../../../kit-common/sim/index.ts';
import { must, roundMathsDifferently, type ContractCheck } from '../../checking.ts';
import { level, put, stage, TICKS, type Stage } from '../../strategy/checks/stage.ts';
import { Deposited, RtsOrdered, RtsTypeKind, SitePlaced, Trained } from '../../strategy/sim/names.ts';
import { type StrategyOpponent } from '../sim/names.ts';

const checks: ContractCheck<StrategyOpponent>[] = [];
const check = (rule: string, name: string, run: (opponent: StrategyOpponent) => Promise<void>): void => {
  checks.push({ rule, name, run });
};

/** Every check of the contract, in the order of its rules. */
export const strategyOpponentChecks: readonly ContractCheck<StrategyOpponent>[] = checks;

const RECORDS = `
rts-ai "normal" think=1 workers=4 attack-at=5 regroup=2 defend=14 {
    build "barracks" count=1 workers=3
    build "barracks" count=2 workers=4
    train "soldier"
    train "archer"
}
rts-ai "slow" think=3 workers=4 attack-at=5 regroup=2 defend=14 {
    build "barracks" count=1 workers=2
    train "soldier"
}
rts-ai "army" think=1 workers=0 attack-at=4 regroup=2 defend=12
`;

/** A side that the computer plays, or that nobody does with no record. */
const side = (team: 'blue' | 'red', ai = '', stock = 500, lose = 'everything'): string => `
    spawn "${team}" name="${team}" {
        rts-side "${team}"${ai === '' ? '' : ` ai="${ai}"`} limit=20 lose="${lose}" {
            stock "crystal" ${stock}
        }
    }`;
const soldiers = (n: number, x: number, z: number, team: string): string[] =>
  Array.from({ length: n }, (_, i) => put('soldier', `s${i}`, x + (i % 3) * 1.5, z + Math.floor(i / 3) * 1.5, team));

const LEVELS = RECORDS + [
  // Red, the computer, has a hall, two workers and a field. Blue has the same and nobody to play it.
  level('base', side('blue'), side('red', 'normal'), put('hall', 'hall', 20, 20, 'red'), put('field', 'n1', 28, 14),
    put('worker', 'w0', 15, 20, 'red'), put('worker', 'w1', 15, 22, 'red'),
    put('hall', 'house', -20, -20, 'blue'), put('field', 'n2', -28, -14), put('worker', 'b0', -15, -20, 'blue')),
  // The same start with no money, so that gathering is all there is to do.
  level('poor', side('blue'), side('red', 'normal', 0), put('hall', 'hall', 20, 20, 'red'), put('field', 'n1', 28, 14),
    put('worker', 'w0', 15, 20, 'red'), put('worker', 'w1', 15, 22, 'red'), put('post', 'foe', -30, -30, 'blue')),
  // The same start with money to spare.
  level('rich', side('blue'), side('red', 'normal', 5000), put('hall', 'hall', 20, 20, 'red'), put('field', 'n1', 28, 14),
    put('worker', 'w0', 15, 20, 'red'), put('worker', 'w1', 15, 22, 'red'), put('post', 'foe', -30, -30, 'blue')),
  level('slow', side('blue'), side('red', 'slow'), put('hall', 'hall', 20, 20, 'red'), put('field', 'n1', 28, 14),
    put('worker', 'w0', 15, 20, 'red'), put('worker', 'w1', 15, 22, 'red'), put('post', 'foe', -30, -30, 'blue')),
  level('fragile', side('blue'), side('red', 'normal', 500, 'buildings'), put('hall', 'hall', 20, 20, 'red'), put('field', 'n1', 28, 14),
    put('worker', 'w0', 15, 20, 'red'), put('worker', 'w1', 15, 22, 'red'), put('post', 'foe', -30, -30, 'blue')),
  // Red has an army and no money. Blue has a hall far away, and one unit that can be moved about.
  ...[3, 4].map((n) => level(`army-${n}`, side('blue'), side('red', 'army', 0), put('hall', 'hall', 24, 24, 'red'),
    ...soldiers(n, 18, 18, 'red'), put('hall', 'house', -24, -24, 'blue'), put('post', 'foe', 30, -30, 'blue'))),
  // Two computers with the same start.
  level('rivals', ...(['blue', 'red'] as const).flatMap((team, k) => {
    const s = k === 0 ? -1 : 1;
    return [side(team, 'normal'), put('hall', `hall-${team}`, s * 24, s * 24, team), put('field', `field-${team}`, s * 30, s * 16),
      ...[0, 1, 2].map((i) => put('worker', `w${i}-${team}`, s * (19 - i * 1.5), s * 26, team))];
  })),
  // The computer against an outpost that only defends itself.
  level('raid', side('blue', 'normal'), side('red'), put('hall', 'hall', -24, -24, 'blue'), put('field', 'n1', -30, -16),
    ...[0, 1, 2].map((i) => put('worker', `w${i}`, -19 + i * 1.5, -26, 'blue')), put('barracks', 'outpost', 24, 24, 'red'),
    put('soldier', 'g1', 20, 20, 'red'), put('soldier', 'g2', 22, 18, 'red')),
].join('');

const world = (o: StrategyOpponent, name: string, settle = 0): Promise<Stage> => stage(o.strategy, name, settle, [o.plugin], LEVELS);

/** The living entities of a team that have a component. */
const ofTeam = (s: Stage, team: string, component: StrategyOpponent['strategy']['Unit']): Entity[] =>
  s.world.query(component, Transform).entities().filter((e) => alive(s.world, e) && s.world.get(e, Team)?.name === team);
const barracks = (s: Stage, team: string): Entity[] =>
  ofTeam(s, team, s.module.Building).filter((e) => s.world.get(e, s.module.Building)!['type'] === 'barracks');
const costOf = (s: Stage, type: string): number =>
  contentOf(s.world).content.get(RtsTypeKind, type).costs.reduce((sum, c) => sum + c.amount, 0);

// ---- Names

check('N1', 'the plugin is an opponent for its module', async (o) => {
  for (const [half, plugin] of [['content', o.content], ['plugin', o.plugin]] as const) {
    must(plugin.name === 'strategy-opponent', `${half} must be named "strategy-opponent", not "${plugin.name}"`);
    for (const c of o.plugin.components ?? []) must(plugin.components?.includes(c) === true, `${half} must list the component ${c.name}`);
    must(!(plugin.kinds ?? []).some((k) => k.name === 'rts-ai'), `${half} must leave the rts-ai record to the strategy module`);
  }
  must((o.content.systems ?? []).length === 0, 'content must have no systems');
  must((o.plugin.systems ?? []).length > 0, 'plugin must have systems');
  must(o.plugin.requires?.includes('kit-rts') === true, 'plugin must require "kit-rts"');
});

// ---- What it plays

check('P1', 'plays the sides with an ai record, and leaves the others alone', async (o) => {
  const s = await world(o, 'base');
  const orders = s.heard(RtsOrdered);
  s.sim.tick(5 * TICKS);
  must(orders.some((x) => x.data.side === 'red'), 'a side with an ai record must be played');
  must(!orders.some((x) => x.data.side === 'blue') && s.unit('b0').orders === 0 && s.stock('blue') === 500, 'a side with no ai record must be left alone');
});

check('P2', 'a defeated side is not played', async (o) => {
  const s = await world(o, 'fragile', 3 * TICKS);
  s.kill('hall');
  for (const e of barracks(s, 'red')) s.world.despawn(e);
  s.sim.tick(5);
  must(s.module.defeated(s.world, 'red'), 'the checks need red defeated here');
  const orders = s.heard(RtsOrdered);
  s.module.order(s.world, 'red', [s.named('w0'), s.named('w1')], { order: 'stop' });
  s.sim.tick(5 * TICKS);
  must(orders.length <= 1, 'a defeated side must be given no more orders');
});

check('P3', 'decides every think seconds and no more often', async (o) => {
  const s = await world(o, 'slow');
  const orders = s.heard(RtsOrdered), sites = s.heard(SitePlaced);
  s.sim.tick(60 * TICKS);
  const times = [...new Set([...orders, ...sites].map((x) => x.tick))].sort((a, b) => a - b);
  must(times.length >= 3, `it must act more than twice in a minute: ${times.join(' ')}`);
  for (let i = 1; i < times.length; i++) {
    must(times[i]! - times[i - 1]! >= 3 * TICKS - 2, `with think=3 it must not act at ticks ${times[i - 1]} and ${times[i]}`);
  }
});

check('P4', 'pays for everything it makes', async (o) => {
  const s = await world(o, 'base');
  const made = s.heard(Trained), sites = s.heard(SitePlaced), brought = s.heard(Deposited);
  for (let t = 0; t < 90; t++) {
    s.sim.tick(TICKS);
    let owed = 500;
    for (const b of brought) if (b.data.side === 'red') owed += b.data.amount;
    for (const x of [...made, ...sites]) if (x.data.side === 'red') owed -= costOf(s, x.data.type);
    for (const e of ofTeam(s, 'red', s.module.Building)) for (const type of s.building(e).queue) owed -= costOf(s, type);
    must(Math.abs(s.stock('red') - owed) < 1e-3 && s.stock('red') >= 0, `what it has must be what it started with and gathered, less what it bought: ${owed.toFixed(1)}, not ${s.stock('red').toFixed(1)}`);
    must(s.module.limit(s.world, 'red').used <= 20, 'it must keep to its unit limit');
  }
  must(made.length >= 3 && sites.length >= 1, 'it must train and build in a minute and a half');
});

// ---- Its economy

check('E1', 'sends idle gatherers to work', async (o) => {
  const s = await world(o, 'poor');
  s.sim.tick(2 * TICKS);
  for (const n of ['w0', 'w1']) must(s.unit(n).order === 'gather', `worker ${n} must gather within 2 seconds`);
  s.module.order(s.world, 'red', [s.named('w0')], { order: 'stop' });
  s.sim.tick(2 * TICKS);
  must(s.unit('w0').order === 'gather', 'a worker that falls idle must be sent to work again');
});

check('E2', 'trains workers until it has enough', async (o) => {
  const s = await world(o, 'rich');
  const workers = (): number => ofTeam(s, 'red', s.module.Gatherer).length;
  s.until(() => workers() === 4, 60 * TICKS, 'it must train the four workers its record wants');
  s.sim.tick(20 * TICKS);
  must(workers() === 4, `it must stop at four workers, not ${workers()}`);
  s.kill('w1');
  s.until(() => workers() === 4, 30 * TICKS, 'it must replace a worker it lost');
});

check('E3', 'builds what its record lists, once it has the workers, and no more', async (o) => {
  const s = await world(o, 'base');
  let early = false;
  s.until(() => {
    if (barracks(s, 'red').length > 0 && ofTeam(s, 'red', s.module.Gatherer).length < 3) early = true;
    return barracks(s, 'red').length > 0;
  }, 60 * TICKS, 'it must build a barracks');
  must(!early, 'it must not build before it has the workers that the line asks for');
  s.until(() => barracks(s, 'red').filter((e) => s.building(e).done).length === 2, 120 * TICKS, 'it must finish the second barracks');
  s.sim.tick(20 * TICKS);
  must(barracks(s, 'red').length === 2, `it must stop at the count of its lines: 2 barracks, not ${barracks(s, 'red').length}`);
});

check('E4', 'a site that lost its builder gets another', async (o) => {
  const s = await world(o, 'base');
  s.until(() => barracks(s, 'red').some((e) => s.building(e).progress > 0), 90 * TICKS, 'it must start a barracks');
  const site = barracks(s, 'red')[0]!;
  must(!s.building(site).done, 'the checks need the site unfinished here');
  const builder = ofTeam(s, 'red', s.module.Builder).find((e) => s.module.unit(s.world, e)!.order === 'build')!;
  s.world.despawn(builder);
  s.until(() => s.building(site).done, 40 * TICKS, 'the site must be finished by another worker');
});

check('E5', 'keeps training its fighters, each type in turn', async (o) => {
  const s = await world(o, 'base');
  const trained = s.heard(Trained);
  const fighters = (): string[] => trained.filter((t) => t.data.side === 'red' && t.data.type !== 'worker').map((t) => t.data.type);
  s.until(() => fighters().length >= 4, 150 * TICKS, 'it must train four fighters');
  const n = (type: string): number => fighters().filter((t) => t === type).length;
  must(Math.abs(n('soldier') - n('archer')) <= 1, `it must take turns between the types of its record: ${fighters().join(' ')}`);
});

// ---- Its army

/** Metres from an entity to a point. */
const from = (s: Stage, e: Entity, x: number, z: number): number => {
  const p = s.world.get(e, Transform)!.position;
  return Math.hypot(p.x - x, p.z - z);
};

check('A1', 'waiting fighters meet an enemy unit near one of its buildings', async (o) => {
  const s = await world(o, 'army-3', 3 * TICKS);
  const army = [0, 1, 2].map((i) => s.named(`s${i}`));
  must(army.every((e) => s.module.unit(s.world, e)!.orders === 0), 'fewer than attack-at must wait while no enemy is near');
  // Out of the soldiers' own sight, 11 m from the hall. Blue has a building too, which must not hide the unit.
  s.put('foe', 24, 35);
  s.put('s0', 14, 14); s.put('s1', 15.5, 14); s.put('s2', 14, 15.5);
  s.until(() => army.some((e) => s.module.unit(s.world, e)!.doing === 'fire'), 20 * TICKS, 'its waiting fighters must go for an enemy within defend of its hall');
  const t = await world(o, 'army-3', 2);
  t.put('foe', 5, 24);
  t.sim.tick(5 * TICKS);
  must([0, 1, 2].every((i) => t.unit(`s${i}`).orders === 0), 'an enemy farther than defend from its buildings must not draw them');
});

check('A2', 'attacks the nearest enemy building once enough fighters wait', async (o) => {
  const few = await world(o, 'army-3');
  few.sim.tick(20 * TICKS);
  must([0, 1, 2].every((i) => from(few, few.named(`s${i}`), 20, 20) < 6), 'fewer fighters than attack-at must stay at home');
  const s = await world(o, 'army-4');
  const army = [0, 1, 2, 3].map((i) => s.named(`s${i}`));
  s.sim.tick(3 * TICKS);
  must(army.every((e) => s.module.unit(s.world, e)!.order === 'attack-move'), 'all the waiting fighters must be sent together once there are enough');
  s.until(() => army.some((e) => s.module.unit(s.world, e)!.target === s.named('house')), 60 * TICKS, 'they must reach the enemy\'s building and fight it');
});

check('A3', 'an attack with too few left goes home and waits', async (o) => {
  const s = await world(o, 'army-4');
  s.until(() => from(s, s.named('s0'), 0, 0) < 8, 40 * TICKS, 'the attack must be on its way');
  for (const n of ['s1', 's2', 's3']) s.kill(n);
  s.until(() => from(s, s.named('s0'), 24, 24) < 8, 40 * TICKS, 'the last fighter, fewer than regroup, must go home');
  s.sim.tick(10 * TICKS);
  must(from(s, s.named('s0'), 24, 24) < 9, 'it must wait there until there are enough again');
});

// ---- The same game every time

/** Plays on until `tick`, and says how it stands. */
function play(s: Stage, tick: number): string {
  s.sim.tick(tick - s.world.tick);
  return s.sim.hash();
}

check('R1', 'the same seed gives the same state', async (o) => {
  const a = await world(o, 'rivals'), b = await world(o, 'rivals');
  // Side by side, so that state kept outside the world shows.
  for (let t = 300; t <= 2400; t += 300) must(play(a, t) === play(b, t), `two runs of the same match differ by tick ${t}`);
});

check('R2', 'a game saved in the middle of a match goes on the same', async (o) => {
  const end = play(await world(o, 'rivals'), 2400);
  for (const half of [47, 610, 1405, 2015]) {
    const s = await world(o, 'rivals');
    play(s, half);
    const r = await world(o, 'rivals');
    r.sim.restore(s.sim.snapshot());
    must(play(r, 2400) === end, `a game restored at tick ${half} must go on as if it had not been saved: some state is not in the save`);
  }
});

check('R3', 'nothing depends on the browser\'s own maths, clock or random numbers', async (o) => {
  const plain = play(await world(o, 'rivals'), 2400);
  const s = await world(o, 'rivals');
  must(roundMathsDifferently(() => play(s, 2400)) === plain, 'the match changed when Math.sin and its like rounded differently: use sameSin and the others in display-engine/core');
});

// ---- The whole

check('W1', 'takes an outpost, and two of them play a match to its end', async (o) => {
  const s = await world(o, 'raid');
  while (!s.module.match(s.world).over && s.world.tick < 8 * 60 * TICKS) s.sim.tick(TICKS);
  must(s.module.match(s.world).winner === 'blue', 'it must beat an outpost that only defends itself within eight minutes');
  const t = await world(o, 'rivals');
  while (!t.module.match(t.world).over && t.world.tick < 20 * 60 * TICKS) t.sim.tick(TICKS);
  must(t.module.match(t.world).over, 'a match between two of them must end within twenty minutes');
});
