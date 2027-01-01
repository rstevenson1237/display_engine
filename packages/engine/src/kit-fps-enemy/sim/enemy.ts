// Enemy behaviour (docs/design/E11-first-person-kit.md section 3.2): one state machine, `fps-enemy`, run by E10's
// `defineMachine`. Enemies stand until they see a hostile, hear one or are hurt; chase it on their nav agent; attack it
// with `fireWeapon` from within range; and go back to standing when it dies or stays out of sight. Numbers are in KDL.

import { Vector3 } from 'three';
import {
  defineComponent, defineSystem, rotateAxisAngle, sameAtan2, setYaw, t, Transform, type Entity, type World,
} from '../../core/index.ts';
import { NavAgent, setGoal, stopAgent } from '../../nav/index.ts';
import { defineMachine, Hearing, makeNoise, Noticeable, Sight, type MachineContext } from '../../ai/index.ts';
import { alive, Armed, Damaged, fireWeapon, Health, hostile, Shot, Team, weaponOf } from '../../kit-common/sim/index.ts';
import { FPS_ENEMY_FIELDS } from '../../contracts/fps-enemy/sim/names.ts';

/** An enemy's tuning and its memory of what it is after. */
export const FpsEnemy = defineComponent('FpsEnemy', {
  ...FPS_ENEMY_FIELDS,
  target: t.entity(),
  provoked: t.bool(false).state(),
  unseen: t.num(0).state(),
  retarget: t.num(0).state(),
  heardTick: t.int(-1).state(),
});

const UP = new Vector3(0, 1, 0);
const from = new Vector3();
const to = new Vector3();
const dir = new Vector3();
const side = new Vector3();

const enemy = (c: MachineContext) => c.world.get(c.entity, FpsEnemy)!;
const isDead = (c: MachineContext): boolean => c.world.get(c.entity, Health)?.dead === true;

/** The metres within which this enemy attacks. */
export function attackRange(world: World, e: Entity): number {
  const en = world.get(e, FpsEnemy)!;
  if (en.attackRange > 0) return en.attackRange;
  return (weaponOf(world, e)?.range ?? 2) * 0.9;
}

/** The first living hostile the enemy sees, or 0. */
function seenHostile(world: World, e: Entity): Entity {
  for (const s of world.get(e, Sight)?.seen ?? []) if (alive(world, s) && hostile(world, e, s)) return s;
  return 0;
}

const sees = (world: World, e: Entity, target: Entity): boolean => world.get(e, Sight)?.seen.includes(target) ?? false;

function distance(world: World, a: Entity, b: Entity): number {
  const pa = world.get(a, Transform)?.position, pb = world.get(b, Transform)?.position;
  return pa === undefined || pb === undefined ? Infinity : pa.distanceTo(pb);
}

/** Starts a chase of `target` by every idle enemy of the same team within `alert` metres. */
function alertOthers(world: World, e: Entity, target: Entity): void {
  const en = world.get(e, FpsEnemy)!;
  const team = world.get(e, Team)?.name ?? '';
  for (const other of world.query(FpsEnemy)) {
    if (other === e || (world.get(other, Team)?.name ?? '') !== team || !alive(world, other)) continue;
    const o = world.get(other, FpsEnemy)!;
    if (o.provoked || o.target !== 0 || distance(world, e, other) > en.alert) continue;
    o.target = target;
    o.provoked = true;
  }
}

export const fpsEnemyMachine = defineMachine('fps-enemy', {
  initial: 'idle',
  after: ['fps-enemy-alarm'],
  states: {
    idle: {
      enter(c) {
        const en = enemy(c);
        en.target = 0;
        en.provoked = false;
        if (c.world.get(c.entity, NavAgent) !== undefined) stopAgent(c.world, c.entity);
      },
      tick(c) {
        if (isDead(c)) return 'dead';
        const en = enemy(c);
        const w = c.world;
        const seen = seenHostile(w, c.entity);
        if (seen !== 0) { en.target = seen; return 'chase'; }
        const h = w.get(c.entity, Hearing);
        if (h !== undefined && h.heardTick > en.heardTick) {
          en.heardTick = h.heardTick;
          if (alive(w, h.heard) && hostile(w, c.entity, h.heard)) { en.target = h.heard; return 'chase'; }
        }
        if (en.provoked && alive(w, en.target)) return 'chase';
        en.provoked = false;
        en.target = 0;
        return undefined;
      },
    },
    chase: {
      enter(c) {
        const en = enemy(c);
        en.unseen = 0;
        en.retarget = 0;
        alertOthers(c.world, c.entity, en.target);
      },
      tick(c) {
        if (isDead(c)) return 'dead';
        const en = enemy(c);
        const w = c.world;
        if (!alive(w, en.target)) return 'idle';
        const seen = sees(w, c.entity, en.target);
        en.unseen = seen ? 0 : en.unseen + c.dt;
        if (en.unseen >= en.giveUp) return 'idle';
        const range = attackRange(w, c.entity);
        if (seen && distance(w, c.entity, en.target) <= range) return 'attack';
        en.retarget -= c.dt;
        if (en.retarget <= 1e-9 && w.get(c.entity, NavAgent) !== undefined) {
          en.retarget = en.repath;
          // Out of sight, being near is not enough: it comes until it sees its target.
          w.get(c.entity, NavAgent)!.arrive = seen ? Math.max(0.3, range * 0.6) : 0.3;
          setGoal(w, c.entity, w.get(en.target, Transform)!.position);
        }
        return undefined;
      },
    },
    attack: {
      enter(c) {
        if (c.world.get(c.entity, NavAgent) !== undefined) stopAgent(c.world, c.entity);
      },
      tick(c) {
        if (isDead(c)) return 'dead';
        const en = enemy(c);
        const w = c.world;
        if (!alive(w, en.target)) return 'idle';
        if (!sees(w, c.entity, en.target) || distance(w, c.entity, en.target) > attackRange(w, c.entity) * 1.25) {
          return 'chase';
        }
        const self = w.get(c.entity, Transform)!;
        const other = w.get(en.target, Transform)!;
        setYaw(self.rotation, sameAtan2(other.position.x - self.position.x,
          other.position.z - self.position.z));
        from.copy(self.position).setY(self.position.y + (w.get(c.entity, Armed)?.eye ?? 1.5));
        to.copy(other.position).setY(other.position.y + (w.get(en.target, Noticeable)?.eye ?? 1));
        dir.subVectors(to, from).normalize();
        if (en.aimError > 0) {
          // A turn about a random axis across the aim, by up to `aim-error`.
          side.crossVectors(dir, UP);
          if (side.lengthSq() < 1e-6) side.set(1, 0, 0);
          rotateAxisAngle(side.normalize(), dir, w.random() * Math.PI * 2);
          rotateAxisAngle(dir, side, en.aimError * w.random()).normalize();
        }
        fireWeapon(w, c.entity, from, dir);
        return undefined;
      },
    },
    dead: {
      enter(c) {
        if (c.world.get(c.entity, NavAgent) !== undefined) stopAgent(c.world, c.entity);
      },
    },
  },
});

/** Hurt enemies go after what hurt them, even when they cannot see it. */
export const fpsEnemyAlarmSystem = defineSystem({
  name: 'fps-enemy-alarm',
  stage: 'before',
  run(world) {
    for (const ev of world.events(Damaged)) {
      const en = world.get(ev.entity, FpsEnemy);
      if (en === undefined || !alive(world, ev.source) || !hostile(world, ev.entity, ev.source)) continue;
      if (en.target === 0 || !alive(world, en.target)) en.target = ev.source;
      en.provoked = true;
    }
  },
});

/** An enemy's shot with a weapon that has a `loudness` makes a noise where the enemy stands. */
export const fpsEnemyNoiseSystem = defineSystem({
  name: 'fps-enemy-noise',
  stage: 'after',
  run(world) {
    for (const shot of world.events(Shot)) {
      if (!world.isAlive(shot.shooter) || !world.has(shot.shooter, FpsEnemy)) continue;
      const loudness = weaponOf(world, shot.shooter)?.loudness ?? 0;
      const at = world.get(shot.shooter, Transform)?.position;
      if (loudness > 0 && at !== undefined) makeNoise(world, at, loudness, shot.shooter);
    }
  },
});
