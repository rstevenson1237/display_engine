// Weapons and projectiles (docs/design/E11-first-person-kit.md section 2.2). `fireWeapon` is the one way anything
// fires: an instant-hit weapon casts a ray per pellet, a projectile weapon spawns its prefab, which `projectiles`
// sweeps each tick so it never passes through a wall.

import { Quaternion, Vector3 } from 'three';
import {
  defineSystem, rotateAxisAngle, sameCos, sameSin, Transform, type DataOf, type Entity, type World,
} from '../../core/index.ts';
import { contentOf } from '../../content/index.ts';
import { physicsOf } from '../../physics/index.ts';
import { Armed, Arsenal, Projectile, Shot, WeaponKind, WeaponSwitched } from './components.ts';
import { damage } from './health.ts';

const FORWARD = new Vector3(0, 0, 1);
const UP = new Vector3(0, 1, 0);
const side = new Vector3();
const up = new Vector3();
const ray = new Vector3();
const step = new Vector3();
const turn = new Quaternion();

/** The weapon record an `armed` entity holds, or undefined when it holds none. */
export function weaponOf(world: World, shooter: Entity): ReturnType<typeof readWeapon> | undefined {
  const armed = world.get(shooter, Armed);
  if (armed === undefined || armed.weapon === '') return undefined;
  return readWeapon(world, armed.weapon);
}

function readWeapon(world: World, id: string) {
  return contentOf(world).content.get(WeaponKind, id);
}

/** Shots the shooter has left: -1 for no limit. Reads the weapon's own count before the first shot. */
export function ammoOf(world: World, shooter: Entity): number {
  const armed = world.get(shooter, Armed);
  if (armed === undefined || armed.weapon === '') return 0;
  return armed.ammo === -1 ? readWeapon(world, armed.weapon).ammo : armed.ammo;
}

/** Turns `dir` by up to `spread / 2` in a random direction, from the running system's random numbers. */
function scatter(world: World, dir: Vector3, spread: number, out: Vector3): Vector3 {
  out.copy(dir);
  if (spread <= 0) return out;
  const angle = (spread / 2) * Math.sqrt(world.random());
  const around = world.random() * Math.PI * 2;
  side.crossVectors(dir, Math.abs(dir.y) > 0.99 ? FORWARD : UP).normalize();
  up.crossVectors(side, dir).normalize();
  side.multiplyScalar(sameCos(around)).addScaledVector(up, sameSin(around));
  return rotateAxisAngle(out, side, angle).normalize();
}

/**
 * Fires the shooter's weapon from `from` along `dir` (a unit vector). Returns false while it cools down, when it has
 * no ammo or when the shooter holds no weapon. Damage, `shot` events and projectiles follow from the weapon's record.
 */
export function fireWeapon(world: World, shooter: Entity, from: Vector3, dir: Vector3): boolean {
  const armed = world.get(shooter, Armed);
  if (armed === undefined || armed.weapon === '' || armed.wait > 0) return false;
  const w = readWeapon(world, armed.weapon);
  if (armed.ammo === -1) armed.ammo = w.ammo;
  if (armed.ammo === 0) return false;
  if (armed.ammo > 0) armed.ammo -= 1;
  armed.wait = w.cooldown;
  armed.shots += 1;

  if (w.mode === 'projectile') {
    if (w.projectile === '') throw new Error(`weapon "${armed.weapon}" fires projectiles but names no projectile prefab`);
    scatter(world, dir, w.spread, ray);
    world.instantiate(w.projectile,
      Transform.with({ position: from.clone(), rotation: new Quaternion().setFromUnitVectors(FORWARD, ray) }),
      Projectile.with({ owner: shooter, weapon: armed.weapon, velocity: ray.clone().multiplyScalar(w.speed) }));
    world.emit(Shot, { shooter, weapon: armed.weapon, target: 0, point: from.clone() });
    return true;
  }

  const physics = physicsOf(world);
  for (let i = 0; i < Math.max(1, w.pellets); i++) {
    scatter(world, dir, w.spread, ray);
    const hit = physics.ray(from, ray, w.range, { exclude: shooter });
    const target = hit === null ? 0 : hit.entity;
    if (target !== 0) damage(world, target, w.damage, shooter);
    const point = hit === null ? from.clone().addScaledVector(ray, w.range) : hit.point.clone();
    world.emit(Shot, { shooter, weapon: armed.weapon, target, point });
  }
  return true;
}

/** Counts down every weapon's cooldown. */
export const weaponsSystem = defineSystem({
  name: 'weapons',
  stage: 'before',
  run(world, dt) {
    for (const e of world.query(Armed)) {
      const a = world.get(e, Armed)!;
      // Sums of tick lengths drift: a wait this close to 0 is over, so a cooldown of n ticks lasts n ticks.
      if (a.wait > 0) a.wait = a.wait - dt < 1e-9 ? 0 : a.wait - dt;
    }
  },
});

/** Moves projectiles, sweeping each step for something to hit, and removes them on a hit or at the end of life. */
export const projectilesSystem = defineSystem({
  name: 'projectiles',
  stage: 'step',
  run(world, dt) {
    const physics = physicsOf(world);
    for (const e of world.query(Projectile, Transform)) {
      const p = world.get(e, Projectile)!;
      const tr = world.get(e, Transform)!;
      if (p.left < 0) p.left = p.life;
      step.copy(p.velocity).multiplyScalar(dt);
      const length = step.length();
      if (length > 0) {
        ray.copy(step).divideScalar(length);
        const filter = p.owner === 0 ? {} : { exclude: p.owner };
        const hit = p.radius > 0 ? physics.sphereCast(tr.position, ray, p.radius, length, filter)
          : physics.ray(tr.position, ray, length, filter);
        if (hit !== null) {
          const w = p.weapon === '' ? undefined : readWeapon(world, p.weapon);
          if (w !== undefined) damage(world, hit.entity, w.damage, world.isAlive(p.owner) ? p.owner : 0);
          tr.position.copy(hit.point);
          world.despawn(e);
          continue;
        }
        tr.position.add(step);
        turn.setFromUnitVectors(FORWARD, ray);
        tr.rotation.copy(turn);
      }
      p.left -= dt;
      if (p.left <= 0) world.despawn(e);
    }
  },
});

/** Every weapon `e` carries, the one in hand included, in order. Reads only, so the view half may call it. */
export function carriedWeapons(world: World, e: Entity): string[] {
  const armed = world.get(e, Armed);
  const arsenal = world.get(e, Arsenal);
  const inHand = armed === undefined || armed.weapon === '' ? [] : [armed.weapon];
  if (arsenal === undefined) return inHand;
  return arsenal.filled ? [...arsenal.carried] : [...new Set([...inHand, ...arsenal.weapons])];
}

/** Fills an arsenal's carried list and shots on first use. */
function fill(world: World, e: Entity, arsenal: DataOf<typeof Arsenal.schema>): void {
  if (arsenal.filled) return;
  const armed = world.get(e, Armed);
  arsenal.carried = carriedWeapons(world, e);
  arsenal.ammo = arsenal.carried.map((w) => (w === armed?.weapon ? armed.ammo : -1));
  arsenal.filled = true;
}

/** Takes a carried weapon in hand, keeping the shots of the one put away. False when it is not carried or in hand. */
export function switchWeapon(world: World, e: Entity, weapon: string): boolean {
  const armed = world.get(e, Armed);
  const arsenal = world.get(e, Arsenal);
  if (armed === undefined || arsenal === undefined || armed.weapon === weapon) return false;
  fill(world, e, arsenal);
  const carried = arsenal.carried;
  const to = carried.indexOf(weapon);
  if (to < 0) return false;
  const from = carried.indexOf(armed.weapon);
  if (from >= 0) arsenal.ammo[from] = armed.ammo;
  armed.weapon = weapon;
  armed.ammo = arsenal.ammo[to] ?? -1;
  armed.wait = readWeapon(world, weapon).ready;
  world.emit(WeaponSwitched, { entity: e, weapon });
  return true;
}

/** The carried weapon `step` places after (or before, below 0) the one in hand, wrapping round. */
export function nextWeapon(world: World, e: Entity, step: number): string {
  const carried = carriedWeapons(world, e);
  const now = carried.indexOf(world.get(e, Armed)?.weapon ?? '');
  if (carried.length === 0) return '';
  return carried[(((now < 0 ? 0 : now) + step) % carried.length + carried.length) % carried.length]!;
}

/**
 * Gives `e` a weapon from a pickup. With an `arsenal` it is carried and taken in hand (shots are added when it was
 * already carried); without one it replaces the weapon in hand, as before.
 */
export function giveWeapon(world: World, e: Entity, weapon: string): void {
  const armed = world.get(e, Armed);
  if (armed === undefined || weapon === '') return;
  const arsenal = world.get(e, Arsenal);
  if (arsenal === undefined) {
    armed.weapon = weapon;
    armed.ammo = -1;
    armed.wait = 0;
    world.emit(WeaponSwitched, { entity: e, weapon });
    return;
  }
  fill(world, e, arsenal);
  const carried = arsenal.carried;
  const at = carried.indexOf(weapon);
  if (at < 0) {
    carried.push(weapon);
    arsenal.ammo.push(-1);
  } else {
    const fresh = readWeapon(world, weapon).ammo;
    const held = weapon === armed.weapon ? armed.ammo : arsenal.ammo[at]!;
    if (fresh >= 0) {
      const now = (held === -1 ? fresh : held) + fresh;
      if (weapon === armed.weapon) armed.ammo = now;
      else arsenal.ammo[at] = now;
    }
  }
  switchWeapon(world, e, weapon);
}
