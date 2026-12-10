// kit-rts in Node (docs/design/E14-strategy-kit.md section 6).

import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { createSim, Transform, type Entity, type Sim } from '../../core/index.ts';
import { compileContent, findByName, loadContent, loadLevel } from '../../content/index.ts';
import { formatError } from '../../content/errors.ts';
import { scenePlugin } from '../../scene/index.ts';
import { physicsPlugin } from '../../physics/index.ts';
import { navOf, navPlugin } from '../../nav/index.ts';
import { aiPlugin } from '../../ai/index.ts';
import { Health, kitCommon } from '../../kit-common/sim/index.ts';
import {
  Built, canPlace, Deposited, formationSlots, Gatherer, kitRts, MatchOver, Producer, ResourceNode, RtsBuild, RtsBuilding,
  RtsCancel, RtsFog, RtsOrder, RtsTrain, RtsUnit, SideDefeated, stockOf, Trained, visibleTo, exploredBy, RtsArmed,
} from './index.ts';

const physics = await physicsPlugin();
const nav = await navPlugin();

const CONTENT = `
rts-resource "crystal"
rts-weapon "rifle" damage=10 range=5 cooldown=0.5 building=0.5
rts-type "worker" prefab="worker" time=2 {
    cost "crystal" 50
}
rts-type "soldier" prefab="soldier" time=3 {
    cost "crystal" 60
}
rts-type "hall" prefab="hall" time=4 {
    cost "crystal" 100
}
rts-settings "default" fog-every=0.25 repath=0.3 acquire=0.2
prefab "ground" {
    nav-grid cell=1 radius=0.3 {
        size 80 80
    }
    rts-map fog-cell=2 {
        size 80 80
    }
}
prefab "worker" {
    rts-unit type="worker" speed=4 sight=8 radius=0.35
    nav-agent "path" speed=4 radius=0.35
    steering
    gatherer rate=10 carry=10 reach=0.8
    builder {
        builds "hall"
    }
    health hp=40 max=40 linger=1
}
prefab "soldier" {
    rts-unit type="soldier" speed=3 sight=9 radius=0.4
    nav-agent "path" speed=3 radius=0.4
    steering
    rts-armed weapon="rifle"
    health hp=60 max=60 linger=1
}
prefab "hall" {
    rts-building type="hall" sight=10 {
        size 4 4
    }
    producer {
        trains "worker" "soldier"
    }
    drop-off
    health hp=400 max=400 linger=1
}
prefab "tower" {
    rts-building type="hall" sight=10 {
        size 2 2
    }
    rts-armed weapon="rifle"
    health hp=300 max=300 linger=1
}
prefab "crystals" {
    resource-node "crystal" amount=25 radius=1
    nav-obstacle radius=1
}
prefab "blue" {
    rts-side "blue" player=0 limit=6 lose="everything" {
        stock "crystal" 500
    }
}
prefab "red" {
    rts-side "red" player=1 lose="everything"
}
level "field" {
    spawn "ground"
    spawn "blue"
    spawn "red"
    spawn "soldier" name="a" {
        at -2 0 0
        team "blue"
    }
    spawn "soldier" name="b" {
        at 0 0 0
        team "blue"
    }
    spawn "soldier" name="c" {
        at 2 0 0
        team "blue"
    }
    spawn "soldier" name="foe" {
        at 0 0 20
        team "red"
    }
}
level "towers" {
    spawn "ground"
    spawn "blue"
    spawn "red"
    spawn "tower" name="tower" {
        at 0 0 0
        team "blue"
    }
    spawn "soldier" name="foe" {
        at 0 0 20
        team "red"
    }
}
level "economy" {
    spawn "ground"
    spawn "blue"
    spawn "red"
    spawn "hall" name="hall" {
        at 0 0 0
        team "blue"
    }
    spawn "worker" name="w" {
        at 4 0 4
        team "blue"
    }
    spawn "crystals" name="n1" {
        at 10 0 0
    }
    spawn "crystals" name="n2" {
        at 14 0 2
    }
    spawn "soldier" name="foe" {
        at 30 0 30
        team "red"
    }
}
`;

const PLUGINS = [scenePlugin, physics, nav, aiPlugin(), kitCommon, kitRts];

function make(level: string): Sim {
  const result = compileContent([{ name: 'game', files: [{ path: 'content/test.kdl', text: CONTENT }] }], PLUGINS);
  if (result.content === undefined) throw new Error(result.errors.map(formatError).join('\n'));
  const sim = createSim({ content: loadContent(result.content), plugins: PLUGINS, seed: 1, tickRate: 30 });
  loadLevel(sim.world, level);
  sim.tick();
  return sim;
}

const e = (sim: Sim, name: string): Entity => findByName(sim.world, name);
const at = (sim: Sim, name: string): Vector3 => sim.world.get(e(sim, name), Transform)!.position;
const until = (sim: Sim, done: () => boolean, limit = 3000): number => {
  // Commands sent before this arrive in the next tick, so it always runs at least one.
  let n = 0;
  do { sim.tick(); n++; } while (!done() && n < limit);
  return n;
};

describe('formations', () => {
  it('keeps the group in order, spaced, and facing the way it travels', () => {
    const units = [{ x: -2, z: 0, radius: 0.4 }, { x: 0, z: 0, radius: 0.4 }, { x: 2, z: 0, radius: 0.4 }];
    const slots = formationSlots(units, { x: 0, z: 20 }, 0.4);
    // Travelling +z: the three stand in one row across x at z 20, the left unit still on the left.
    expect(slots.map((s) => s.z)).toEqual([20, 20, 20]);
    expect(slots[0]!.x).toBeLessThan(slots[1]!.x);
    expect(slots[1]!.x).toBeLessThan(slots[2]!.x);
    expect(slots[1]!.x - slots[0]!.x).toBeCloseTo(1.2);
    // Twelve in a box: columns of ceil(√12 × 1.5) = 6, two rows, no two slots closer than the spacing.
    const many = Array.from({ length: 12 }, (_, i) => ({ x: (i % 4) * 2, z: Math.floor(i / 4) * 2, radius: 0.5 }));
    const box = formationSlots(many, { x: 40, z: 2 }, 0.5);
    for (let i = 0; i < box.length; i++) for (let j = i + 1; j < box.length; j++) {
      expect(Math.hypot(box[i]!.x - box[j]!.x, box[i]!.z - box[j]!.z)).toBeGreaterThanOrEqual(1.5 - 1e-9);
    }
    expect(new Set(box.map((s) => s.x.toFixed(3))).size).toBe(2);
  });
});

describe('orders', () => {
  it('moves a group that arrives together and keeps its shape', () => {
    const sim = make('field');
    const units = ['a', 'b', 'c'].map((n) => e(sim, n));
    sim.send(RtsOrder, { units, order: 'move', x: -20, z: 0 });
    const n = until(sim, () => units.every((u) => sim.world.get(u, RtsUnit)!.orders.length === 0));
    expect(n).toBeLessThan(400);
    const xs = units.map((u) => sim.world.get(u, Transform)!.position);
    // Moving -x: one row across z at x ≈ -20, still spaced.
    for (const p of xs) expect(Math.abs(p.x + 20)).toBeLessThan(0.8);
    expect(Math.abs(xs[0]!.z - xs[1]!.z)).toBeGreaterThan(0.8);
  });

  it('runs queued orders in turn and stop clears them', () => {
    const sim = make('field');
    const a = e(sim, 'a');
    sim.send(RtsOrder, { units: [a], order: 'move', x: -10, z: 0 });
    sim.send(RtsOrder, { units: [a], order: 'move', x: -10, z: -10, queue: true });
    sim.tick(2);
    expect(sim.world.get(a, RtsUnit)!.orders.length).toBe(2);
    until(sim, () => sim.world.get(a, RtsUnit)!.orders.length < 2);
    expect(at(sim, 'a').x).toBeCloseTo(-10, 0);
    sim.send(RtsOrder, { units: [a], order: 'stop' });
    sim.tick(2);
    expect(sim.world.get(a, RtsUnit)!.orders).toEqual([]);
  });

  it('ignores orders for another side, and from a player with no side', () => {
    const sim = make('field');
    const foe = e(sim, 'foe');
    sim.send(RtsOrder, { units: [foe], order: 'move', x: 30, z: 30 });
    sim.send(RtsOrder, { units: [e(sim, 'a')], order: 'move', x: 30, z: 30 }, { player: 5 });
    sim.tick(3);
    expect(sim.world.get(foe, RtsUnit)!.orders).toEqual([]);
    expect(sim.world.get(e(sim, 'a'), RtsUnit)!.orders).toEqual([]);
  });

  it('fights on an attack-move and walks on; does not fight on a move', () => {
    const moved = make('field');
    moved.send(RtsOrder, { units: [e(moved, 'b')], order: 'move', x: 0, z: 30 });
    until(moved, () => moved.world.get(e(moved, 'b'), RtsUnit)!.orders.length === 0, 600);
    expect(moved.world.get(e(moved, 'b'), RtsArmed)!.shots).toBe(0);

    const sim = make('field');
    const units = ['a', 'b', 'c'].map((n) => e(sim, n));
    const defeats: string[] = [];
    sim.on(SideDefeated, (d) => defeats.push(d.side));
    sim.on(MatchOver, (d) => defeats.push(`winner ${d.winner}`));
    sim.send(RtsOrder, { units, order: 'attack-move', x: 0, z: 30 });
    until(sim, () => units.every((u) => sim.world.get(u, RtsUnit)!.orders.length === 0), 900);
    expect(sim.world.get(e(sim, 'foe'), Health)?.dead ?? true).toBe(true);
    expect(at(sim, 'b').z).toBeGreaterThan(28);
    // Red has `lose="everything"`: its last unit dead, it is defeated and blue wins.
    expect(defeats).toEqual(['red', 'winner blue']);
  });

  it('holds: fires within range, never chases', () => {
    const sim = make('field');
    const b = e(sim, 'b');
    sim.send(RtsOrder, { units: [b], order: 'hold' });
    sim.tick(150);
    expect(at(sim, 'b').z).toBeCloseTo(0, 1);
    expect(sim.world.get(b, RtsArmed)!.shots).toBe(0);
  });
});

describe('towers', () => {
  it('fire at a hostile that comes in range of their edge, and not before', () => {
    const sim = make('towers');
    const tower = e(sim, 'tower');
    const tw = sim.world.get(e(sim, 'tower'), RtsBuilding)!;
    tw.progress = 1;
    tw.done = true;
    sim.tick(60);
    expect(sim.world.get(tower, RtsArmed)!.shots).toBe(0);
    // Red walks past the tower; its rifle (5 m) is no longer than the tower's, which reaches from the tower's edge.
    sim.send(RtsOrder, { units: [e(sim, 'foe')], order: 'move', x: 0, z: 3 }, { player: 1 });
    until(sim, () => sim.world.get(tower, RtsArmed)!.shots > 0, 600);
    expect(sim.world.get(tower, RtsArmed)!.shots).toBeGreaterThan(0);
    expect(sim.world.get(e(sim, 'foe'), Health)!.hp).toBeLessThan(60);
  });

  it('do not fire while still a site', () => {
    const sim = make('towers');
    const tower = e(sim, 'tower');
    const tw = sim.world.get(tower, RtsBuilding)!;
    tw.progress = 0.5;
    tw.done = false;
    sim.send(RtsOrder, { units: [e(sim, 'foe')], order: 'move', x: 0, z: 3 }, { player: 1 });
    sim.tick(300);
    expect(sim.world.get(tower, RtsArmed)!.shots).toBe(0);
  });
});

describe('the economy', () => {
  it('gathers, carries and deposits, and a spent node sends the gatherer to the next', () => {
    const sim = make('economy');
    const w = e(sim, 'w');
    const n1 = e(sim, 'n1'), n2 = e(sim, 'n2');
    let deposited = 0;
    sim.on(Deposited, (d) => { deposited += d.amount; });
    sim.send(RtsOrder, { units: [w], order: 'gather', target: n1 });
    until(sim, () => !sim.world.isAlive(n1), 2000);
    expect(sim.world.isAlive(n1)).toBe(false);
    until(sim, () => (sim.world.get(n2, ResourceNode)?.amount ?? 25) < 25, 1000);
    expect(sim.world.get(n2, ResourceNode)!.amount).toBeLessThan(25);
    until(sim, () => deposited >= 30, 2000);
    expect(deposited).toBeGreaterThanOrEqual(30);
    expect(stockOf(sim.world, 'blue', 'crystal')).toBe(500 + deposited);
    expect(sim.world.get(w, Gatherer)!.resource).toBe('crystal');
  });

  it('places a site only where it may stand, pays, builds it and blocks the grid', () => {
    const sim = make('economy');
    const w = e(sim, 'w');
    expect(canPlace(sim.world, 'hall', 1, 1).ok).toBe(false);
    expect(canPlace(sim.world, 'hall', 10, 0).ok).toBe(false);
    expect(canPlace(sim.world, 'hall', 39, 0).ok).toBe(false);
    const spot = canPlace(sim.world, 'hall', -10.3, -9.8);
    expect(spot).toEqual({ ok: true, x: -10, y: 0, z: -10 });
    const built: string[] = [];
    sim.on(Built, (b) => built.push(b.type));
    sim.send(RtsBuild, { units: [w], type: 'hall', x: -10, z: -10 });
    sim.tick(2);
    expect(stockOf(sim.world, 'blue', 'crystal')).toBe(400);
    const site = sim.world.query(RtsBuilding).entities().find((b) => b !== e(sim, 'hall'))!;
    expect(sim.world.get(site, RtsBuilding)!.done).toBe(false);
    expect(sim.world.get(site, Health)!.hp).toBeCloseTo(40);
    const grid = navOf(sim.world).gridAt(-10, -10)!;
    expect(grid.open(grid.cellAt(-10, -10))).toBe(false);
    until(sim, () => built.length > 0, 600);
    expect(built).toEqual(['hall']);
    expect(sim.world.get(site, Health)!.hp).toBeCloseTo(400);
    // Refused: the spot is taken now.
    sim.send(RtsBuild, { units: [w], type: 'hall', x: -10, z: -10 });
    sim.tick(2);
    expect(stockOf(sim.world, 'blue', 'crystal')).toBe(400);
  });

  it('trains: pays, queues, refuses past the limit, spawns toward the rally point; cancel refunds', () => {
    const sim = make('economy');
    const hall = e(sim, 'hall');
    sim.send(RtsOrder, { units: [hall], order: 'rally', x: 0, z: -12 });
    const trained: Entity[] = [];
    sim.on(Trained, (t) => trained.push(t.entity));
    for (let k = 0; k < 4; k++) sim.send(RtsTrain, { building: hall, type: 'worker' });
    sim.tick(2);
    expect(sim.world.get(hall, Producer)!.queue.length).toBe(4);
    expect(stockOf(sim.world, 'blue', 'crystal')).toBe(300);
    // One worker and four queued: the limit of 6 leaves room for one more, not two.
    sim.send(RtsTrain, { building: hall, type: 'soldier' });
    sim.send(RtsTrain, { building: hall, type: 'soldier' });
    sim.tick(2);
    expect(sim.world.get(hall, Producer)!.queue).toEqual(['worker', 'worker', 'worker', 'worker', 'soldier']);
    sim.send(RtsCancel, { building: hall });
    sim.tick(2);
    expect(stockOf(sim.world, 'blue', 'crystal')).toBe(300);
    until(sim, () => trained.length > 0, 200);
    expect(trained.length).toBe(1);
    const first = trained[0]!;
    until(sim, () => sim.world.get(first, RtsUnit)!.orders.length === 0, 600);
    expect(sim.world.get(first, Transform)!.position.z).toBeLessThan(-10);
  });
});

describe('fog', () => {
  it('sees circles, keeps what was explored, and is saved', () => {
    const sim = make('field');
    sim.tick(10);
    expect(visibleTo(sim.world, 'blue', 0, 5)).toBe(true);
    expect(visibleTo(sim.world, 'blue', 0, 20)).toBe(false);
    expect(visibleTo(sim.world, 'red', 0, 20)).toBe(true);
    sim.send(RtsOrder, { units: [e(sim, 'a')], order: 'move', x: -30, z: -30 });
    until(sim, () => sim.world.get(e(sim, 'a'), RtsUnit)!.orders.length === 0, 900);
    sim.tick(10);
    expect(visibleTo(sim.world, 'blue', -30, -30)).toBe(true);
    sim.send(RtsOrder, { units: [e(sim, 'a')], order: 'move', x: -2, z: 0 });
    until(sim, () => sim.world.get(e(sim, 'a'), RtsUnit)!.orders.length === 0, 900);
    sim.tick(10);
    expect(visibleTo(sim.world, 'blue', -30, -30)).toBe(false);
    expect(exploredBy(sim.world, 'blue', -30, -30)).toBe(true);
    const saved = sim.snapshot();
    const copy = make('field');
    copy.restore(saved);
    expect(exploredBy(copy.world, 'blue', -30, -30)).toBe(true);
    expect(copy.world.resource(RtsFog).sides.length).toBe(2);
  });
});
