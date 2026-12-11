// Pickups, zones, doors and spawners (docs/design/E11-first-person-kit.md section 2.2): the things a level places that
// react to who comes near. Pickups and zones read the physics module's `trigger` events from their sensors.

import { Quaternion, Vector3 } from 'three';
import { defineSystem, sameCos, sameSin, setYaw, t, Transform, type Entity, type World } from '../../core/index.ts';
import { contentOf, defineAction } from '../../content/index.ts';
import { Trigger } from '../../physics/index.ts';
import { NavObstacle } from '../../nav/index.ts';
import {
  Armed, Collector, Door, DoorLocked, DoorOpened, Health, PickedUp, Pickup, Spawned, Spawner, Team, Zone, ZoneEntered,
} from './components.ts';
import { damage, heal } from './health.ts';
import { ammoOf, giveWeapon } from './weapons.ts';

/** True when the entity's collector holds `item`. */
export function hasItem(world: World, e: Entity, item: string): boolean {
  return world.get(e, Collector)?.items.includes(item) ?? false;
}

/** Gives a collector an item it does not hold yet. */
export function giveItem(world: World, e: Entity, item: string): void {
  const c = world.get(e, Collector);
  if (c !== undefined && item !== '' && !c.items.includes(item)) c.items.push(item);
}

/** What a pickup would do for this taker: false when it would do nothing, such as a flask at full health. */
function wanted(world: World, p: { heal: number; ammo: number; item: string; weapon: string }, by: Entity): boolean {
  if (p.item !== '' || p.weapon !== '') return true;
  const h = world.get(by, Health);
  if (p.heal > 0 && h !== undefined && !h.dead && h.hp < h.max) return true;
  return p.ammo > 0 && ammoOf(world, by) >= 0 && world.get(by, Armed) !== undefined;
}

export const pickupsSystem = defineSystem({
  name: 'pickups',
  stage: 'after',
  run(world) {
    const taken = new Set<Entity>();
    for (const ev of world.events(Trigger)) {
      if (!ev.entered || taken.has(ev.sensor)) continue;
      const p = world.get(ev.sensor, Pickup);
      if (p === undefined || world.get(ev.other, Collector) === undefined) continue;
      const by = ev.other;
      if (world.get(by, Health)?.dead === true || !wanted(world, p, by)) continue;
      taken.add(ev.sensor);
      heal(world, by, p.heal);
      const armed = world.get(by, Armed);
      if (armed !== undefined && p.weapon !== '') giveWeapon(world, by, p.weapon);
      if (armed !== undefined && p.ammo > 0) {
        const now = ammoOf(world, by);
        if (now >= 0) armed.ammo = now + p.ammo;
      }
      giveItem(world, by, p.item);
      world.emit(PickedUp, { entity: ev.sensor, by, item: p.item });
      world.despawn(ev.sensor);
    }
  },
});

export const zonesSystem = defineSystem({
  name: 'zones',
  stage: 'after',
  run(world) {
    for (const ev of world.events(Trigger)) {
      if (!ev.entered) continue;
      const z = world.get(ev.sensor, Zone);
      if (z === undefined || (z.once && z.fired)) continue;
      const team = world.get(ev.other, Team);
      if (team === undefined || (z.team !== '' && team.name !== z.team)) continue;
      z.fired = true;
      world.emit(ZoneEntered, { zone: z.name, entity: ev.sensor, by: ev.other });
    }
  },
});

/**
 * Opens a door for `by`. A locked door opens only for a collector that holds its item, and otherwise raises
 * `door-locked`, unless `force` (a level rule opening it) is set.
 */
export function openDoor(world: World, door: Entity, by: Entity = 0, force = false):
'opened' | 'locked' | 'open' | 'none' {
  const d = world.get(door, Door);
  if (d === undefined) return 'none';
  if (d.open) return 'open';
  if (!force && d.lockedBy !== '' && !hasItem(world, by, d.lockedBy)) {
    world.emit(DoorLocked, { door, by, item: d.lockedBy });
    return 'locked';
  }
  d.open = true;
  // A swinging door turns away from whoever opened it, so it never sweeps through them.
  const tr = world.get(door, Transform);
  const from = by === 0 ? undefined : world.get(by, Transform);
  if (tr !== undefined && from !== undefined) {
    const local = swingAt.copy(from.position).sub(d.placed ? d.base : tr.position)
      .applyQuaternion(swingTurn.copy(d.placed ? d.baseRotation : tr.rotation).invert());
    d.side = local.z > 0 ? -1 : 1;
  }
  world.emit(DoorOpened, { door, by });
  // An open door no longer blocks paths (E10's moving obstacles), when the nav plugin is installed.
  if (contentOf(world).registry.components.includes(NavObstacle) && world.has(door, NavObstacle)) {
    world.remove(door, NavObstacle);
  }
  return 'opened';
}

export const doorsSystem = defineSystem({
  name: 'doors',
  stage: 'step',
  run(world, dt) {
    for (const e of world.query(Door, Transform)) {
      const d = world.get(e, Door)!;
      const tr = world.get(e, Transform)!;
      if (!d.placed) {
        d.base.copy(tr.position);
        d.baseRotation.copy(tr.rotation);
        d.placed = true;
      }
      if (!d.open || d.amount >= 1) continue;
      d.amount = d.time <= 0 ? 1 : Math.min(1, d.amount + dt / d.time);
      if (d.swing === 0) {
        tr.position.copy(d.base).setY(d.base.y + d.lift * d.amount);
        continue;
      }
      // Turned about +y by a negative angle, the door's +x end moves toward its +z. The hinge stays where it was.
      setYaw(swingTurn, -d.side * d.swing * d.amount);
      tr.rotation.copy(d.baseRotation).multiply(swingTurn);
      const hinge = swingAt.set(d.hinge, 0, 0);
      tr.position.copy(d.base)
        .add(hinge.clone().applyQuaternion(d.baseRotation))
        .sub(hinge.applyQuaternion(tr.rotation));
    }
  },
});

/** Scratch values for doors; nothing is kept in them between calls. */
const swingAt = new Vector3();
const swingTurn = new Quaternion();

const at = new Vector3();
/** Sums of tick lengths drift; a wait this close to 0 is over. */
const EPSILON = 1e-9;

export const spawnersSystem = defineSystem({
  name: 'spawners',
  stage: 'before',
  run(world, dt) {
    for (const e of world.query(Spawner, Transform)) {
      const s = world.get(e, Spawner)!;
      if (!s.active || s.made >= s.count) continue;
      s.wait -= dt;
      if (s.wait > EPSILON) continue;
      s.wait = s.every;
      s.made += 1;
      at.copy(world.get(e, Transform)!.position);
      if (s.spread > 0) {
        const a = world.random() * Math.PI * 2, r = s.spread * Math.sqrt(world.random());
        at.x += sameCos(a) * r;
        at.z += sameSin(a) * r;
      }
      const made = world.instantiate(s.prefab, Transform.with({ position: at.clone() }));
      world.emit(Spawned, { spawner: e, entity: made });
    }
  },
});

export const OpenDoorAction = defineAction('open-door', { door: t.entity(), by: t.entity() }, (world, data, context) => {
  const door = context.entity(data['door'] as string);
  const by = data['by'] === '' ? 0 : context.entity(data['by'] as string);
  if (world.isAlive(door)) openDoor(world, door, by, true);
}, { args: ['door'] });

export const DamageAction = defineAction('damage', { entity: t.entity(), amount: t.num(10) }, (world, data, context) => {
  const e = context.entity(data['entity'] as string);
  if (world.isAlive(e)) damage(world, e, data['amount'] as number);
}, { args: ['entity'] });
