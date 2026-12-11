// Kits (docs/design/E12-levels-from-maps.md section 3.2, artgen 3D breadth note 4.7): a set of dungeon pieces of fixed
// sizes. The `kit` record holds the dimensions, which colliders come from, and the piece names, which the view draws
// from the kit's model, or as greybox boxes when it has none.

import { defineComponent, defineKind, t, type DataOf } from '../../core/index.ts';

export const KitKind = defineKind('kit', {
  /** Metres per grid cell. */
  cell: t.num(2),
  /** Wall height, metres. */
  height: t.num(3),
  /** Wall thickness, metres. */
  wall: t.num(0.4),
  /** Floor slab thickness, metres. */
  floor: t.num(0.2),
  /** A doorway's opening, metres across and high. */
  doorWidth: t.num(1),
  doorHeight: t.num(2.1),
  /** The double doorway's opening, metres across; 0 when the kit has none, and double doors take a single doorway. */
  doubleWidth: t.num(0),
  /** Where the single door's leaf turns, metres along the door's x from its origin. 0: the opening's -x edge. */
  doorHinge: t.num(0),
  /** The kit's model, generated from its recipe or exported. Empty: greybox pieces. */
  model: t.ref('model'),
  /** The piece names the model holds: `<kind>` or `<kind>_<n>` for a variant. */
  pieces: t.list(t.str(), { value: ['floor', 'wall', 'post', 'doorway', 'door', 'arch', 'ceiling'] }),
  /** Greybox colours. */
  colors: t.struct({ floor: t.color('#6d6a64'), wall: t.color('#4a4640'), door: t.color('#5a3d24') }),
});

export type KitData = DataOf<(typeof KitKind)['schema']>;

/** Draws one kit piece at the entity, following its transform: a door, for one. */
export const KitPiece = defineComponent('KitPiece', {
  kit: t.ref('kit'),
  piece: t.str('door'),
}, { args: ['kit', 'piece'] });

/** The piece kinds of a kit, from artgen's fixed list. */
export const PIECE_KINDS = [
  'floor', 'ceiling', 'wall', 'post', 'doorway', 'door', 'doorway-double', 'door-double', 'arch', 'portcullis',
  'stairs-down', 'stairs-up',
] as const;

/** The kind of a piece name: `wall_2` is a `wall`. */
export function pieceKind(name: string): string {
  return name.replace(/_\d+$/, '');
}

/** The names of a kind's pieces, the plain one first, then its variants in number order. */
export function piecesOf(kit: Pick<KitData, 'pieces'>, kind: string): string[] {
  const out = kit.pieces.filter((n) => pieceKind(n) === kind);
  return out.sort((a, b) => variantOf(a) - variantOf(b));
}

function variantOf(name: string): number {
  const m = /_(\d+)$/.exec(name);
  return m === null ? 1 : Number(m[1]);
}

/** A box about a piece's origin: centre and half sizes, metres. */
export interface PieceBox { cx: number; cy: number; cz: number; hx: number; hy: number; hz: number }

/**
 * The greybox of a piece, as boxes about its origin (artgen note 4.7.3): a floor's top at y = 0, a wall across x with
 * its thickness on z, a doorway as two jambs and a lintel round the opening.
 */
export function greyboxOf(kit: KitData, name: string): PieceBox[] {
  const { cell, height, wall, floor, doorWidth, doorHeight } = kit;
  const jamb = Math.max(0.01, (cell - doorWidth) / 2);
  switch (pieceKind(name)) {
    case 'floor': case 'stairs-down': case 'stairs-up':
      return [{ cx: 0, cy: -floor / 2, cz: 0, hx: cell / 2, hy: floor / 2, hz: cell / 2 }];
    case 'ceiling':
      return [{ cx: 0, cy: height + 0.05, cz: 0, hx: cell / 2, hy: 0.05, hz: cell / 2 }];
    case 'wall':
      return [{ cx: 0, cy: height / 2, cz: 0, hx: cell / 2, hy: height / 2, hz: wall / 2 }];
    case 'post':
      return [{ cx: 0, cy: height / 2, cz: 0, hx: wall / 2 + 0.01, hy: height / 2 + 0.01, hz: wall / 2 + 0.01 }];
    case 'doorway-double': {
      const open = kit.doubleWidth > 0 ? kit.doubleWidth : doorWidth;
      return greyboxOf({ ...kit, doorWidth: open }, 'doorway');
    }
    case 'door-double': {
      const open = kit.doubleWidth > 0 ? kit.doubleWidth : doorWidth;
      return greyboxOf({ ...kit, doorWidth: open }, 'door');
    }
    case 'doorway': case 'arch': case 'portcullis':
      return [
        { cx: -(cell - jamb) / 2, cy: height / 2, cz: 0, hx: jamb / 2, hy: height / 2, hz: wall / 2 },
        { cx: (cell - jamb) / 2, cy: height / 2, cz: 0, hx: jamb / 2, hy: height / 2, hz: wall / 2 },
        { cx: 0, cy: (height + doorHeight) / 2, cz: 0, hx: doorWidth / 2, hy: (height - doorHeight) / 2, hz: wall / 2 },
      ];
    case 'door':
      return [{ cx: 0, cy: doorHeight / 2, cz: 0, hx: doorWidth / 2 - 0.02, hy: doorHeight / 2 - 0.01, hz: wall / 4 }];
    default:
      return [{ cx: 0, cy: 0.5, cz: 0, hx: 0.5, hy: 0.5, hz: 0.5 }];
  }
}
