// kit-tps in Node (docs/design/E13-third-person-kit.md section 5).

import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { createSim, Transform, type Entity, type Sim } from '../../core/index.ts';
import { compileContent, findByName, loadContent, loadLevel } from '../../content/index.ts';
import { formatError } from '../../content/errors.ts';
import { scenePlugin } from '../../scene/index.ts';
import { physicsPlugin } from '../../physics/index.ts';
import { navPlugin } from '../../nav/index.ts';
import { aiPlugin, Brain } from '../../ai/index.ts';
import { damage, Damaged, Health, kitCommon, PlayerDied } from '../../kit-common/sim/index.ts';
import {
  clipLength, Dodged, kitTps, Melee, meleeAttack, Staggered, Struck, TpsAttack, TpsDodge, TpsLock, TpsMove, TpsPlayer,
} from './index.ts';

const physics = await physicsPlugin();
const nav = await navPlugin();

const CONTENT = `
third-person-camera "follow"
model "fighter" file="" rigged=#true {
    clip "attack" duration=0.8 loop=#false
    clip "hurt" duration=0.5 loop=#false
}
melee-attack "blade" damage=20 reach=1.8 arc=120 hit-from=0.5 hit-to=0.75 cooldown=0.1 duration=0.4
melee-attack "club" damage=10 reach=1.6 arc=100 hit-from=0.5 hit-to=0.7 cooldown=0.1 duration=0.6
prefab "ground" {
    collider "box" {
        size 60 0.1 60
        offset 0 -0.05 0
    }
    nav-grid cell=0.5 radius=0.3 {
        size 60 60
    }
}
prefab "hero" {
    art-model "fighter"
    animator
    character-body radius=0.3 height=1.7
    tps-player camera="follow" speed=5 lock-range=12
    melee attack="blade"
    health hp=100 max=100
    team "hero"
}
prefab "dummy" {
    character-body radius=0.35 height=1.7
    melee attack="club"
    health hp=100 max=100
    team "pit"
}
prefab "rock" {
    character-body radius=0.35 height=1.7
    melee attack="club" stagger=#false
    health hp=100 max=100
    team "pit"
}
prefab "grunt" {
    character-body radius=0.35 height=1.7
    nav-agent "path" speed=3 radius=0.35
    brain "tps-enemy"
    tps-enemy notice=20 rest=0.5 rest-jitter=0 crowd=1 space=3
    melee attack="club"
    health hp=40 max=40 linger=-1
    team "pit"
}
level "duel" {
    spawn "ground"
    spawn "hero" name="hero" {
        at 0 0 0
    }
    spawn "dummy" name="front" {
        at 0 0 1.5
    }
    spawn "dummy" name="behind" {
        at 0 0 -1.5
    }
    spawn "rock" name="rock" {
        at 6 0 6
    }
}
level "lock" {
    spawn "ground"
    spawn "hero" name="hero" {
        at 0 0 0
    }
    spawn "dummy" name="north" {
        at 0 0 -6
    }
    spawn "dummy" name="east" {
        at 4 0 0
    }
    spawn "dummy" name="far" {
        at 0 0 30
    }
}
level "pack" {
    spawn "ground"
    spawn "hero" name="hero" {
        at 0 0 0
    }
    spawn "grunt" name="a" {
        at -4 0 -8
    }
    spawn "grunt" name="b" {
        at 0 0 -8
    }
    spawn "grunt" name="c" {
        at 4 0 -8
    }
}
`;

const PLUGINS = [scenePlugin, physics, nav, aiPlugin(), kitCommon, kitTps];

function make(level: string): Sim {
  const result = compileContent([{ name: 'game', files: [{ path: 'content/test.kdl', text: CONTENT }] }], PLUGINS);
  if (result.content === undefined) throw new Error(result.errors.map(formatError).join('\n'));
  const sim = createSim({ content: loadContent(result.content), plugins: PLUGINS, seed: 1 });
  loadLevel(sim.world, level);
  return sim;
}

const at = (sim: Sim, name: string): Vector3 => sim.world.get(findByName(sim.world, name), Transform)!.position;

describe('the third-person player', () => {
  it('walks from commands and turns to face its way', () => {
    const sim = make('lock');
    const hero = findByName(sim.world, 'hero');
    sim.tick(2);
    sim.send(TpsMove, { x: -1, z: 0 });
    sim.tick(30);
    sim.send(TpsMove, { x: 0, z: 0 });
    sim.tick(5);
    expect(at(sim, 'hero').x).toBeLessThan(-1.5);
    expect(sim.world.get(hero, TpsPlayer)!.facing).toBeCloseTo(-Math.PI / 2, 3);
  });

  it('dodges along a direction, taking no damage at the start, then rests before the next', () => {
    const sim = make('lock');
    const w = sim.world;
    const hero = findByName(w, 'hero');
    sim.tick(2);
    const dodges: Entity[] = [];
    sim.on(Dodged, (e) => dodges.push(e.entity));
    sim.send(TpsDodge, { x: 1, z: 0 });
    sim.tick();
    expect(damage(w, hero, 30)).toBe(0); // guarded
    sim.tick(30);
    // 9 m/s for 0.35 s.
    expect(at(sim, 'hero').x).toBeGreaterThan(2.8);
    expect(at(sim, 'hero').x).toBeLessThan(3.4);
    expect(damage(w, hero, 30)).toBe(30);
    // Within the rest a dodge is ignored; after it, one with no direction steps back from the facing (+z here).
    sim.send(TpsDodge, { x: 1, z: 0 });
    sim.tick(10);
    const x = at(sim, 'hero').x;
    sim.tick(30);
    sim.send(TpsDodge, {});
    sim.tick(30);
    expect(at(sim, 'hero').x).toBeCloseTo(x, 1);
    expect(at(sim, 'hero').z).toBeLessThan(-2.5);
    expect(dodges).toEqual([hero, hero]);
  });
});

describe('melee attacks', () => {
  it('last as long as the model clip, and hit once, inside the window, what stands in the arc', () => {
    const sim = make('duel');
    const w = sim.world;
    const hero = findByName(w, 'hero');
    expect(clipLength(w, hero, 'attack', 9)).toBeCloseTo(0.8, 6);
    expect(clipLength(w, findByName(w, 'front'), 'attack', 0.6)).toBe(0.6);
    sim.tick(2);
    const hits: { tick: number; target: Entity }[] = [];
    sim.on(Struck, (e) => hits.push({ tick: w.tick, target: e.target }));
    const start = w.tick;
    sim.send(TpsAttack, {});
    sim.tick(60);
    // 0.8 s at 60 ticks a second, window from half: the hit lands on tick 24 of the swing.
    expect(hits).toEqual([{ tick: start + 24, target: findByName(w, 'front') }]);
    expect(w.get(findByName(w, 'behind'), Health)!.hp).toBe(100);
    expect(w.get(findByName(w, 'front'), Health)!.hp).toBe(80);
    expect(w.get(hero, Melee)!.swing).toBe(-1);
  });

  it('stagger a fighter and cancel its swing, unless it cannot be staggered', () => {
    const sim = make('duel');
    const w = sim.world;
    const front = findByName(w, 'front');
    const rock = findByName(w, 'rock');
    sim.tick(2);
    const staggered: Entity[] = [];
    sim.on(Staggered, (e) => staggered.push(e.entity));
    // The dummy starts a swing at the hero after the hero's own; the hero's lands first and interrupts it.
    sim.send(TpsAttack, {});
    sim.tick(10);
    expect(meleeAttack(w, front, Math.PI)).toBe(true);
    sim.tick(1);
    expect(w.get(front, Melee)!.swing).toBeGreaterThan(0);
    sim.tick(14);
    expect(staggered).toEqual([front]);
    expect(w.get(front, Melee)!.swing).toBe(-1);
    expect(w.get(front, Melee)!.stun).toBeGreaterThan(0);
    expect(w.get(findByName(w, 'hero'), Health)!.hp).toBe(100);
    // The rock keeps swinging through a hit, and its blow staggers the hero.
    w.get(rock, Transform)!.position.set(0, 0, 1.4);
    w.get(front, Transform)!.position.set(10, 0, 10);
    sim.tick(40);
    expect(meleeAttack(w, rock, Math.PI)).toBe(true);
    sim.send(TpsAttack, {});
    sim.tick(40);
    expect(staggered).toEqual([front, findByName(w, 'hero')]);
    expect(w.get(rock, Health)!.hp).toBe(80);
    expect(w.get(findByName(w, 'hero'), Health)!.hp).toBe(90);
  });
});

describe('target lock', () => {
  it('takes the hostile nearest the aim, relocks when it dies and lets go out of range', () => {
    const sim = make('lock');
    const w = sim.world;
    const hero = findByName(w, 'hero');
    const p = (): number => w.get(hero, TpsPlayer)!.target;
    sim.tick(2);
    // A camera at yaw 0 looks along -z: north.
    sim.send(TpsLock, { yaw: 0 });
    sim.tick();
    expect(p()).toBe(findByName(w, 'north'));
    // The player turns to face it.
    sim.tick(30);
    expect(Math.abs(w.get(hero, TpsPlayer)!.facing)).toBeCloseTo(Math.PI, 2);
    // A second lock lets go; one looking east takes east.
    sim.send(TpsLock, { yaw: 0 });
    sim.tick();
    expect(p()).toBe(0);
    sim.send(TpsLock, { yaw: -Math.PI / 2 });
    sim.tick();
    expect(p()).toBe(findByName(w, 'east'));
    // East dies: the next nearest within range is taken; the far one never is.
    w.get(findByName(w, 'east'), Health)!.hp = 1;
    w.get(findByName(w, 'east'), Health)!.dead = true;
    sim.tick();
    expect(p()).toBe(findByName(w, 'north'));
    // North walks away past 1.5 times the range.
    w.get(findByName(w, 'north'), Transform)!.position.set(0, 0, -20);
    sim.tick(3);
    expect(p()).toBe(0);
  });

  it('moves a held lock to the next target right or left, wrapping round', () => {
    const sim = make('lock');
    const w = sim.world;
    const hero = findByName(w, 'hero');
    const p = (): number => w.get(hero, TpsPlayer)!.target;
    sim.tick(2);
    sim.send(TpsLock, { yaw: 0, step: 1 }); // nothing held: a plain lock
    sim.tick();
    expect(p()).toBe(findByName(w, 'north'));
    sim.send(TpsLock, { yaw: 0, step: 1 }); // east is to the camera's right
    sim.tick();
    expect(p()).toBe(findByName(w, 'east'));
    sim.send(TpsLock, { yaw: 0, step: 1 }); // nothing further right: round to the far left
    sim.tick();
    expect(p()).toBe(findByName(w, 'north'));
    sim.send(TpsLock, { yaw: 0, step: -1 }); // nothing left of north: round to the far right
    sim.tick();
    expect(p()).toBe(findByName(w, 'east'));
  });
});

describe('enemy behaviour', () => {
  it('chases, strikes in turns no more than its crowd allows, and kills a player that stands still', () => {
    const sim = make('pack');
    const w = sim.world;
    const names = ['a', 'b', 'c'];
    const seen = new Set<string>();
    let most = 0;
    let died = 0;
    let hurt = 0;
    sim.on(PlayerDied, () => { died++; });
    sim.on(Damaged, (e) => { if (e.entity === findByName(w, 'hero')) hurt++; });
    for (let i = 0; i < 3600 && died === 0; i++) {
      sim.tick();
      let striking = 0;
      for (const n of names) {
        const s = w.get(findByName(w, n), Brain)!.state;
        seen.add(s);
        if (s === 'strike') striking++;
      }
      most = Math.max(most, striking);
    }
    expect([...seen].sort()).toEqual(['chase', 'strike']);
    expect(most).toBe(1);
    expect(hurt).toBe(10);
    expect(died).toBe(1);
  });
});
