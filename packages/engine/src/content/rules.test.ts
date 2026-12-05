import { describe, expect, it } from 'vitest';
import { createSim, defineCommand, defineSystem, Name, Origin, t, type Plugin, type Sim } from '../core/index.ts';
import { BossAngry, compileOrThrow, Damaged, Door, Health, SoundPlayed, standIns, TriggerEntered } from './fixtures.ts';
import { LevelState, loadLevel } from './level.ts';
import { findByName, type Content } from './store.ts';

const FILES = {
  'game.kdl': 'game title="Rules"',
  'prefabs.kdl': `
prefab "rat" {
    health hp=5 max=5
}
prefab "gate" {
    door open=#false
}
`,
  'arena.kdl': `
level "arena" {
    spawn "gate" name="gate"
    spawn "rat" name="boss"
    spawn "rat" name="minion"
    spawn "rat" name="hero"
    on "damaged" target="boss" name="boss-hurt" once=#true {
        emit "boss-angry" level=2
        after 2.0 {
            spawn "rat" count=4
            after 0.5 {
                play-sound "late"
            }
        }
        set "gate" {
            door open=#true
        }
        despawn "@by"
    }
    on "trigger-entered" zone="vault" {
        play-sound "alarm"
    }
    on "boss-angry" name="angry" enabled=#false {
        play-sound "never"
    }
    on "sound-played" cue="alarm" {
        enable "angry"
    }
    on "trigger-entered" zone="exit" {
        load-level "two"
    }
}
level "two" {
    spawn "rat" name="lonely"
}
`,
};

/** Test commands: hit an entity by name, or enter a zone. A system turns them into events. */
const Hit = defineCommand('hit', { target: t.str(), by: t.str() });
const Enter = defineCommand('enter', { zone: t.str() });
const driver: Plugin = {
  name: 'driver',
  commands: [Hit, Enter],
  systems: [defineSystem({
    name: 'drive',
    stage: 'step',
    run(world) {
      for (const c of world.commands(Hit)) {
        world.emit(Damaged, { target: findByName(world, c.data.target), by: findByName(world, c.data.by), amount: 1 });
      }
      for (const c of world.commands(Enter)) world.emit(TriggerEntered, { zone: c.data.zone });
    },
  })],
};

function makeSim(content: Content = compileOrThrow(FILES)): Sim {
  const sim = createSim({ content, plugins: [standIns, driver], seed: 3 });
  loadLevel(sim.world, 'arena');
  return sim;
}

function rats(sim: Sim): number {
  return [...sim.world.query(Origin)].filter((e) => sim.world.get(e, Origin)!.prefab === 'rat').length;
}

function record(sim: Sim) {
  const angry: number[] = [];
  const sounds: string[] = [];
  sim.on(BossAngry, (e) => angry.push(e.level));
  sim.on(SoundPlayed, (e) => sounds.push(e.cue));
  return { angry, sounds };
}

describe('level rules (test 9)', () => {
  it('fires only on a matching event, and `once` fires one time', () => {
    const sim = makeSim();
    const seen = record(sim);
    sim.send(Hit, { target: 'minion', by: 'hero' });
    sim.tick(2);
    expect(seen.angry).toEqual([]);
    expect(sim.world.get(findByName(sim.world, 'gate'), Door)!.open).toBe(false);

    sim.send(Hit, { target: 'boss', by: 'hero' });
    sim.tick(2);
    expect(seen.angry).toEqual([2]);
    expect(sim.world.get(findByName(sim.world, 'gate'), Door)!.open).toBe(true);
    expect(findByName(sim.world, 'hero')).toBe(0); // despawn "@by"

    sim.send(Hit, { target: 'boss', by: 'minion' });
    sim.tick(2);
    expect(seen.angry).toEqual([2]);
    expect(findByName(sim.world, 'minion')).not.toBe(0);
  });

  it('runs `after` actions at the right tick, nested ones too', () => {
    const sim = makeSim();
    const seen = record(sim);
    sim.send(Hit, { target: 'boss', by: 'hero' });
    sim.tick(1); // the command arrives in tick 0; the rule fires in tick 0's rules stage
    const fired = sim.world.tick - 1;
    expect(rats(sim)).toBe(2); // boss and minion; hero was despawned
    sim.tick(fired + 120 - sim.world.tick);
    expect(rats(sim)).toBe(2);
    sim.tick(1); // tick fired + 120 runs now
    expect(rats(sim)).toBe(6);
    sim.tick(29);
    expect(seen.sounds).toEqual([]);
    sim.tick(1);
    expect(seen.sounds).toEqual(['late']);
  });

  it('`@field` names the entity of the event that fired the rule', () => {
    const sim = makeSim();
    const minion = findByName(sim.world, 'minion');
    sim.send(Hit, { target: 'boss', by: 'minion' });
    sim.tick(1);
    expect(sim.world.isAlive(minion)).toBe(false);
    expect(findByName(sim.world, 'hero')).not.toBe(0);
  });

  it('enable switches a disabled rule on', () => {
    const sim = makeSim();
    const seen = record(sim);
    sim.send(Hit, { target: 'boss', by: 'hero' });
    sim.tick(2);
    expect(seen.sounds).toEqual([]); // "angry" is disabled
    sim.send(Enter, { zone: 'vault' });
    sim.tick(2); // alarm plays, which enables "angry"
    expect(seen.sounds).toEqual(['alarm']);
    expect(sim.world.resource(LevelState).enabled[2]).toBe(true);
  });

  it('load-level changes the level at the end of the rules stage', () => {
    const sim = makeSim();
    sim.send(Enter, { zone: 'exit' });
    sim.tick(1);
    expect(sim.world.resource(LevelState).level).toBe('two');
    expect([...sim.world.query(Name)].map((e) => sim.world.get(e, Name)!.value)).toEqual(['lonely']);
    expect(sim.world.query(Health).size).toBe(1);
  });
});

describe('rule state is game state (test 10)', () => {
  it('a rule that fired once before a save does not fire after the restore', () => {
    const content = compileOrThrow(FILES);
    const a = makeSim(content);
    a.send(Hit, { target: 'boss', by: 'hero' });
    a.tick(5);
    const snap = JSON.parse(JSON.stringify(a.snapshot()));

    const b = createSim({ content, plugins: [standIns, driver], seed: 3 });
    b.restore(snap);
    const seen = record(b);
    b.send(Hit, { target: 'boss', by: 'minion' });
    b.tick(2);
    expect(seen.angry).toEqual([]);
    expect(findByName(b.world, 'minion')).not.toBe(0);
  });

  it('a pending `after` survives save and restore, and the run matches an unbroken one', () => {
    const content = compileOrThrow(FILES);
    const unbroken = makeSim(content);
    unbroken.send(Hit, { target: 'boss', by: 'hero' });
    unbroken.tick(200);

    const first = makeSim(content);
    first.send(Hit, { target: 'boss', by: 'hero' });
    first.tick(60);
    const snap = JSON.parse(JSON.stringify(first.snapshot()));
    const second = createSim({ content, plugins: [standIns, driver], seed: 3 });
    second.restore(snap);
    second.tick(140);
    expect(rats(second)).toBe(6);
    expect(second.hash()).toBe(unbroken.hash());
  });
});
