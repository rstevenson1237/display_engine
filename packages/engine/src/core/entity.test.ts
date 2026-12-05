import { describe, expect, it } from 'vitest';
import { Entities, generationOf, indexOf, makeId } from './entity.ts';

describe('entity ids', () => {
  it('pack an index and a generation into 32 bits', () => {
    const id = makeId(5, 4095);
    expect(indexOf(id)).toBe(5);
    expect(generationOf(id)).toBe(4095);
    expect(id).toBeGreaterThan(0);
  });

  it('never make id 0 alive, and fail a stale id after its index is reused (7.1 test 2)', () => {
    const ents = new Entities();
    expect(ents.isAlive(0)).toBe(false);
    const a = ents.allocate();
    expect(indexOf(a)).toBe(1);
    ents.free(a);
    expect(ents.isAlive(a)).toBe(false);
    const b = ents.allocate();
    expect(indexOf(b)).toBe(indexOf(a));
    expect(b).not.toBe(a);
    expect(ents.isAlive(a)).toBe(false);
    expect(ents.isAlive(b)).toBe(true);
  });

  it('reuse the most recently freed index first', () => {
    const ents = new Entities();
    const [a, b, c] = [ents.allocate(), ents.allocate(), ents.allocate()];
    ents.free(a);
    ents.free(c);
    expect(indexOf(ents.allocate())).toBe(indexOf(c));
    expect(indexOf(ents.allocate())).toBe(indexOf(a));
    expect(ents.isAlive(b)).toBe(true);
  });

  it('hand out the same ids after a save and load', () => {
    const one = new Entities();
    for (let i = 0; i < 10; i++) one.allocate();
    one.free(makeId(3, 0));
    one.free(makeId(7, 0));
    const two = new Entities();
    two.load(JSON.parse(JSON.stringify(one.save())));
    expect(two.count).toBe(one.count);
    for (let i = 0; i < 5; i++) expect(two.allocate()).toBe(one.allocate());
  });
});
