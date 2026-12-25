// crypt-kit base.v1 (r1) — template: a kit of modular dungeon pieces (A4d, docs/BREADTH3D.md §4.7). One model holds every
// piece the brief's `kit` block lists (floor, wall, post, doorway, door, …, with their variants), each a root node of
// `crypt-kit.kit.glb` at its own origin, all in one texture: the level builder places them on the grid by their origins.
// The pieces are built side by side along x in the model frame (x across a wall's cell, y the room side, z up), each spec
// naming its piece with `bone`; a door's leaf is a `hinge` joint under its piece, a portcullis's gate a `slide`.
//
// Seams: every wall, doorway and arch ends in the same `profile` (a rectangle `wall` thick and `height` tall, with the same
// mortar rows), and every floor and stair edge in the same slab. Change the costume freely (materials, stones, the door),
// but build each piece's ends from the shared helpers: `kit-seams` fails when two joining pieces' ends differ. The
// dimensions come from the brief; the cell must be a whole number of voxels (`ctx.lib.kit.layout` refuses it otherwise).
// The sprite is a sample room (a 3 × 3 floor, walls, posts, a doorway with its door, stairs) for the review.
export const meta = { brief: 'crypt-kit', pass: 'r1', notes: 'template kit (dungeon pieces)', mirror: false };

/** One model unit in metres, and the voxels per unit. */
const UNIT = 0.1, K = 2;

/** How far a post's faces stand out from the walls' (model units: 5 mm). */
const PROUD = 0.05;

/** The kit's dimensions in model units, and the openings sized from them. */
function dims(ctx) {
  const kb = ctx.brief.kit ?? ctx.lib.kit.DEFAULT, u = m => m / UNIT;
  const C = u(kb.cell), H = u(kb.height), T = u(kb.wall), F = u(kb.floor);
  // a door's opening: half a cell wide, most of the height; a double one wider
  const ow = Math.round(Math.min(C * 0.5, C - 2 * T - 2)), ow2 = Math.round(Math.min(C * 0.75, C - T - 1)), oh = Math.round(Math.min(H * 0.7, H - 3));
  return { kb, C, H, T, F, ow, ow2, oh, gap: Math.max(10, C / 2) };
}

// distance helpers (model units)
const box = (x, y, z, cx, cy, cz, hx, hy, hz) => {
  const qx = Math.abs(x - cx) - hx, qy = Math.abs(y - cy) - hy, qz = Math.abs(z - cz) - hz;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0);
};

/**
 * The shared wall: a slab `T` thick and `H` tall spanning the cell, with an opening cut by `hole(x, y, z)` (a distance,
 * negative inside the opening). Every wall-like piece is built by this one function, so their ends match.
 */
function profile(d, O, hole) {
  const [ox, oy, oz] = O, { C, H, T } = d;
  return (x, y, z) => {
    const wall = box(x, y, z, ox, oy, oz + H / 2, C / 2, T / 2, H / 2);
    return hole ? Math.max(wall, -hole(x, y, z)) : wall;
  };
}

/** Mortar rows and joints on a wall (slabs recolour the stone they cross): the same rows on every wall-like piece. */
function mortar(d, O, variant) {
  const [ox, oy, oz] = O, { C, H, T } = d, course = 5, out = [];
  // the block length divides the cell, so the joints at both ends match on every piece
  const block = variant === 2 ? C / 4 : C / 5;
  for (let z = course; z < H - 0.5; z += course) out.push({ type: 'slab', name: 'mortar', x: ox - C / 2, y: oy - T / 2 - 0.5, z: oz + z - 0.25, w: C, d: T + 1, h: 0.5, mat: 'dirt' });
  for (let i = 0, z = 0; z < H - 0.5; i++, z += course) {
    const shift = i % 2 ? block / 2 : 0;
    for (let x = -C / 2 + shift + block; x < C / 2 - 0.5; x += block) out.push({ type: 'slab', name: 'joint', x: ox + x - 0.25, y: oy - T / 2 - 0.5, z: oz + z, w: 0.5, d: T + 1, h: Math.min(course, H - z), mat: 'dirt' });
  }
  return out;
}

/** The shared floor slab: the cell, `F` thick, its top at 0, with a joint cross through its middle. */
function slab(d, O, top = (x, y) => 0, under) {
  const [ox, oy, oz] = O, { C, F } = d;
  return {
    fn: (x, y, z) => {
      const t = top(x - ox, y - oy), side = Math.max(Math.abs(x - ox) - C / 2, Math.abs(y - oy) - C / 2);
      const below = under ? under(y - oy) : t - F;
      return Math.max(side, z - oz - t, below - (z - oz));
    },
    joints: [
      { type: 'slab', name: 'joint', x: ox - 0.25, y: oy - C / 2, z: oz - 40 * F, w: 0.5, d: C, h: 80 * F, mat: 'dirt' },
      { type: 'slab', name: 'joint', x: ox - C / 2, y: oy - 0.25, z: oz - 40 * F, w: C, d: 0.5, h: 80 * F, mat: 'dirt' },
    ],
  };
}

/** The specs of one piece at origin `O` (bind pose: doors closed), each naming its piece (or leaf) with `bone`. */
function pieceSpecs(d, p, O) {
  const [ox, oy, oz] = O, { C, H, T, F, ow, ow2, oh } = d, out = [], put = (bone, s) => out.push({ ...s, bone });
  const wallBox = [ox - C / 2, oy - T / 2, oz, ox + C / 2, oy + T / 2, oz + H];
  const opening = w => (x, y, z) => box(x, y, z, ox, oy, oz + oh / 2 - 1, w / 2, T, oh / 2 + 1);
  const archHole = (x, y, z) => {
    const r = ow / 2, spring = oz + oh - r, lo = oz - 2;
    return Math.min(box(x, y, z, ox, oy, (lo + spring) / 2, r, T, (spring - lo) / 2), Math.max(Math.hypot(x - ox, z - spring) - r, Math.abs(y - oy) - T));
  };
  const wallLike = (hole, lintel) => {
    put(p.name, { type: 'sdf', name: 'wall', mat: 'stone', bbox: wallBox, fn: profile(d, O, hole) });
    for (const s of mortar(d, O, p.variant)) put(p.name, s);
    if (lintel) put(p.name, { type: 'slab', name: 'lintel', x: ox - lintel / 2 - 1, y: oy - T / 2 - 0.5, z: oz + oh, w: lintel + 2, d: T + 1, h: 2, mat: 'wood' });
  };
  const leaf = (bone, x0, x1) => {
    const w = x1 - x0, h = oh - 0.5;
    put(bone, { type: 'box', name: 'leaf', mat: 'wood', x: x0, y: oy - 0.75, z: oz, w, d: 1.5, h });
    for (const z of [h * 0.2, h * 0.75]) put(bone, { type: 'slab', name: 'band', mat: 'metal', x: x0, y: oy - 1, z: oz + z, w, d: 2, h: 1 });
  };
  switch (p.kind) {
    case 'floor': case 'ceiling': {
      const lift = p.kind === 'ceiling' ? H + F : 0, s = slab(d, [ox, oy, oz + lift]);
      put(p.name, { type: 'sdf', name: p.kind, mat: 'stone', bbox: [ox - C / 2, oy - C / 2, oz + lift - F, ox + C / 2, oy + C / 2, oz + lift], fn: s.fn });
      for (const j of s.joints) put(p.name, { ...j, z: oz + lift - F, h: F });
      // variants: a few worn flags, away from the edges
      if (p.variant > 1) for (const [fx, fy] of [[-1, -1], [1, 1], [p.variant % 2 ? -1 : 1, p.variant % 2 ? 1 : -1]].slice(0, p.variant)) {
        put(p.name, { type: 'slab', name: 'worn', mat: 'dirt', x: ox + fx * C / 4 - C / 8, y: oy + fy * C / 4 - C / 8, z: oz + lift - 0.5, w: C / 4, d: C / 4, h: 0.5 });
      }
      break;
    }
    case 'wall': {
      // variant 3: a shallow niche on the room side
      const hole = p.variant === 3 ? (x, y, z) => box(x, y, z, ox, oy + T / 2, oz + H * 0.45, C * 0.15, T * 0.3, H * 0.2) : undefined;
      wallLike(hole);
      break;
    }
    case 'post':
      // the core stands a little proud of the walls beside it (faces in one plane flicker); as an sdf it fills the same voxels
      put(p.name, {
        type: 'sdf', name: 'post', mat: 'stone', bbox: [ox - T / 2 - PROUD, oy - T / 2 - PROUD, oz, ox + T / 2 + PROUD, oy + T / 2 + PROUD, oz + H],
        fn: (x, y, z) => box(x, y, z, ox, oy, oz + H / 2, T / 2 + PROUD, T / 2 + PROUD, H / 2),
      });
      put(p.name, { type: 'box', name: 'base', mat: 'stone', x: ox - T / 2 - 1, y: oy - T / 2 - 1, z: oz, w: T + 2, d: T + 2, h: 2 });
      put(p.name, { type: 'box', name: 'capital', mat: 'stone', x: ox - T / 2 - 1, y: oy - T / 2 - 1, z: oz + H - 2, w: T + 2, d: T + 2, h: 2 });
      break;
    case 'doorway': wallLike(opening(ow), ow); break;
    case 'doorway-double': wallLike(opening(ow2), ow2); break;
    case 'arch': wallLike(archHole); break;
    case 'portcullis':
      wallLike(opening(ow), ow);
      for (let x = -ow / 2 + 1.5; x < ow / 2 - 1; x += 3) put(`${p.name}_gate`, { type: 'box', name: 'bar', mat: 'metal', x: ox + x - 0.5, y: oy - 0.5, z: oz, w: 1, d: 1, h: oh - 0.5 });
      put(`${p.name}_gate`, { type: 'box', name: 'rail', mat: 'metal', x: ox - ow / 2 + 0.5, y: oy - 0.5, z: oz + oh * 0.5, w: ow - 1, d: 1, h: 1 });
      break;
    case 'door': leaf(`${p.name}_leaf`, ox - ow / 2 + 0.5, ox + ow / 2 - 0.5); break;
    case 'door-double':
      leaf(`${p.name}_l`, ox - ow2 / 2 + 0.5, ox - 0.25);
      leaf(`${p.name}_r`, ox + 0.25, ox + ow2 / 2 - 0.5);
      break;
    case 'stairs-down': case 'stairs-up': {
      // steps going one storey down (or up) toward −y; the +y edge is a floor's edge
      const n = 6, s = C / n, down = p.kind === 'stairs-down', rise = H / n;
      const step = y => Math.min(n - 1, Math.max(0, Math.floor((C / 2 - y) / s)));
      const top = (x, y) => (down ? -1 : 1) * rise * step(y);
      // the underside: a slope, the floor's thickness under the first step
      const under = y => {
        const run = (C / 2 - y) / C;
        return down ? -H * run - F : -F + Math.max(0, H * run - rise);
      };
      const st = slab(d, O, top, under), k = Math.hypot(1, H / C);
      put(p.name, { type: 'sdf', name: 'stairs', mat: 'stone', bbox: [ox - C / 2, oy - C / 2, oz + (down ? -H - F : -F), ox + C / 2, oy + C / 2, oz + (down ? 0 : H)], fn: (x, y, z) => st.fn(x, y, z) / k });
      for (const j of st.joints) put(p.name, { ...j, z: oz - H - F, h: 2 * H + 2 * F });
      break;
    }
  }
  return out;
}

/** The moving leaves of a piece, as joints (pivots in model units at origin `O`). */
function leaves(d, p, O) {
  const [ox, oy, oz] = O, { ow, ow2, oh } = d;
  if (p.kind === 'door') return [{ name: `${p.name}_leaf`, pivot: [ox - ow / 2 + 0.5, oy, oz], kind: 'hinge', limits: [0, 100] }];
  if (p.kind === 'door-double') return [
    { name: `${p.name}_l`, pivot: [ox - ow2 / 2 + 0.5, oy, oz], kind: 'hinge', limits: [0, 100] },
    { name: `${p.name}_r`, pivot: [ox + ow2 / 2 - 0.5, oy, oz], kind: 'hinge', limits: [-100, 0] },
  ];
  if (p.kind === 'portcullis') return [{ name: `${p.name}_gate`, pivot: [ox, oy, oz], kind: 'slide', axis: [0, 0, 1], limits: [0, oh - 2] }];
  return [];
}

/** Where each piece is built in the model: side by side along x. */
const originOf = (d, i) => [i * (d.C + d.gap), 0, 0];

/** The kit: its layout (pieces, origins, leaves, the `open` clip) and the scene of every piece in the bind pose. */
function kit(ctx) {
  const d = dims(ctx), names = ctx.lib.kit.pieces(d.kb), index = new Map(names.map((p, i) => [p.name, i]));
  const layout = ctx.lib.kit.layout(d.kb, {
    unit: UNIT, k: K, origin: (p, i) => originOf(d, i), leaves: p => leaves(d, p, originOf(d, index.get(p.name))),
    clips: {
      // the doors swing open into the room, the gates rise
      open: t => Object.fromEntries(layout.articulation.joints.filter(j => j.kind === 'hinge' || j.kind === 'slide').map(j => [j.name, (j.kind === 'slide' ? j.limits[1] : 90 * Math.sign(j.limits[0] + j.limits[1])) * t])),
    },
  });
  const m = ctx.lib.t2.scene3d({ k: K, kit: layout });
  for (const p of layout.pieces) for (const s of pieceSpecs(d, p, p.origin)) m.add(s);
  return { d, layout, m };
}

/** A spec moved by a turn about z (degrees) and a shift, for the sample room. */
function place(ctx, spec, deg, at) {
  const r = (deg * Math.PI) / 180, c = Math.round(Math.cos(r) * 1e9) / 1e9, s = Math.round(Math.sin(r) * 1e9) / 1e9;
  const { bone, ...rest } = spec;
  return ctx.lib.t2.rigidSpec(rest, { R: [c, -s, 0, s, c, 0, 0, 0, 1], t: at }, K);
}

/** The sample room the sprite shows: a 3 × 3 floor, a back wall with a doorway and its door, a side wall, posts and stairs. */
function room(ctx, d, layout, state, t) {
  const { C } = d, m = ctx.lib.t2.scene3d({ k: K }), has = kind => layout.pieces.find(p => p.kind === kind);
  const add = (kind, deg, at, open = 0) => {
    const p = has(kind);
    if (!p) return;
    for (const s of pieceSpecs(d, p, [0, 0, 0])) {
      // a leaf turns on its hinge (in the piece's own frame) before the piece is placed
      const lf = leaves(d, p, [0, 0, 0]).find(l => l.name === s.bone);
      let spec = s;
      if (lf && open) {
        const a = lf.kind === 'slide' ? 0 : (90 * Math.sign(lf.limits[0] + lf.limits[1]) * open * Math.PI) / 180, [px, py] = lf.pivot;
        const c = Math.cos(a), sn = Math.sin(a), lift = lf.kind === 'slide' ? lf.limits[1] * open : 0;
        spec = ctx.lib.t2.rigidSpec(s, { R: [c, -sn, 0, sn, c, 0, 0, 0, 1], t: [px - c * px + sn * py, py - sn * px - c * py, lift] }, K);
      }
      m.add(place(ctx, spec, deg, at));
    }
  };
  const open = state === 'open' ? t : 0, cells = [-1, 0, 1];
  for (const i of cells) for (const j of cells) add(i === 1 && j === 1 && has('stairs-down') ? 'stairs-down' : 'floor', 0, [i * C, j * C, 0]);
  // the back wall (room side +y) with a doorway in the middle, the left wall (turned to face +x)
  for (const i of cells) add(i === 0 && has('doorway') ? 'doorway' : 'wall', 0, [i * C, -1.5 * C, 0]);
  if (has('doorway') && has('door')) add('door', 0, [0, -1.5 * C, 0], open);
  for (const j of cells) add(j === 0 && has('arch') ? 'arch' : 'wall', -90, [-1.5 * C, j * C, 0]);
  for (const i of [-1.5, -0.5, 0.5, 1.5]) add('post', 0, [i * C, -1.5 * C, 0]);
  for (const j of [-0.5, 0.5, 1.5]) add('post', 0, [-1.5 * C, j * C, 0]);
  return m;
}

function view(ctx, d) {
  const [w, h] = ctx.size, reach = 1.8 * d.C;
  return { renderer: 'raster', view: ctx.brief.view, elevation: 35, scale: Math.min(w, h * 1.2) / (6 * reach), at: [w / 2, Math.round(h * 0.76)], pivot: [0, 0, 0] };
}

/** The 3D-mode scene alone: the model is built from it without drawing the sprite (A6). */
export function scene(ctx) {
  return kit(ctx).m;
}

export function render(ctx) {
  // the kit itself (what `artgen mesh` meshes), then the sample room the sprite shows
  const { d, layout } = kit(ctx);
  return room(ctx, d, layout, ctx.state, ctx.t).render(...ctx.size, { ...view(ctx, d), facing: ctx.facing });
}
