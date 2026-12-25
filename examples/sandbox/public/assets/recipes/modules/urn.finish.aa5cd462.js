// finish.v1 (f) on base.v4 — stray pixels off the lid, the shoulder and the band; stair steps smoothed. It runs on every
// variant and facing, so it holds no patches at fixed pixels.
export const base = 'base.v4';
export const meta = { notes: 'stray pixels off the lid, the shoulder and the band; stair steps smoothed' };

export function finish(g, ctx) {
  ctx.lib.px.fix.orphans(g);
  ctx.lib.px.fix.jaggies(g);
  return g;
}
