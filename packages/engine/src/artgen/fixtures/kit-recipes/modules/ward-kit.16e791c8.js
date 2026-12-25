// ward-kit base.v4 (r4) — v3 with a wooden frame round the arch, no floor beyond the openings, and the dado's grout carried
// across the posts, so the tiling runs on unbroken (review: the arch read as a broken pillar, the grout as patches). v3: v2 with
// the stain and damp broken into streaks and spots. v2: v1 with clean lines (review): posts without a base and capital, so the wall tops and the skirting run
// on unbroken; a wider barred window in a dark frame; a margin above the room. v1: the asylum ward's building pieces, from the kit template (docs/BREADTH3D.md §4.7): one model holds
// every piece the brief's `kit` block lists, each a root node of `ward-kit.kit.glb` at its own origin, all in one texture.
// The costume: checkered linoleum, plaster over a green tiled dado with a wooden rail, a barred window letting the moonlight
// in (wall_2), a damp stain (wall_3), blue ward doors with a window and a kick plate. Every piece keeps the template's shared
// ends (`profile`, `slab`), so any two meet; the checker's squares are centred on the cell's edges, so it runs on across them.
export const meta = { brief: 'ward-kit', pass: 'r4', notes: 'asylum ward pieces from the kit template', mirror: false };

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

/** Height of the tiled dado under the plaster, the side of its tiles and the skirting's height (model units; a cell is five tiles). */
const DADO = 12, TILE = 4, SKIRTING = 1.5;

/** A wall's dressing (slabs recolour the wall they cross), the same on every wall-like piece: skirting, dado, rail (the plaster above is the wall's own stone). */
function dressing(d, O) {
  const [ox, oy, oz] = O, { C, H, T } = d, out = [];
  const band = (name, mat, z, h, x = ox - C / 2, w = C) => out.push({ type: 'slab', name, mat, x, y: oy - T / 2 - 0.5, z: oz + z, w, d: T + 1, h });
  band('dado', 'grass', 0, DADO);
  for (let z = TILE; z < DADO; z += TILE) band('grout', 'dirt', z - 0.25, 0.5);
  for (let x = -C / 2 + TILE / 2; x < C / 2; x += TILE) band('grout', 'dirt', 0, DADO, ox + x - 0.25, 0.5);
  band('skirting', 'dirt', 0, SKIRTING);
  band('rail', 'wood', DADO, 1);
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
    // half the squares of a 1 m checker, centred on the cell's edges
    checker: (z0, z1) => ({
      type: 'slab', name: 'checker', mat: 'dirt', bbox: [ox - C / 2, oy - C / 2, z0, ox + C / 2, oy + C / 2, z1],
      fn: (x, y) => { const q = C / 2, at = v => Math.floor((v + q / 2) / q); return (at(x - ox) + at(y - oy)) % 2 ? -1 : 1; },
    }),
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
    for (const s of dressing(d, O)) put(p.name, s);
    if (lintel) put(p.name, { type: 'slab', name: 'lintel', x: ox - lintel / 2 - 1, y: oy - T / 2 - 0.5, z: oz + oh, w: lintel + 2, d: T + 1, h: 2, mat: 'wood' });
  };
  const leaf = (bone, x0, x1, handle) => {
    const w = x1 - x0, h = oh - 0.5;
    put(bone, { type: 'box', name: 'leaf', mat: 'cloth', x: x0, y: oy - 0.75, z: oz, w, d: 1.5, h });
    put(bone, { type: 'slab', name: 'kick plate', mat: 'metal', x: x0 + 0.5, y: oy - 1, z: oz + 0.5, w: w - 1, d: 2, h: 3 });
    put(bone, { type: 'slab', name: 'window', mat: 'dirt', x: x0 + w * 0.3, y: oy - 1, z: oz + h * 0.65, w: w * 0.4, d: 2, h: h * 0.2 });
    put(bone, { type: 'slab', name: 'handle', mat: 'accent', x: handle - 0.5, y: oy - 1, z: oz + h * 0.42, w: 1, d: 2, h: 1.5 });
  };
  switch (p.kind) {
    case 'floor': case 'ceiling': {
      const lift = p.kind === 'ceiling' ? H + F : 0, s = slab(d, [ox, oy, oz + lift]);
      put(p.name, { type: 'sdf', name: p.kind, mat: 'stone', bbox: [ox - C / 2, oy - C / 2, oz + lift - F, ox + C / 2, oy + C / 2, oz + lift], fn: s.fn });
      if (p.kind === 'floor') put(p.name, s.checker(oz - F, oz));
      // variants: green damp under lifted squares, away from the edges
      if (p.variant > 1) for (const [fx, fy, r] of p.variant === 2 ? [[-0.15, 0.1, 3.2], [0.05, 0.02, 2]] : [[0.18, -0.12, 2.6], [-0.2, -0.2, 1.8]]) {
        put(p.name, { type: 'slab', name: 'damp', mat: 'grass', bbox: [ox - C / 2, oy - C / 2, oz - 0.5, ox + C / 2, oy + C / 2, oz], fn: (x, y) => { const u = x - ox - fx * C, v = y - oy - fy * C, a = Math.atan2(v, u); return Math.hypot(u, v * 1.4) - r * (0.9 + 0.13 * Math.sin(3 * a + 1) + 0.1 * Math.sin(7 * a)); } });
      }
      break;
    }
    case 'wall': {
      // variant 2: a barred window in a recess, moonlight on its panes; variant 3: a damp stain running down the plaster
      const sill = H * 0.52, wide = C * 0.27, tall = H * 0.17;
      wallLike(p.variant === 2 ? (x, y, z) => box(x, y, z, ox, oy + T / 2, oz + sill + tall, wide, T * 0.3, tall) : undefined);
      if (p.variant === 2) {
        put(p.name, { type: 'slab', name: 'frame', mat: 'dirt', x: ox - wide - 1, y: oy, z: oz + sill - 1, w: 2 * wide + 2, d: T, h: 2 * tall + 2 });
        put(p.name, { type: 'slab', name: 'pane', mat: 'cloth', x: ox - wide, y: oy - T / 2 + 1, z: oz + sill, w: 2 * wide, d: T - 1.5, h: 2 * tall });
        for (const x of [-0.6, 0, 0.6]) put(p.name, { type: 'slab', name: 'bar', mat: 'dirt', x: ox + x * wide - 0.6, y: oy - T / 2 + 1, z: oz + sill, w: 1.2, d: T - 1.5, h: 2 * tall });
      }
      if (p.variant === 3) put(p.name, { type: 'slab', name: 'stain', mat: 'grass', bbox: [ox - C / 2, oy, oz + DADO + 1, ox + C / 2, oy + T, oz + H - 1.5], fn: (x, y, z) => Math.min(...[[-3.6, 3, 1.1], [-1, 8, 0.8], [1, 11.5, 0.7]].map(([sx, end, r]) => Math.abs(x - ox - sx) - r * Math.min(1.6, (z - oz - DADO - end) / 4))) });
      break;
    }
    case 'post':
      // the core stands a little proud of the walls beside it (faces in one plane flicker); as an sdf it fills the same voxels
      put(p.name, {
        type: 'sdf', name: 'post', mat: 'stone', bbox: [ox - T / 2 - PROUD, oy - T / 2 - PROUD, oz, ox + T / 2 + PROUD, oy + T / 2 + PROUD, oz + H],
        fn: (x, y, z) => box(x, y, z, ox, oy, oz + H / 2, T / 2 + PROUD, T / 2 + PROUD, H / 2),
      });
      put(p.name, { type: 'slab', name: 'dado', mat: 'grass', x: ox - T / 2 - 0.25, y: oy - T / 2 - 0.25, z: oz, w: T + 0.5, d: T + 0.5, h: DADO });
      put(p.name, { type: 'slab', name: 'rail', mat: 'wood', x: ox - T / 2 - 0.25, y: oy - T / 2 - 0.25, z: oz + DADO, w: T + 0.5, d: T + 0.5, h: 1 });
      for (let z = TILE; z < DADO; z += TILE) put(p.name, { type: 'slab', name: 'grout', mat: 'dirt', x: ox - T / 2 - 0.25, y: oy - T / 2 - 0.25, z: oz + z - 0.25, w: T + 0.5, d: T + 0.5, h: 0.5 });
      put(p.name, { type: 'slab', name: 'skirting', mat: 'dirt', x: ox - T / 2 - 0.25, y: oy - T / 2 - 0.25, z: oz, w: T + 0.5, d: T + 0.5, h: SKIRTING });
      break;
    case 'doorway': wallLike(opening(ow), ow); break;
    case 'doorway-double': wallLike(opening(ow2), ow2); break;
    case 'arch':
      wallLike(archHole);
      put(p.name, { type: 'slab', name: 'frame', mat: 'wood', bbox: [ox - C / 2, oy - T, oz, ox + C / 2, oy + T, oz + H], fn: (x, y, z) => archHole(x, oy, z) - 1.2 });
      break;
    case 'portcullis':
      wallLike(opening(ow), ow);
      for (let x = -ow / 2 + 1.5; x < ow / 2 - 1; x += 3) put(`${p.name}_gate`, { type: 'box', name: 'bar', mat: 'metal', x: ox + x - 0.5, y: oy - 0.5, z: oz, w: 1, d: 1, h: oh - 0.5 });
      put(`${p.name}_gate`, { type: 'box', name: 'rail', mat: 'metal', x: ox - ow / 2 + 0.5, y: oy - 0.5, z: oz + oh * 0.5, w: ow - 1, d: 1, h: 1 });
      break;
    case 'door': leaf(`${p.name}_leaf`, ox - ow / 2 + 0.5, ox + ow / 2 - 0.5, ox + ow / 2 - 1.5); break;
    case 'door-double':
      leaf(`${p.name}_l`, ox - ow2 / 2 + 0.5, ox - 0.25, ox - 1.5);
      leaf(`${p.name}_r`, ox + 0.25, ox + ow2 / 2 - 0.5, ox + 1.5);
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
      put(p.name, st.checker(oz - H - F, oz + H + F));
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

/** The sample room the sprite shows: a 3 × 3 floor, a back wall (stain, door, barred window), a side wall with an arch, and posts. The stairs, ceiling and double doors show only in the model. */
function room(ctx, d, layout, state, t) {
  const { C } = d, m = ctx.lib.t2.scene3d({ k: K }), has = (kind, variant = 1) => layout.pieces.find(p => p.kind === kind && p.variant === variant);
  const add = (kind, deg, at, open = 0, variant = 1) => {
    const p = has(kind, variant);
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
  for (const i of cells) for (const j of cells) add('floor', 0, [i * C, j * C, 0], 0, i === -1 && j === 0 ? 2 : i === 0 && j === 1 ? 3 : 1);
  // the back wall (room side +y) with a doorway in the middle, the left wall (turned to face +x)
  for (const i of cells) add(i === 0 && has('doorway') ? 'doorway' : 'wall', 0, [i * C, -1.5 * C, 0], 0, i === 1 ? 2 : i === -1 ? 3 : 1);
  if (has('doorway') && has('door')) add('door', 0, [0, -1.5 * C, 0], open);
  for (const j of cells) add(j === 0 && has('arch') ? 'arch' : 'wall', -90, [-1.5 * C, j * C, 0]);
  for (const i of [-1.5, -0.5, 0.5, 1.5]) add('post', 0, [i * C, -1.5 * C, 0]);
  for (const j of [-0.5, 0.5, 1.5]) add('post', 0, [-1.5 * C, j * C, 0]);
  return m;
}

function view(ctx, d) {
  // the room seen across its corner, so both walls show. The renderer's scale is per voxel; it stands with a margin all round
  const [w, h] = ctx.size;
  return { renderer: 'raster', view: ctx.brief.view, elevation: 35, scale: Math.min(w / (4.75 * d.C), h / (4.95 * d.C)) / K, at: [w / 2, Math.round(h * 0.655)], pivot: [0, 0, 0] };
}

/** The kit's scene alone (the pieces, not the sample room): `artgen mesh` and the generation library build the model from it without drawing the sprite. */
export function scene(ctx) {
  return kit(ctx).m;
}

export function render(ctx) {
  // the kit itself (what `artgen mesh` meshes), then the sample room the sprite shows
  const { d, layout } = kit(ctx);
  return room(ctx, d, layout, ctx.state, ctx.t).render(...ctx.size, { ...view(ctx, d), facing: 'sw' });
}
