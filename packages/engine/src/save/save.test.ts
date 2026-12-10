import { describe, expect, it } from 'vitest';
import { createSim, defineComponent, defineResource, t, type Snapshot } from '../core/index.ts';
import { type Engine } from '../render/index.ts';
import { memoryStorage, saveSlots } from './index.ts';

const Score = defineResource('Score', { points: t.int().state() });
const Thing = defineComponent('Thing', { n: t.int().state() });

function fakeEngine(hash = 'c1') {
  const sim = createSim({ plugins: [{ name: 'g', resources: [Score], components: [Thing] }], content: { hash } });
  const warnings: string[] = [];
  const engine = {
    sim, world: sim.world, content: { hash },
    assets: { warnOnce: (_k: string, m: string) => { warnings.push(m); } },
    restore: async (snap: Snapshot) => sim.restore(snap, { content: 'changed' }),
  } as unknown as Engine;
  return { engine, sim, warnings };
}

describe('save slots', () => {
  it('saves, lists, loads and removes slots of one game, and leaves other keys alone', async () => {
    const storage = memoryStorage();
    storage.setItem('other', 'x');
    const slots = saveSlots({ game: 'g', storage });
    const { engine, sim } = fakeEngine();
    slots.client!(engine);
    sim.world.resource(Score).points = 5;
    sim.tick(3);
    const info = slots.saveGame('quick');
    expect(info).toMatchObject({ slot: 'quick', tick: 3, label: 'tick 3', sameContent: true, damaged: false });
    expect(storage.getItem('display-engine:g:slot:quick')).not.toBeNull();
    sim.world.resource(Score).points = 9;
    sim.tick(2);
    expect((await slots.loadGame('quick')).contentChanged).toBe(false);
    expect(sim.world.tick).toBe(3);
    expect(sim.world.resource(Score).points).toBe(5);
    expect(slots.list().map((s) => s.slot)).toEqual(['quick']);
    slots.remove('quick');
    expect(slots.has('quick')).toBe(false);
    await expect(slots.loadGame('quick')).rejects.toThrow(/empty/);
    expect(storage.getItem('other')).toBe('x');
  });

  it('lists a damaged slot with a warning and never loads it', async () => {
    const storage = memoryStorage();
    storage.setItem('display-engine:g:slot:bad', '{not json');
    const slots = saveSlots({ game: 'g', storage });
    const { engine, warnings } = fakeEngine();
    slots.client!(engine);
    expect(slots.list()).toEqual([expect.objectContaining({ slot: 'bad', damaged: true })]);
    expect(warnings[0]).toMatch(/could not be read/);
    await expect(slots.loadGame('bad')).rejects.toThrow(/damaged/);
  });

  it('says when storage is full, and marks saves from other content', () => {
    const full = { ...memoryStorage(), setItem: () => { const e = new Error('exceeded'); e.name = 'QuotaExceededError'; throw e; } };
    const slots = saveSlots({ game: 'g', storage: full });
    slots.client!(fakeEngine().engine);
    expect(() => slots.saveGame('a')).toThrow(/storage is full/);

    const storage = memoryStorage();
    const old = saveSlots({ game: 'g', storage });
    old.client!(fakeEngine('c1').engine);
    old.saveGame('a');
    const now = saveSlots({ game: 'g', storage });
    now.client!(fakeEngine('c2').engine);
    expect(now.list()[0]!.sameContent).toBe(false);
  });
});
