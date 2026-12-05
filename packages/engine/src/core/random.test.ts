import { describe, expect, it } from 'vitest';
import { Random, Streams, hash32, seedFor } from './random.ts';

describe('random numbers', () => {
  it('hash32 is FNV-1a over UTF-8 parts joined by a zero byte', () => {
    expect(hash32('')).toBe(0x811c9dc5);
    expect(hash32('a')).toBe(0xe40c292c);
    expect(hash32('foobar')).toBe(0xbf9cf968);
    expect(hash32('a', 'b')).not.toBe(hash32('ab'));
    expect(hash32(1, 'x')).toBe(hash32('1', 'x'));
  });

  it('seedFor depends only on its parts', () => {
    expect(seedFor(42, 'level', 'crypt-1')).toBe(seedFor(42, 'level', 'crypt-1'));
    expect(seedFor(42, 'level', 'crypt-1')).not.toBe(seedFor(43, 'level', 'crypt-1'));
  });

  it('give the same numbers from the same seed, all in [0, 1)', () => {
    const a = new Random(7);
    const b = new Random(7);
    for (let i = 0; i < 1000; i++) {
      const x = a.next();
      expect(x).toBe(b.next());
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1);
    }
    expect(new Random(8).next()).not.toBe(new Random(7).next());
  });

  it('continue the same after the state is copied', () => {
    const a = new Random(99);
    a.next();
    const b = new Random(0);
    b.state = a.state;
    expect(b.next()).toBe(a.next());
  });

  it('give whole numbers within bounds', () => {
    const r = new Random(1);
    const seen = new Set<number>();
    for (let i = 0; i < 500; i++) seen.add(r.int(2, 5));
    expect([...seen].sort()).toEqual([2, 3, 4, 5]);
    expect(r.pick([])).toBeUndefined();
  });

  it('seed each named stream from the game seed and its name', () => {
    const s = new Streams(5);
    expect(s.get('loot').next()).toBe(new Random(hash32(5, 'loot')).next());
    const t = new Streams(5);
    t.load(JSON.parse(JSON.stringify(s.save())));
    expect(t.get('loot').next()).toBe(s.get('loot').next());
  });
});
