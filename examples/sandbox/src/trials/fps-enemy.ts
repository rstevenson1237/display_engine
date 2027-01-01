// Written from the contract's text alone, as its trial (docs/design/E33-first-person-modules.md section 7). No game uses it.
// The enemy module of the fps-enemy contract: enemies that see, hear, hunt and attack with the weapon they hold.
// One system runs every enemy once a tick: drop a lost target, take a new one, then walk to it or attack it.

import { Matrix4, Vector3 } from 'three';
import { Brain, Heard, Noticeable, Sight, makeNoise } from 'display-engine/ai';
import { FPS_ENEMY_FIELDS, type FpsEnemySim } from 'display-engine/contracts/fps-enemy/sim';
import {
  Transform, defineComponent, defineSystem, rotateAxisAngle, sameAtan2, setYaw, t, worldTransform,
  type DataOf, type Entity, type Plugin, type World,
} from 'display-engine/core';
import { Armed, Damaged, alive, fireWeapon, hostile, weaponOf } from 'display-engine/kit-common/sim';
import { NavAgent, setGoal, stopAgent } from 'display-engine/nav';

// What the contract itself fixes (E2, E7). A game cannot set these.
const SHARE_OF_WEAPON_RANGE = 0.9;
const KEEP_ATTACKING = 1.25;
const EYE_WITHOUT_NOTICEABLE = 1;

const FIELDS = {
  ...FPS_ENEMY_FIELDS,
  /** What it hunts, or 0 while it stands. */
  target: t.entity().state(),
  /** The tick it last saw its target, or learned of it. */
  lastSeen: t.int(0).state(),
  /** The first tick it may set a new path. */
  nextPath: t.int(0).state(),
  attacking: t.bool(false).state(),
  /** This module sent the agent walking. */
  walking: t.bool(false).state(),
  /** The agent's own `arrive`, put back when the hunt ends. */
  arrive: t.num(0).state(),
};

const Enemy = defineComponent('FpsEnemy', FIELDS);
type EnemyData = DataOf<typeof FIELDS>;

const matrix = new Matrix4();
/** Where an entity stands in the world. */
function placeOf(world: World, e: Entity, out: Vector3): Vector3 {
  return out.setFromMatrixPosition(worldTransform(world, e, matrix));
}

const isEnemy = (world: World, e: Entity): boolean => world.get(e, Brain)?.machine === 'fps-enemy' && world.has(e, Enemy);
const huntable = (world: World, e: Entity, target: Entity): boolean => alive(world, target) && hostile(world, e, target);
const sees = (world: World, e: Entity, target: Entity): boolean => world.get(e, Sight)?.seen.includes(target) ?? false;

function halt(world: World, e: Entity, enemy: EnemyData): void {
  if (!enemy.walking) return;
  enemy.walking = false;
  const agent = world.get(e, NavAgent);
  if (!agent) return;
  stopAgent(world, e);
  agent.arrive = enemy.arrive;
}

function endHunt(world: World, e: Entity, enemy: EnemyData): void {
  halt(world, e, enemy);
  enemy.target = 0;
  enemy.attacking = false;
}

/** Turns an enemy to a target it has just learned of. */
function follow(world: World, enemy: EnemyData, target: Entity): void {
  enemy.target = target;
  enemy.lastSeen = world.tick;
  enemy.attacking = false;
}

const here = new Vector3();
const there = new Vector3();

/** Starts a hunt, and calls the idle enemies of its team that stand near. Those do not call others in turn. */
function startHunt(world: World, e: Entity, enemy: EnemyData, target: Entity): void {
  follow(world, enemy, target);
  enemy.nextPath = world.tick;
  placeOf(world, e, here);
  for (const friend of world.query(Enemy)) {
    const mind = world.get(friend, Enemy)!;
    if (friend === e || mind.target !== 0 || !isEnemy(world, friend) || !alive(world, friend)) continue;
    if (hostile(world, e, friend) || placeOf(world, friend, there).distanceTo(here) > enemy.alert) continue;
    follow(world, mind, target);
    mind.nextPath = world.tick;
  }
}

/** The nearest living hostile in sight, or 0. */
function nearestSeen(world: World, e: Entity): Entity {
  let best: Entity = 0;
  let bestDistance = Infinity;
  placeOf(world, e, here);
  for (const other of world.get(e, Sight)?.seen ?? []) {
    if (!huntable(world, e, other)) continue;
    const distance = placeOf(world, other, there).distanceTo(here);
    if (distance >= bestDistance) continue;
    best = other;
    bestDistance = distance;
  }
  return best;
}

/** Walks towards the target with a new path at most every `repath` seconds. */
function chase(world: World, e: Entity, enemy: EnemyData, goal: Vector3): void {
  const agent = world.get(e, NavAgent);
  if (!agent || world.tick < enemy.nextPath) return;
  if (!enemy.walking) {
    enemy.walking = true;
    enemy.arrive = agent.arrive;
    // `arrive` is a straight line, through walls: a long one would stop it where it cannot see or reach the target.
    agent.arrive = Math.min(agent.arrive, agent.radius);
  }
  setGoal(world, e, goal);
  enemy.nextPath = world.tick + Math.max(1, Math.ceil(enemy.repath / world.dt));
}

const from = new Vector3();
const aim = new Vector3();
const side = new Vector3();

function shoot(world: World, e: Entity, enemy: EnemyData, target: Entity): void {
  const weapon = weaponOf(world, e);
  if (!weapon) return;
  const loudness = weapon.loudness;
  placeOf(world, e, from).y += world.get(e, Armed)!.eye;
  placeOf(world, target, aim).y += world.get(target, Noticeable)?.eye ?? EYE_WITHOUT_NOTICEABLE;
  aim.sub(from);
  if (aim.lengthSq() === 0) return;
  aim.normalize();
  // Tilt the line about an axis square to it, in any direction round it.
  side.set(aim.z, 0, -aim.x);
  if (side.lengthSq() === 0) side.set(1, 0, 0);
  side.normalize();
  rotateAxisAngle(side, aim, world.random() * 2 * Math.PI);
  rotateAxisAngle(aim, side, world.random() * enemy.aimError);
  if (fireWeapon(world, e, from, aim) && loudness > 0) makeNoise(world, placeOf(world, e, here), loudness, e);
}

/** One tick of a hunt: face the target, then attack it or come closer. */
function hunt(world: World, e: Entity, enemy: EnemyData): void {
  const target = enemy.target;
  placeOf(world, e, here);
  placeOf(world, target, there);
  const distance = here.distanceTo(there);
  const dx = there.x - here.x;
  const dz = there.z - here.z;
  if (dx !== 0 || dz !== 0) setYaw(world.get(e, Transform)!.rotation, sameAtan2(dx, dz));

  const reach = weaponOf(world, e)?.range ?? 0;
  const start = enemy.attackRange || reach * SHARE_OF_WEAPON_RANGE;
  // Once it attacks it goes on a little farther out, but not where its weapon cannot reach.
  const keep = Math.max(start, Math.min(start * KEEP_ATTACKING, reach));
  enemy.attacking = sees(world, e, target) && distance <= (enemy.attacking ? keep : start);
  if (enemy.attacking) {
    halt(world, e, enemy);
    shoot(world, e, enemy, target);
  } else chase(world, e, enemy, there);
}

const enemiesSystem = defineSystem({
  name: 'fps-enemies',
  stage: 'step',
  run(world) {
    for (const e of world.query(Brain)) {
      if (world.get(e, Brain)!.machine === 'fps-enemy' && !world.has(e, Enemy)) world.add(e, Enemy);
    }

    for (const e of world.query(Enemy)) {
      const enemy = world.get(e, Enemy)!;
      if (!isEnemy(world, e)) continue;
      if (!alive(world, e)) {
        endHunt(world, e, enemy);
        continue;
      }
      if (enemy.target === 0) continue;
      if (!huntable(world, e, enemy.target)) endHunt(world, e, enemy);
      else if (sees(world, e, enemy.target)) enemy.lastSeen = world.tick;
      else if (world.tick - enemy.lastSeen >= enemy.giveUp / world.dt) endHunt(world, e, enemy);
    }

    // What hurt it comes first, then what it sees, then what it hears.
    for (const { entity: e, source } of world.events(Damaged)) {
      if (!isEnemy(world, e) || !alive(world, e) || !huntable(world, e, source)) continue;
      const enemy = world.get(e, Enemy)!;
      if (enemy.target === 0) startHunt(world, e, enemy, source);
      else if (!sees(world, e, enemy.target)) follow(world, enemy, source);
    }
    for (const e of world.query(Enemy)) {
      const enemy = world.get(e, Enemy)!;
      if (enemy.target !== 0 || !isEnemy(world, e) || !alive(world, e)) continue;
      const target = nearestSeen(world, e);
      if (target !== 0) startHunt(world, e, enemy, target);
    }
    for (const { entity: e, source } of world.events(Heard)) {
      if (!isEnemy(world, e) || !alive(world, e) || !huntable(world, e, source)) continue;
      const enemy = world.get(e, Enemy)!;
      if (enemy.target === 0) startHunt(world, e, enemy, source);
    }

    for (const e of world.query(Enemy)) {
      const enemy = world.get(e, Enemy)!;
      if (enemy.target !== 0 && isEnemy(world, e) && alive(world, e) && alive(world, enemy.target)) hunt(world, e, enemy);
    }
  },
});

const content: Plugin = { name: 'fps-enemy', requires: ['kit-common', 'nav', 'ai'], components: [Enemy] };
const plugin: Plugin = { ...content, systems: [enemiesSystem] };

export const fpsEnemy: FpsEnemySim = { content, plugin, Enemy };
