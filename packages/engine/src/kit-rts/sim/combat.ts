// Combat (docs/design/E14-strategy-kit.md sections 1.4 and 2.5): no physics. A spatial hash of every living unit and
// building, made once a tick, answers "the nearest hostile within r"; a unit fires at its target when it is within its
// weapon's range and its cooldown has run out, and otherwise chases it, holds, or walks back to where it stood. A
// finished building with `rts-armed` is a tower: it fires at the nearest hostile within its weapon's range of its edge.

import { Vector3 } from 'three';
import { defineResource, defineSystem, sameAtan2, setYaw, SpatialHash, Transform, type Entity, type World } from '../../core/index.ts';
import { contentOf } from '../../content/index.ts';
import { NavAgent, setGoal, stopAgent } from '../../nav/index.ts';
import { alive, damage, hostile } from '../../kit-common/sim/index.ts';
import { RtsArmed, RtsBuilding, RtsFired, RtsUnit, RtsWeaponKind } from './components.ts';
import { edgeDistance, edgePoint, rtsSettings } from './common.ts';

/** The hash the combat system fills each tick. Kept between ticks only to reuse its memory; never saved. */
export class CombatScratch {
  hash = new SpatialHash(8);
  /** The largest radius of anything in the hash, so searches reach its edge. */
  reach = 0;
}

/** Holds the sim's combat scratch. Made by a function, so it is not saved. */
export const RtsScratch = defineResource('RtsScratch', () => new CombatScratch());

/** Fills the hash with every living unit and building. */
export function fillHash(world: World, scratch: CombatScratch): void {
  const hash = scratch.hash;
  hash.clear();
  let reach = 0;
  for (const e of world.query(RtsUnit, Transform)) {
    if (!alive(world, e)) continue;
    const p = world.get(e, Transform)!.position;
    hash.insert(e, p.x, p.z);
    reach = Math.max(reach, world.get(e, RtsUnit)!.radius);
  }
  for (const e of world.query(RtsBuilding, Transform)) {
    if (!alive(world, e)) continue;
    const p = world.get(e, Transform)!.position;
    hash.insert(e, p.x, p.z);
    const s = world.get(e, RtsBuilding)!.size;
    reach = Math.max(reach, Math.sqrt(s.x * s.x + s.y * s.y) / 2);
  }
  scratch.reach = reach;
}

/** The nearest living hostile whose edge is within `range` of (x, z), units before buildings at the same distance. */
export function nearestHostile(world: World, scratch: CombatScratch, self: Entity, x: number, z: number, range: number): Entity {
  let best = 0, bestD = Infinity;
  scratch.hash.near(x, z, range + scratch.reach, (other) => {
    if (other === self || !hostile(world, self, other) || !alive(world, other)) return;
    const d = edgeDistance(world, x, z, other) + (world.has(other, RtsBuilding) ? 0.5 : 0);
    if (d > range + 0.5) return;
    if (d < bestD - 1e-9 || (Math.abs(d - bestD) <= 1e-9 && other < best)) { bestD = d; best = other; }
  });
  return best;
}

const goal = new Vector3();

export const combatSystem = defineSystem({
  name: 'rts-combat',
  stage: 'step',
  after: ['rts-orders'],
  before: ['nav-plan'],
  run(world, dt) {
    const scratch = world.resource(RtsScratch);
    fillHash(world, scratch);
    const settings = rtsSettings(world);
    const content = contentOf(world).content;
    for (const e of world.query(RtsArmed, RtsUnit, Transform)) {
      const armed = world.get(e, RtsArmed)!;
      armed.wait = Math.max(0, armed.wait - dt);
      if (!alive(world, e)) continue;
      const u = world.get(e, RtsUnit)!;
      u.wait -= dt;
      u.chase -= dt;
      const head = u.orders[0];
      const mode = head?.order ?? 'idle';
      if (mode === 'move' || mode === 'gather' || mode === 'build') { u.target = 0; continue; }
      const w = content.get(RtsWeaponKind, armed.weapon);
      const tr = world.get(e, Transform)!;
      const p = tr.position;
      const agent = world.get(e, NavAgent);

      if (mode === 'attack') u.target = head!.target;
      if (u.target !== 0 && (!alive(world, u.target) || !hostile(world, e, u.target))) u.target = 0;
      // Idle and attack-moving units look for the nearest hostile they can see; holding units only within range.
      if (u.target === 0 && u.wait <= 0) {
        u.wait = settings.acquire;
        u.target = nearestHostile(world, scratch, e, p.x, p.z, mode === 'hold' ? w.range : u.sight);
        if (u.target !== 0 && mode === 'idle' && !u.homed) { u.home.set(p.x, 0, p.z); u.homed = true; }
      }
      if (u.target === 0) {
        if (u.busy === 'chase' || u.busy === 'fire') {
          if (mode === 'attack-move') { u.busy = 'move'; u.started = false; } else u.busy = 'idle';
          if (mode === 'idle' && u.homed && agent !== undefined) {
            agent.speed = u.speed;
            setGoal(world, e, goal.copy(u.home));
            u.homed = false;
          }
        }
        continue;
      }
      const d = edgeDistance(world, p.x, p.z, u.target);
      const tp = world.get(u.target, Transform)!.position;
      if (d <= w.range) {
        if (agent !== undefined && agent.moving) stopAgent(world, e);
        u.busy = 'fire';
        setYaw(tr.rotation, sameAtan2(tp.x - p.x, tp.z - p.z));
        if (armed.wait <= 0) {
          armed.wait = w.cooldown;
          armed.shots++;
          const amount = w.damage * (world.has(u.target, RtsBuilding) ? w.building : 1);
          world.emit(RtsFired, { attacker: e, target: u.target });
          damage(world, u.target, amount, e);
        }
        continue;
      }
      if (mode === 'hold' || agent === undefined) { u.target = 0; u.busy = 'idle'; continue; }
      // An idle unit gives up a chase that has led it far from where it stood.
      if (mode === 'idle' && u.homed) {
        const hx = p.x - u.home.x, hz = p.z - u.home.z;
        if (hx * hx + hz * hz > (u.sight * 2) * (u.sight * 2)) { u.target = 0; continue; }
      }
      u.busy = 'chase';
      if (u.chase <= 0 || !agent.moving) {
        u.chase = settings.repath;
        agent.speed = u.speed;
        setGoal(world, e, edgePoint(world, p.x, p.z, u.target, Math.max(0, w.range * 0.6), goal));
      }
    }
    for (const e of world.query(RtsArmed, RtsBuilding, Transform)) towerFires(world, scratch, e, dt);
  },
});

/** A finished armed building keeps its target while it stays in range, else takes the nearest hostile, and fires. */
function towerFires(world: World, scratch: CombatScratch, e: Entity, dt: number): void {
  const armed = world.get(e, RtsArmed)!;
  armed.wait = Math.max(0, armed.wait - dt);
  if (!alive(world, e) || world.get(e, RtsBuilding)!.done !== true) { armed.target = 0; return; }
  const w = contentOf(world).content.get(RtsWeaponKind, armed.weapon);
  const p = world.get(e, Transform)!.position;
  const size = world.get(e, RtsBuilding)!.size;
  // Range is measured from the tower's edge: its centre plus half its footprint's longer side.
  const reach = w.range + Math.max(size.x, size.y) / 2;
  const inRange = (t: Entity): boolean => alive(world, t) && hostile(world, e, t) && edgeDistance(world, p.x, p.z, t) <= reach;
  if (armed.target !== 0 && !inRange(armed.target)) armed.target = 0;
  if (armed.target === 0) armed.target = nearestHostile(world, scratch, e, p.x, p.z, reach);
  if (armed.target === 0 || !inRange(armed.target) || armed.wait > 0) return;
  armed.wait = w.cooldown;
  armed.shots++;
  world.emit(RtsFired, { attacker: e, target: armed.target });
  damage(world, armed.target, w.damage * (world.has(armed.target, RtsBuilding) ? w.building : 1), e);
}
