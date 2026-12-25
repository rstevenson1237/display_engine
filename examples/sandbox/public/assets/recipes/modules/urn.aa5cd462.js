// urn base.v4 (r4) — v3 with a longer, slimmer neck, a small flared foot and a knob standing clear of the lid, and more
// difference in shape between variants (review: v3 read as three lumps). v3: v2 with a pinched foot, a flat lid that shows the neck, and the band as a smooth ring of its own, so its
// edge stays whole (review: v2 read as a chess pawn). v2: v1 larger in its frame, with a narrow neck under a wide lid, a knob that shows, a straighter foot that
// takes the light, and the band above the shoulder (review: v1 read as a helmet). v1: a burial urn turned on a wheel: one radial profile (foot, belly, shoulder, neck, lip) as an sdf, with
// a painted band and a lid. Its parameters vary the shape inside the same frame, so every variant fits: the foot and
// the height stay, and the belly, the shoulder, the neck, the clay, the band and the lid change.
export const meta = { brief: 'urn', pass: 'r4', notes: 'radial profile sdf, ring band', mirror: false };

export const params = {
  belly: { type: 'range', min: 0.92, max: 1.1, default: 1 },
  shoulder: { type: 'range', min: 4.6, max: 6.6, default: 5.6 },
  neck: { type: 'range', min: 0.26, max: 0.4, default: 0.31 },
  clay: { type: 'swap', options: ['stone', 'wood', 'metal'], default: 'stone' },
  band: { type: 'choice', options: ['one', 'two', 'none'], default: 'one' },
  lid: { type: 'toggle', default: true },
};

/** Voxels per model unit (finer than a pixel, so the round sides stay round), and metres per unit: it stands 1.3 m tall. */
const K = 3, UNIT = 0.08;

function model(ctx) {
  const P = ctx.params, m = ctx.lib.t2.scene3d({ k: K, unit: UNIT }), R = 5 * P.belly, N = 5 * P.neck;
  // an open urn has a taller neck, so with or without its lid it stands about as tall (its collision holds for every variant)
  const H = P.lid ? 13 : 14.5;
  // the profile, foot to lip: [height, radius], joined by smooth steps
  const line = [[0, 2.7], [0.6, 2.6], [1.8, 1.7], [P.shoulder, R], [P.shoulder + 1.4, R * 0.95], [P.shoulder + 3.6, N], [H - 0.8, N], [H, N + 0.8]];
  const radius = z => {
    const i = Math.max(0, line.findIndex(([h], j) => j === line.length - 1 || z < line[j + 1][0])), [z0, r0] = line[i], [z1, r1] = line[Math.min(i + 1, line.length - 1)];
    const t = z1 > z0 ? Math.min(1, Math.max(0, (z - z0) / (z1 - z0))) : 0;
    return r0 + (r1 - r0) * t * t * (3 - 2 * t);
  };
  m.add({ type: 'sdf', name: 'urn', mat: P.clay, shade: 'toon', bbox: [-6, -6, 0, 6, 6, H], fn: (x, y, z) => { const a = Math.hypot(x, y), body = (a - radius(z)) * 0.7; return P.lid ? body : Math.max(body, Math.min(N - 0.4 - a, z - H + 1.2)); } });
  for (const z of P.band === 'two' ? [P.shoulder - 1.6, P.shoulder + 1.4] : P.band === 'one' ? [P.shoulder] : []) m.add({ type: 'sdf', name: 'band', mat: 'accent', shade: 'toon', bbox: [-6, -6, z, 6, 6, z + 1.3], fn: (x, y, h) => (Math.hypot(x, y) - radius(h) - 0.25) * 0.7 });
  if (P.lid) {
    m.add({ type: 'sdf', name: 'lid', mat: P.clay, shade: 'toon', bbox: [-6, -6, H, 6, 6, H + 0.8], fn: (x, y, z) => Math.hypot(x, y, (z - H) * 3) - N - 1.4 });
    m.add({ type: 'ellipsoid', name: 'knob', cx: 0, cy: 0, cz: H + 1.7, rx: 1, mat: P.clay, shade: 'toon' });
  }
  return m;
}

/** The 3D-mode scene alone: `artgen mesh` and the generation library build the model from it without drawing the sprite. */
export function scene(ctx) {
  return model(ctx);
}

export function render(ctx) {
  const [w, h] = ctx.size;
  // drawn by the raster renderer: 1.8 px a unit, standing on the tile's centre
  return model(ctx).render(w, h, { renderer: 'raster', view: 'iso', scale: 1.8 / K, at: [w / 2, h - 6], pivot: [0, 0, 0] });
}
