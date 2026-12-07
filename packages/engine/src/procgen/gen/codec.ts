// Results as bytes (E7 design note 3.3): one ArrayBuffer with a JSON header, in which each typed array is replaced by
// a reference, then the arrays' bytes aligned to 8. The same result always gives the same bytes, so "byte-identical"
// is checked on this encoding, and the cache and the workers move results as it.

const TYPES = {
  Float32Array, Float64Array, Int8Array, Int16Array, Int32Array, Uint8Array, Uint16Array, Uint32Array, Uint8ClampedArray,
} as const;
type TypeName = keyof typeof TYPES;
type Typed = InstanceType<(typeof TYPES)[TypeName]>;

interface ArrayRef { $array: TypeName; at: number; length: number }

const align = (n: number): number => (n + 7) & ~7;

function typeName(v: ArrayBufferView): TypeName | undefined {
  const name = v.constructor.name;
  return name in TYPES ? name as TypeName : undefined;
}

/** Encodes a result of plain data and typed arrays. Object keys are written sorted, so key order does not matter. */
export function encodeResult(result: unknown): ArrayBuffer {
  const arrays: Typed[] = [];
  let offset = 0;
  const walk = (v: unknown): unknown => {
    if (ArrayBuffer.isView(v)) {
      const type = typeName(v);
      if (type === undefined) throw new Error(`encodeResult: cannot encode a ${v.constructor.name}`);
      const typed = v as Typed;
      const ref: ArrayRef = { $array: type, at: offset, length: typed.length };
      arrays.push(typed);
      offset = align(offset + typed.byteLength);
      return ref;
    }
    if (Array.isArray(v)) return v.map(walk);
    if (v !== null && typeof v === 'object') {
      const out: Record<string, unknown> = {};
      for (const k of Object.keys(v).sort()) out[k] = walk((v as Record<string, unknown>)[k]);
      return out;
    }
    if (typeof v === 'number' && !Number.isFinite(v)) throw new Error(`encodeResult: cannot encode ${v}`);
    return v;
  };
  const header = new TextEncoder().encode(JSON.stringify(walk(result)));
  const start = align(4 + header.length);
  const buffer = new ArrayBuffer(start + offset);
  new DataView(buffer).setUint32(0, header.length, true);
  new Uint8Array(buffer, 4, header.length).set(header);
  let at = start;
  for (const a of arrays) {
    new Uint8Array(buffer, at, a.byteLength).set(new Uint8Array(a.buffer, a.byteOffset, a.byteLength));
    at = align(at + a.byteLength);
  }
  return buffer;
}

/** Reads back what `encodeResult` wrote. The typed arrays are views on `buffer`. */
export function decodeResult(buffer: ArrayBuffer): unknown {
  const length = new DataView(buffer).getUint32(0, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, length))) as unknown;
  const start = align(4 + length);
  const walk = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(walk);
    if (v !== null && typeof v === 'object') {
      const o = v as Record<string, unknown>;
      if (typeof o['$array'] === 'string') {
        const ref = o as unknown as ArrayRef;
        const Type = TYPES[ref.$array];
        return new Type(buffer, start + ref.at, ref.length);
      }
      const out: Record<string, unknown> = {};
      for (const [k, x] of Object.entries(o)) out[k] = walk(x);
      return out;
    }
    return v;
  };
  return walk(header);
}

/** A 64-bit FNV-1a hash of bytes, as 16 hexadecimal digits: how checks compare encodings made in different places. */
export function hashBytes(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  // Two 32-bit lanes stand in for the 64-bit hash, which would need BigInt.
  let a = 0x811c9dc5, b = 0xcbf29ce4;
  for (let i = 0; i < bytes.length; i++) {
    a = Math.imul(a ^ bytes[i]!, 0x01000193);
    b = Math.imul(b ^ bytes[i]!, 0x01000193) ^ (a >>> 7);
  }
  return (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0');
}
