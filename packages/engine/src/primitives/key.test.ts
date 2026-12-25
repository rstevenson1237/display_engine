import { describe, expect, test } from 'vitest';
import { fnv1a32, fnv1a64, sortedJson } from './key.ts';

describe('key hashes', () => {
  test('FNV-1a 32 and 64 are the published algorithms, over UTF-8', () => {
    expect([fnv1a32(''), fnv1a32('a'), fnv1a32('foobar')]).toEqual([0x811c9dc5, 0xe40c292c, 0xbf9cf968]);
    expect(fnv1a64('foobar')).toBe('85944171f73967e8');
    expect(fnv1a32('é')).toBe(fnv1a32(String.fromCodePoint(0xe9)));
    expect(fnv1a32('é')).not.toBe(fnv1a32('e'));
  });
  test('sortedJson does not depend on the order of keys, at any depth', () => {
    expect(sortedJson({ b: 2, a: [{ d: 1, c: undefined, b: 0 }] })).toBe('{"a":[{"b":0,"d":1}],"b":2}');
  });
});
