import { describe, expect, it } from 'vitest';
import { canonicalJson, fnv64 } from './snapshot.ts';

describe('canonical JSON and the state hash', () => {
  it('sorts keys and drops spaces', () => {
    expect(canonicalJson({ b: 1, a: [true, null, 'x'], c: { z: 0, y: -0 } })).toBe('{"a":[true,null,"x"],"b":1,"c":{"y":0,"z":0}}');
  });

  it('refuses numbers that are not finite', () => {
    expect(() => canonicalJson({ a: Number.NaN })).toThrow(/finite/);
  });

  it('fnv64 matches FNV-1a 64-bit reference values', () => {
    expect(fnv64('')).toBe('cbf29ce484222325');
    expect(fnv64('a')).toBe('af63dc4c8601ec8c');
    expect(fnv64('foobar')).toBe('85944171f73967e8');
  });
});
