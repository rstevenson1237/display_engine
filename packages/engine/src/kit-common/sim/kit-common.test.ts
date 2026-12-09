// kit-common in Node (docs/design/E11-first-person-kit.md section 6).

import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { createSim, Transform, type Entity, type Sim, type SpawnPart } from '../../core/index.ts';
import { compileContent, findByName, loadContent, loadLevel } from '../../content/index.ts';
import { formatError } from '../../content/errors.ts';
import { scenePlugin } from '../../scene/index.ts';
import { CharacterBody, Collider, physicsPlugin } from '../../physics/index.ts';
import { navPlugin, NavObstacle } from '../../nav/index.ts';
import {
  Armed, Collector, damage, Damaged, Died, Door, DoorLocked, DoorOpened, fireWeapon, Health, kitCommon, openDoor,
  PickedUp, Projectile, Shot, Spawned, Spawner, Team, ZoneEntered,
} from './index.ts';

const physics = await physicsPlugin();
const nav = await navPlugin();
const v = (x: number, y: number, z: number): Vector3 => new Vector3(x, y, z);

const CONTENT = `
weapon "pistol" mode="hitscan" damage=25 range=20 cooldown=0.5 ammo=3
weapon "shotgun" mode="hitscan" damage=10 range=20 cooldown=1 pellets=6 spread=20
weapon "bolt" mode="projectile" projectile="bolt" speed=10 damage=30 cooldown=0.2
prefab "bolt" {
    projectile life=1
}
prefab "dummy" {
    shape "capsule" {
        size 0.6 1.8 0.6
    }
    character-body radius=0.3 height=1.8
    health hp=50 max=50 linger=0.5
    team "dummies"
}
prefab "flask" {
    collider "sphere" sensor=#true {
        size 1 1 1
    }
    pickup heal=30
}
prefab "key" {
    collider "sphere" sensor=#true {
        size 1 1 1
    }
    pickup item="iron-key"
}
prefab "ammo" {
    collider "sphere" sensor=#true {
        size 1 1 1
    }
    pickup ammo=5
}
prefab "exit" {
    collider "box" sensor=#true {
        size 2 2 2
    }
    zone "exit" team="heroes" once=#true
}
prefab "gate" {
    rigid-body "kinematic"
    collider "box" {
        size 2 2.5 0.3
    }
    door locked-by="iron-key" lift=2 time=0.5
    nav-obstacle radius=1
}
level "yard" {
    spawn "dummy" name="dummy" {
        at 0 0 -5
    }
    on "zone-entered" zone="exit" {
        open-door "gate"
    }
    spawn "gate" name="gate" {
        at 0 0 -10
    }
}
`;

function make(seed = 1): Sim {
  const result = compileContent([{ name: 'game', files: [{ path: 'content/test.kdl', text: CONTENT }] }],
    [scenePlugin, physics, nav, kitCommon]);
  if (result.content === undefined) throw new Error(result.errors.map(formatError).join('\n'));
  const sim = createSim({ content: loadContent(result.content), plugins: [scenePlugin, physics, nav, kitCommon], seed });
  sim.world.spawn(Transform.with({ position: v(0, -1, 0) }), Collider.with({ shape: 'box', size: v(60, 1, 60) }));
  return sim;
}

function hero(sim: Sim, at: Vector3, ...parts: SpawnPart[]): Entity {
  return sim.world.spawn(Transform.with({ position: at }), CharacterBody.with({ radius: 0.3, height: 1.8 }),
    Health.with({ hp: 100, max: 100 }), Team.with({ name: 'heroes' }), Collector, ...parts);
}

/** Runs a function inside a system, where world.random and events work. */
function inTick(sim: Sim, fn: () => void): void {
  const w = sim.world;
  w.runSystem('test', fn);
}

const SOUTH = v(0, 0, -1);

describe('health and damage', () => {
  it('raises damaged and died, removes a corpse after its linger, and spares its own team', () => {
    const sim = make();
    loadLevel(sim.world, 'yard');
    const w = sim.world;
    const dummy = findByName(w, 'dummy');
    const friend = w.spawn(Team.with({ name: 'dummies' }));
    const events: string[] = [];
    sim.on(Damaged, (e) => events.push(`damaged ${e.amount} ${e.hp}`));
    sim.on(Died, () => events.push('died'));
    inTick(sim, () => {
      expect(damage(w, dummy, 10, friend)).toBe(0);
      damage(w, dummy, 30);
      damage(w, dummy, 30);
      damage(w, dummy, 30);
    });
    sim.tick();
    expect(events).toEqual(['damaged 30 20', 'damaged 20 0', 'died']);
    expect(w.get(dummy, Health)!.dead).toBe(true);
    sim.tick(20);
    expect(w.isAlive(dummy)).toBe(true);
    sim.tick(20);
    expect(w.isAlive(dummy)).toBe(false);
  });
});

describe('weapons', () => {
  it('hits the first solid with an instant ray, honouring cooldown and ammo', () => {
    const sim = make();
    loadLevel(sim.world, 'yard');
    const w = sim.world;
    const me = hero(sim, v(0, 0, 0), Armed.with({ weapon: 'pistol' }));
    const dummy = findByName(w, 'dummy');
    sim.tick();
    const eye = v(0, 1.2, 0);
    const fire = (): boolean => { let ok = false; inTick(sim, () => { ok = fireWeapon(w, me, eye, SOUTH); }); return ok; };
    const shots: number[] = [];
    sim.on(Shot, (e) => shots.push(e.target));
    expect(fire()).toBe(true);
    expect(fire()).toBe(false); // cooling down
    sim.tick(31);
    expect(fire()).toBe(true);
    sim.tick(31);
    expect(fire()).toBe(true);
    sim.tick(31);
    expect(fire()).toBe(false); // out of ammo
    // Two shots kill the dummy, which lingers half a second; the third flies on to the gate behind it.
    expect(shots).toEqual([dummy, dummy, findByName(w, 'gate')]);
    expect(w.isAlive(dummy)).toBe(false);
    expect(w.get(me, Armed)!.ammo).toBe(0);
  });

  it('scatters pellets the same way for the same seed and differently for another', () => {
    const points = (seed: number): string => {
      const sim = make(seed);
      const w = sim.world;
      const me = hero(sim, v(0, 0, 0), Armed.with({ weapon: 'shotgun' }));
      w.spawn(Transform.with({ position: v(0, 0, -8) }), Collider.with({ shape: 'box', size: v(20, 6, 0.5) }));
      sim.tick();
      const out: string[] = [];
      sim.on(Shot, (e) => out.push(e.point.toArray().map((n) => n.toFixed(3)).join(',')));
      inTick(sim, () => { fireWeapon(w, me, v(0, 1.2, 0), SOUTH); });
      sim.tick();
      expect(out).toHaveLength(6);
      return out.join(' ');
    };
    expect(points(1)).toBe(points(1));
    expect(points(1)).not.toBe(points(2));
  });

  it('sends a projectile that hits a target, and one that dies at the end of its life', () => {
    const sim = make();
    loadLevel(sim.world, 'yard');
    const w = sim.world;
    const me = hero(sim, v(0, 0, 0), Armed.with({ weapon: 'bolt' }));
    const dummy = findByName(w, 'dummy');
    sim.tick();
    inTick(sim, () => { fireWeapon(w, me, v(0, 1.2, 0), SOUTH); });
    sim.tick();
    expect(w.query(Projectile).entities()).toHaveLength(1);
    sim.tick(40);
    expect(w.get(dummy, Health)!.hp).toBe(20);
    expect(w.query(Projectile).entities()).toHaveLength(0);
    inTick(sim, () => { fireWeapon(w, me, v(0, 1.2, 0), v(0, 0, 1)); });
    sim.tick(30);
    expect(w.query(Projectile).entities()).toHaveLength(1);
    sim.tick(40);
    expect(w.query(Projectile).entities()).toHaveLength(0);
  });
});

describe('pickups, zones and doors', () => {
  it('takes a flask only when hurt, an item and ammo', () => {
    const sim = make();
    const w = sim.world;
    const me = hero(sim, v(0, 0, 0), Armed.with({ weapon: 'pistol' }));
    const flask = w.instantiate('flask', Transform.with({ position: v(0, 0.5, -2) }));
    w.instantiate('key', Transform.with({ position: v(0, 0.5, -4) }));
    w.instantiate('ammo', Transform.with({ position: v(0, 0.5, -6) }));
    const picked: string[] = [];
    sim.on(PickedUp, (e) => picked.push(e.item));
    w.need(me, CharacterBody).move.set(0, 0, -3);
    sim.tick(150);
    expect(w.isAlive(flask)).toBe(true); // full health: left where it was
    expect(picked).toEqual(['iron-key', '']);
    expect(w.get(me, Collector)!.items).toEqual(['iron-key']);
    expect(w.get(me, Armed)!.ammo).toBe(8);
    inTick(sim, () => { damage(w, me, 50); });
    w.need(me, CharacterBody).move.set(0, 0, 3);
    sim.tick(150);
    expect(w.isAlive(flask)).toBe(false);
    expect(w.get(me, Health)!.hp).toBe(80);
  });

  it('raises a zone once for its team, and a rule opens a door; a locked door needs its item', () => {
    const sim = make();
    loadLevel(sim.world, 'yard');
    const w = sim.world;
    const gate = findByName(w, 'gate');
    const me = hero(sim, v(5, 0, 0));
    const events: string[] = [];
    sim.on(DoorLocked, (e) => events.push(`locked ${e.item}`));
    sim.on(DoorOpened, () => events.push('opened'));
    sim.on(ZoneEntered, (e) => events.push(`zone ${e.zone}`));
    sim.tick();
    inTick(sim, () => { expect(openDoor(w, gate, me)).toBe('locked'); });
    sim.tick();
    expect(w.get(gate, Door)!.open).toBe(false);
    // A zone only for heroes, entered by a dummy, then by the hero twice.
    w.spawn(Transform.with({ position: v(5, 0, -3) }), CharacterBody, Team.with({ name: 'dummies' }));
    w.instantiate('exit', Transform.with({ position: v(5, 0, -3) }));
    sim.tick(2);
    expect(events).toEqual(['locked iron-key']);
    w.need(me, CharacterBody).move.set(0, 0, -3);
    sim.tick(60);
    w.need(me, CharacterBody).move.set(0, 0, 3);
    sim.tick(60);
    w.need(me, CharacterBody).move.set(0, 0, -3);
    sim.tick(60);
    expect(events).toEqual(['locked iron-key', 'zone exit', 'opened']);
    expect(w.has(gate, NavObstacle)).toBe(false);
    sim.tick(40);
    expect(w.get(gate, Door)!.amount).toBe(1);
    expect(w.get(gate, Transform)!.position.y).toBeCloseTo(2);
  });

  it('opens a locked door for a collector with the item', () => {
    const sim = make();
    loadLevel(sim.world, 'yard');
    const w = sim.world;
    const me = hero(sim, v(0, 0, 0));
    w.need(me, Collector).items.push('iron-key');
    sim.tick();
    inTick(sim, () => { expect(openDoor(w, findByName(w, 'gate'), me)).toBe('opened'); });
  });
});

describe('spawners', () => {
  it('makes count entities, one every few seconds, only while active', () => {
    const sim = make();
    const w = sim.world;
    const s = w.spawn(Transform, Spawner.with({ prefab: 'dummy', count: 3, every: 0.5, active: false, spread: 2 }));
    let made = 0;
    sim.on(Spawned, () => { made++; });
    sim.tick(60);
    expect(made).toBe(0);
    w.need(s, Spawner).active = true;
    sim.tick(1);
    expect(made).toBe(1);
    sim.tick(29);
    expect(made).toBe(1);
    sim.tick(1);
    expect(made).toBe(2);
    sim.tick(120);
    expect(made).toBe(3);
  });
});
