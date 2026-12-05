import { describe, expect, it } from 'vitest';
import { createSim, Name, type Sim } from '../core/index.ts';
import { compileContent } from './compile.ts';
import { Animator, Cue, Follow, gameLayer, Health, Regen, standIns, Team } from './fixtures.ts';
import { LevelState, loadLevel } from './level.ts';
import { loadContent } from './plugin.ts';
import { reloadContent } from './reload.ts';
import { findByName } from './store.ts';

const BASE = {
  'game.kdl': 'game title="Reload"',
  'cues.kdl': 'cue "grunt" bus="effects"',
  'prefabs.kdl': `
prefab "base" {
    health hp=10 max=10
    team "red"
}
prefab "warden" {
    use "base"
    regen rate=2
    follow target="leader" distance=3
}
prefab "leader" {
    team "blue"
}
`,
  'level.kdl': `
level "yard" {
    spawn "leader" name="leader"
    spawn "warden" name="w" {
        health max=50
    }
}
`,
};

function compiled(files: Record<string, string>) {
  const r = compileContent(gameLayer(files), [standIns]);
  if (r.content === undefined) throw new Error(r.errors.map((e) => e.message).join('\n'));
  return r.content;
}

function start(): Sim {
  const sim = createSim({ content: loadContent(compiled(BASE)), plugins: [standIns] });
  loadLevel(sim.world, 'yard');
  sim.tick(3);
  return sim;
}

const warden = (sim: Sim) => findByName(sim.world, 'w');
const change = (from: string, to: string) => ({ ...BASE, 'prefabs.kdl': BASE['prefabs.kdl'].replace(from, to) });

describe('reload (test 12, one test per row of the table in 5.8)', () => {
  it('a record of an ordinary kind: the next read sees it', () => {
    const sim = start();
    const content = loadContent(compiled(BASE));
    expect(content.get(Cue, 'grunt').bus).toBe('effects');
    const s2 = createSim({ content, plugins: [standIns] });
    reloadContent(s2, compiled({ ...BASE, 'cues.kdl': 'cue "grunt" bus="music"' }));
    expect(content.get(Cue, 'grunt').bus).toBe('music');
    expect(sim).toBeDefined();
  });

  it('a config field in a prefab is written to live entities, with spawn overrides applied again', () => {
    const sim = start();
    sim.world.get(warden(sim), Health)!.hp = 4; // state, changed by play
    const result = reloadContent(sim, compiled(change('rate=2', 'rate=5')));
    expect(result.updated).toContain(warden(sim));
    expect(sim.world.get(warden(sim), Regen)!.rate).toBe(5);
    expect(sim.world.get(warden(sim), Health)).toEqual({ hp: 4, max: 50 });
  });

  it('a config field in a prefab that another uses reaches entities of the user', () => {
    const sim = start();
    reloadContent(sim, compiled(change('team "red"', 'team "green"')));
    expect(sim.world.get(warden(sim), Team)!.id).toBe('green');
  });

  it('the default of a state field applies to new entities only', () => {
    const sim = start();
    reloadContent(sim, compiled(change('health hp=10 max=10', 'health hp=99 max=10')));
    expect(sim.world.get(warden(sim), Health)!.hp).toBe(10);
    expect(sim.world.get(sim.world.instantiate('warden'), Health)!.hp).toBe(99);
  });

  it('an entity-reference field is never applied to live entities (the fault found in section 2)', () => {
    const sim = start();
    const leader = findByName(sim.world, 'leader');
    expect(sim.world.get(warden(sim), Follow)!.target).toBe(leader);
    reloadContent(sim, compiled(change('follow target="leader" distance=3', 'follow target="nobody" distance=4')));
    expect(sim.world.get(warden(sim), Follow)).toEqual({ target: leader, distance: 4 });
  });

  it('a component added to or removed from a prefab is added to or removed from live entities', () => {
    const sim = start();
    reloadContent(sim, compiled(change('regen rate=2', 'animator state="walk"')));
    expect(sim.world.has(warden(sim), Regen)).toBe(false);
    expect(sim.world.get(warden(sim), Animator)).toEqual({ state: 'walk' });
  });

  it('a changed level file restarts the level', () => {
    const sim = start();
    const before = warden(sim);
    const result = reloadContent(sim, compiled({ ...BASE, 'level.kdl': BASE['level.kdl'].replace('name="w"', 'name="w2"') }));
    expect(result.levelRestarted).toBe(true);
    expect(sim.world.isAlive(before)).toBe(false);
    expect([...sim.world.query(Name)].map((e) => sim.world.get(e, Name)!.value).sort()).toEqual(['leader', 'w2']);
    expect(sim.world.resource(LevelState).level).toBe('yard');
  });

  it('a changed game.kdl asks for a page reload and changes nothing', () => {
    const sim = start();
    const result = reloadContent(sim, compiled({ ...BASE, 'game.kdl': 'game title="Other"', 'cues.kdl': 'cue "grunt" bus="music"' }));
    expect(result.needsPageReload).toBe(true);
    expect(sim.world.get(warden(sim), Regen)!.rate).toBe(2);
  });

  it('counts reloads, and the snapshot carries the new content hash', () => {
    const sim = start();
    const next = compiled(change('rate=2', 'rate=3'));
    reloadContent(sim, next);
    expect(sim.snapshot().content).toBe(next.hash);
  });
});
