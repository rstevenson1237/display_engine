// Solid shapes for the arena's models: bodies drawn through a row of rings, and a list of corners that becomes the parts of a model.

import { Vector3 } from 'three';
import { type ModelPart } from 'display-engine/contracts/model';

export type Vec = readonly [number, number, number];
/** How much a corner follows each bone, by name. They add up to 1. */
export type Follow = Readonly<Record<string, number>>;

export interface Corner { at: Vec; color: number; follow: Follow }

/** A slice of a body: an ellipse round `at`, square to `axis`. */
export interface Ring {
  at: Vec;
  /** Half its width along x, and half its other width. */
  wide: number;
  deep: number;
  color: number;
  /** The colour from here on, where a new one begins at a sharp edge. */
  then?: number;
  follow: Follow | ((angle: number, at: Vec) => Follow);
  /** Left out, it runs from the ring before to the ring after. */
  axis?: Vec;
  /** Metres that each corner is moved along the axis, for a ragged hem. */
  ragged?: (side: number) => number;
}

/** Blends two colours. Two that are the same give that same colour. */
export function blend(a: number, b: number, share: number): number {
  const part = (shift: number): number => {
    const from = (a >> shift) & 255, to = (b >> shift) & 255;
    return Math.round(from + (to - from) * share) << shift;
  };
  return part(16) | part(8) | part(0);
}

export const vec = (v: Vec): Vector3 => new Vector3(v[0], v[1], v[2]);
export const plain = (v: Vector3): Vec => [v.x, v.y, v.z];
export const between = (a: Vec, b: Vec, share: number): Vec => [a[0] + (b[0] - a[0]) * share, a[1] + (b[1] - a[1]) * share, a[2] + (b[2] - a[2]) * share];

/** Triangles of one surface, gathered corner by corner. */
export class Solid {
  readonly corners: Corner[] = [];

  /** One triangle, anticlockwise as seen from outside. One without an area is left out. */
  triangle(a: Corner, b: Corner, c: Corner): void {
    const u = vec(b.at).sub(vec(a.at)), v = vec(c.at).sub(vec(a.at));
    if (u.cross(v).lengthSq() < 1e-14) return;
    this.corners.push(a, b, c);
  }

  /** Joins slices that have the same number of corners. The first and the last are closed. */
  slices(slices: readonly { before: Corner[]; after: Corner[] }[]): void {
    const count = slices[0]!.before.length;
    for (let s = 0; s + 1 < slices.length; s++) {
      const low = slices[s]!.after, high = slices[s + 1]!.before;
      for (let i = 0; i < count; i++) {
        const j = (i + 1) % count;
        this.triangle(low[i]!, high[j]!, low[j]!);
        this.triangle(low[i]!, high[i]!, high[j]!);
      }
    }
    const first = slices[0]!.after, last = slices.at(-1)!.before;
    for (let i = 1; i + 1 < count; i++) {
      this.triangle(first[0]!, first[i]!, first[i + 1]!);
      this.triangle(last[0]!, last[i + 1]!, last[i]!);
    }
  }

  /** A body through a row of rings. `place` moves each corner afterwards. */
  body(rings: readonly Ring[], sides: number, place: (at: Vec) => Vec = (at) => at): void {
    this.slices(rings.map((ring, r) => {
      const from = rings[Math.max(0, r - 1)]!.at, to = rings[Math.min(rings.length - 1, r + 1)]!.at;
      const axis = (ring.axis === undefined ? vec(to).sub(vec(from)) : vec(ring.axis)).normalize();
      const across = new Vector3(1, 0, 0);
      if (Math.abs(axis.x) > 0.9) across.set(0, 0, -1);
      across.addScaledVector(axis, -across.dot(axis)).normalize();
      const other = across.clone().cross(axis);
      const corners = Array.from({ length: sides }, (_, i) => {
        const angle = (i / sides) * Math.PI * 2;
        const at = plain(vec(ring.at).addScaledVector(across, ring.wide * Math.cos(angle)).addScaledVector(other, ring.deep * Math.sin(angle))
          .addScaledVector(axis, ring.ragged?.(i) ?? 0));
        return { at: place(at), follow: typeof ring.follow === 'function' ? ring.follow(angle, at) : ring.follow };
      });
      return { before: corners.map((c) => ({ ...c, color: ring.color })), after: corners.map((c) => ({ ...c, color: ring.then ?? ring.color })) };
    }));
  }

  /** The part of a model that these triangles are. Neighbours that meet at less than `crease` degrees are lit as one round shape. */
  part(surface: string, bones: readonly string[], scale: number, crease: number): ModelPart {
    const key = (at: Vec): string => at.map((v) => Math.round(v * 1e4)).join();
    const faces: Vector3[] = [];
    const around = new Map<string, Vector3[]>();
    for (let i = 0; i < this.corners.length; i += 3) {
      const [a, b, c] = [vec(this.corners[i]!.at), vec(this.corners[i + 1]!.at), vec(this.corners[i + 2]!.at)] as [Vector3, Vector3, Vector3];
      const face = b.sub(a).cross(c.sub(a));
      faces.push(face);
      for (let k = 0; k < 3; k++) {
        const at = key(this.corners[i + k]!.at);
        around.set(at, [...(around.get(at) ?? []), face]);
      }
    }
    const least = Math.cos((crease * Math.PI) / 180);
    const normals = this.corners.flatMap((corner, i) => {
      const own = faces[Math.floor(i / 3)]!, sum = new Vector3();
      for (const f of around.get(key(corner.at))!) if (f.dot(own) >= least * f.length() * own.length()) sum.add(f);
      return sum.normalize().toArray();
    });
    return {
      positions: this.corners.flatMap((c) => c.at.map((v) => v * scale)), triangles: this.corners.map((_, i) => i), normals,
      color: this.corners.map((c) => c.color), surface,
      skin: { bones, weights: this.corners.flatMap((c) => bones.map((b) => c.follow[b] ?? 0)) },
    };
  }
}
