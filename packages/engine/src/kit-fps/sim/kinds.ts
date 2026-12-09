// The weapon view's record (docs/design/E11-first-person-kit.md section 3.3): what the player's held weapon looks like,
// drawn over the scene by the view half. Data the sim never reads; it lives here so content configs can check it.

import { defineKind, t } from '../../core/index.ts';

const part = t.struct({
  shape: t.oneOf('box', 'sphere', 'cylinder', 'capsule', 'cone'),
  color: t.color('#a0a0a0'),
  size: t.vec3(0.05, 0.05, 0.05),
  /** Where the part's middle sits, in metres from the view's origin: x right, y up, -z ahead. */
  at: t.vec3(),
  /** Degrees about x, y and z. */
  turn: t.vec3(),
  /** Lit by itself, as a gem or a flame. */
  glow: t.bool(false),
}, { args: ['shape'] });

/** The look of a held weapon, by weapon id. */
export const WeaponViewKind = defineKind('weapon-view', {
  /** Where the weapon sits from the eye: right, down and ahead. */
  offset: t.vec3(0.2, -0.2, -0.4),
  /** Metres it jumps back on each shot. */
  kick: t.num(0.05),
  /** Metres it sways while walking. */
  bob: t.num(0.015),
  parts: t.list(part, { each: 'part' }),
});
