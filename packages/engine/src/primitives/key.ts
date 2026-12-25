/** Hashes for cache keys and seeds: FNV-1a in 32 and 64 bits over UTF-8, and JSON that does not depend on key order. */

const OFFSET = 0xcbf29ce484222325n, PRIME = 0x100000001b3n, MASK = 0xffffffffffffffffn;
const utf8 = new TextEncoder();

/** FNV-1a, 64 bits, of a string's UTF-8 bytes, as 16 hexadecimal digits. */
export function fnv1a64(text: string): string {
  let h = OFFSET;
  for (const b of utf8.encode(text)) h = ((h ^ BigInt(b)) * PRIME) & MASK;
  return h.toString(16).padStart(16, '0');
}

/** FNV-1a, 32 bits, of a string's UTF-8 bytes, as an unsigned integer: a seed from a name. */
export function fnv1a32(text: string): number {
  let h = 0x811c9dc5;
  for (const b of utf8.encode(text)) h = Math.imul(h ^ b, 0x01000193);
  return h >>> 0;
}

/** JSON with every object's keys sorted (arrays keep their order; undefined fields are left out, as JSON does). */
export function sortedJson(v: unknown): string {
  return JSON.stringify(v, (_, x) => (x && typeof x === 'object' && !Array.isArray(x) && !ArrayBuffer.isView(x)
    ? Object.fromEntries(Object.keys(x).sort().map(k => [k, (x as Record<string, unknown>)[k]])) : x));
}
