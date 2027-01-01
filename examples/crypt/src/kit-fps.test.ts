// The kit's two first-person modules together in Node (docs/design/E11-first-person-kit.md section 6).

import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { createSim, Transform, type Sim } from 'display-engine/core';
import { compileContent, findByName, formatError, loadContent, loadLevel } from 'display-engine/content';
import { scenePlugin } from 'display-engine/scene';
import { physicsPlugin } from 'display-engine/physics';
import { navPlugin } from 'display-engine/nav';
import { aiPlugin, Brain } from 'display-engine/ai';
import { Armed, Damaged, Door, Health, kitCommon, Shot } from 'display-engine/kit-common/sim';
import { kitFpsEnemy } from 'display-engine/kit-fps-enemy/sim';
import { FpsFire, FpsMove, FpsSwitch, FpsUse, kitFpsPlayer, PlayerDied } from 'display-engine/kit-fps-player/sim';

const physics = await physicsPlugin();
const nav = await navPlugin();

const CONTENT = `
first-person-camera "eyes" eye-height=1.4
weapon "pistol" mode="hitscan" damage=50 range=30 cooldown=0.3 loudness=20
weapon "silent" mode="hitscan" damage=50 range=30 cooldown=0.3
weapon "claws" mode="hitscan" damage=10 range=1.6 cooldown=0.5
prefab "ground" {
    shape "plane" {
        size 40 0 40
    }
    collider "box" {
        size 40 0.1 40
        offset 0 -0.1 0
    }
    nav-grid cell=0.5 radius=0.3 {
        size 40 40
    }
}
prefab "wall" {
    shape "box" {
        size 10 3 0.4
    }
    collider
}
prefab "hero" {
    character-body radius=0.3 height=1.7
    fps-player camera="eyes" speed=4 reach=2
    health hp=100 max=100
    team "heroes"
    armed weapon="pistol"
    arsenal "silent"
    collector
    noticeable eye=1.4
}
prefab "ghoul" {
    character-body radius=0.3 height=1.7
    nav-agent "path" speed=3 radius=0.3 accel=20
    sight range=12 fov=120 eye=1.5 every=2
    hearing range=25
    brain "fps-enemy"
    fps-enemy give-up=3 alert=6 aim-error=0
    health hp=100 max=100 linger=-1
    team "crypt"
    armed weapon="claws"
}
prefab "gate" {
    rigid-body "kinematic"
    collider "box" {
        size 2 2.5 0.3
    }
    door lift=2 time=0.5
}
level "arena" {
    spawn "ground"
    spawn "hero" name="hero" {
        at 0 0 0
        facing 180
    }
    spawn "ghoul" name="ghoul" {
        at 0 0 -10
    }
    spawn "ghoul" name="friend" {
        at 4 0 -12
        facing 180
    }
}
level "behind" {
    spawn "ground"
    spawn "wall" {
        at 0 0 -5
    }
    spawn "hero" name="hero" {
        at 0 0 0
        facing 180
    }
    spawn "ghoul" name="ghoul" {
        at 0 0 -10
    }
    spawn "gate" name="gate" {
        at 6 0 0
    }
}
`;

const PLUGINS = [scenePlugin, physics, nav, aiPlugin(), kitCommon, kitFpsEnemy, kitFpsPlayer];

function make(level: string): Sim {
  const result = compileContent([{ name: 'game', files: [{ path: 'content/test.kdl', text: CONTENT }] }], PLUGINS);
  if (result.content === undefined) throw new Error(result.errors.map(formatError).join('\n'));
  const sim = createSim({ content: loadContent(result.content), plugins: PLUGINS, seed: 1 });
  loadLevel(sim.world, level);
  return sim;
}

const state = (sim: Sim, name: string): string => sim.world.get(findByName(sim.world, name), Brain)!.state;

describe('the first-person player', () => {
  it('walks from commands, and fires from its rig eye height along the aim', () => {
    const sim = make('behind');
    const w = sim.world;
    const hero = findByName(w, 'hero');
    sim.tick(2);
    sim.send(FpsMove, { x: 1, z: 0 });
    sim.tick(30);
    sim.send(FpsMove, { x: 0, z: 0 });
    sim.tick(10);
    expect(w.get(hero, Transform)!.position.x).toBeGreaterThan(1.5);
    const points: Vector3[] = [];
    sim.on(Shot, (e) => points.push(e.point));
    sim.send(FpsFire, { yaw: 0, pitch: 0 });
    sim.tick();
    // The wall at z = -5 stops the shot, 1.4 m up: the rig's eye height.
    expect(points).toHaveLength(1);
    expect(points[0]!.z).toBeCloseTo(-4.8, 1);
    expect(points[0]!.y).toBeCloseTo(1.4, 2);
  });

  it('switches weapons by slot and by step', () => {
    const sim = make('behind');
    const w = sim.world;
    const hero = findByName(w, 'hero');
    sim.tick(2);
    sim.send(FpsSwitch, { slot: 2, step: 0 });
    sim.tick();
    expect(w.get(hero, Armed)!.weapon).toBe('silent');
    sim.send(FpsSwitch, { slot: 0, step: 1 });
    sim.tick();
    expect(w.get(hero, Armed)!.weapon).toBe('pistol');
    sim.send(FpsSwitch, { slot: 5, step: 0 });
    sim.tick();
    expect(w.get(hero, Armed)!.weapon).toBe('pistol');
  });

  it('opens a door it looks at within reach', () => {
    const sim = make('behind');
    const w = sim.world;
    sim.tick(2);
    sim.send(FpsMove, { x: 1, z: 0 });
    sim.tick(60);
    sim.send(FpsMove, { x: 0, z: 0 });
    sim.tick(5);
    sim.send(FpsUse, { yaw: -Math.PI / 2, pitch: -0.3 });
    sim.tick(40);
    expect(w.get(findByName(w, 'gate'), Door)!.open).toBe(true);
  });
});

describe('enemy behaviour', () => {
  it('chases what it sees, attacks within range, and stands down when its target dies', () => {
    const sim = make('arena');
    const w = sim.world;
    const seen: string[] = [];
    const log = (): void => { const s = state(sim, 'ghoul'); if (seen.at(-1) !== s) seen.push(s); };
    let hurt = 0;
    let died = 0;
    sim.on(Damaged, (e) => { if (e.entity === findByName(w, 'hero')) hurt++; });
    sim.on(PlayerDied, () => { died++; });
    for (let i = 0; i < 1200 && died === 0; i++) { sim.tick(); log(); }
    expect(seen).toEqual(['idle', 'chase', 'attack']);
    expect(hurt).toBe(10);
    expect(died).toBe(1);
    sim.tick(3);
    expect(state(sim, 'ghoul')).toBe('idle');
  });

  it('chases a shot it hears through a wall', () => {
    const sim = make('behind');
    const w = sim.world;
    sim.tick(5);
    expect(state(sim, 'ghoul')).toBe('idle');
    // Shooting the wall: the ghoul behind it cannot see the hero but hears the shot.
    sim.send(FpsFire, { yaw: 0, pitch: 0 });
    sim.tick(3);
    expect(state(sim, 'ghoul')).toBe('chase');
    expect(w.get(findByName(w, 'ghoul'), Health)!.hp).toBe(100);
  });

  it('goes after what hurt it even when it cannot see it, and alerts its friends', () => {
    const sim = make('arena');
    const w = sim.world;
    const ghoul = findByName(w, 'ghoul');
    // Turn the ghouls away from the hero, so they cannot see it, and give the hero a silent weapon.
    w.get(findByName(w, 'hero'), Armed)!.weapon = 'silent';
    w.get(ghoul, Transform)!.rotation.set(0, 1, 0, 0);
    w.get(findByName(w, 'friend'), Transform)!.rotation.set(0, 1, 0, 0);
    sim.tick(3);
    expect(state(sim, 'ghoul')).toBe('idle');
    sim.send(FpsFire, { yaw: 0, pitch: -Math.atan2(0.1, 10) });
    sim.tick(4);
    expect(w.get(ghoul, Health)!.hp).toBe(50);
    expect(state(sim, 'ghoul')).toBe('chase');
    expect(state(sim, 'friend')).toBe('chase');
  });
});
