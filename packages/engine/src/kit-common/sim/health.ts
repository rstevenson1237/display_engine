// Health, damage, death and teams (docs/design/E11-first-person-kit.md section 2.2). Damage is one function; what
// follows a death is a level rule or a listener, except removing a dead entity after its `linger` seconds.

import { defineSystem, type Entity, type World } from '../../core/index.ts';
import { Recolor } from '../../scene/index.ts';
import { Damaged, Died, Health, Team } from './components.ts';

/** True when `a` and `b` are on different teams, or either has none. An entity is never hostile to itself. */
export function hostile(world: World, a: Entity, b: Entity): boolean {
  if (a === b) return false;
  const ta = world.get(a, Team)?.name;
  const tb = world.get(b, Team)?.name;
  return ta === undefined || tb === undefined || ta === '' || ta !== tb;
}

/** True for a living entity with health above 0, or a living entity with no health at all. */
export function alive(world: World, e: Entity): boolean {
  if (!world.isAlive(e)) return false;
  const h = world.get(e, Health);
  return h === undefined || !h.dead;
}

/** Makes `target` take no damage for `seconds` (or longer, if it is already guarded). */
export function guard(world: World, target: Entity, seconds: number): void {
  const h = world.get(target, Health);
  if (h !== undefined) h.guard = Math.max(h.guard, seconds);
}

/**
 * Takes `amount` from the target's health and raises `damaged`; on the last point marks it dead and raises `died`.
 * Returns the damage done: 0 for a dead target, one with no health, or a target on the source's own team.
 */
export function damage(world: World, target: Entity, amount: number, source: Entity = 0): number {
  const h = world.get(target, Health);
  if (h === undefined || h.dead || amount <= 0 || h.guard > 0) return 0;
  if (source !== 0 && world.isAlive(source) && !hostile(world, source, target)) return 0;
  const done = Math.min(h.hp, amount);
  h.hp -= done;
  world.emit(Damaged, { entity: target, source, amount: done, hp: h.hp });
  if (h.hp <= 0) {
    h.hp = 0;
    h.dead = true;
    h.left = h.linger;
    world.emit(Died, { entity: target, source });
  }
  return done;
}

/** Heals up to `max`. Returns the health given. */
export function heal(world: World, target: Entity, amount: number): number {
  const h = world.get(target, Health);
  if (h === undefined || h.dead || amount <= 0) return 0;
  const given = Math.min(h.max - h.hp, amount);
  h.hp += given;
  return given;
}

/** Counts down guards, and removes dead entities whose `linger` has run out. */
export const corpsesSystem = defineSystem({
  name: 'corpses',
  stage: 'after',
  run(world, dt) {
    for (const e of world.query(Health)) {
      const h = world.get(e, Health)!;
      if (h.guard > 0) h.guard = Math.max(0, h.guard - dt);
      if (!h.dead || h.linger < 0) continue;
      h.left -= dt;
      if (h.left <= 0) world.despawn(e);
    }
  },
});

/**
 * Team colours (E16 design note 2): an entity that is recoloured with no row of its own draws in its team's row. Runs
 * in the last stage a game may use, so a unit trained or spawned this tick has its row before it is drawn.
 */
export const teamColorsSystem = defineSystem({
  name: 'team-colors',
  stage: 'rules',
  run(world) {
    for (const e of world.query(Recolor, Team)) {
      const r = world.get(e, Recolor)!;
      if (r.row === '') r.row = world.get(e, Team)!.name;
    }
  },
});
