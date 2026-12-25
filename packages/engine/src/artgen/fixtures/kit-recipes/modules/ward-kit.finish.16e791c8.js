// finish.v1 (f) on base.v4 — stray pixels off the walls and the damp; the grout lines stay. It runs on every
// variant and facing, so it holds no patches at fixed pixels.
export const base = 'base.v4';
export const meta = { notes: 'stray pixels off the walls and the damp; the grout lines stay' };

export function finish(g, ctx) {
  ctx.lib.px.fix.orphans(g);
  return g;
}
