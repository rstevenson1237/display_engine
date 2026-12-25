/**
 * Dungeon symbols, drawn in a 20 × 20 box centred on the origin (one grid cell at scale 1), black ink on white. A few
 * are shared with the terrain map set. Simple, bold shapes so they read at a glance; `angle` turns them on the map.
 */
import { SYMBOLS as MAP_SYMBOLS } from '../terrain/symbols.ts';
import * as exact from '../../primitives/exact.ts';

/** What the two shaft marks share: a round opening with a ladder down its left half; an arrow beside it says which way. */
const SHAFT = '<circle r="8.8" fill="{fill}" stroke="{ink}" stroke-width="1.5"/><path d="M-5.2 -6.2V6.2M-1.4 -7.6V7.6M-5.2 -3.6H-1.4M-5.2 0H-1.4M-5.2 3.6H-1.4" stroke="{ink}" stroke-width="1.2" stroke-linecap="round"/>';

export const SYMBOLS: Record<string, { name: string; svg: string }> = {
  stairs: { name: 'Stairs (rise to the right)', svg: '<rect x="-9" y="-9" width="18" height="18" fill="{fill}" stroke="{ink}" stroke-width="1.4"/><path d="M-5.5 -9V9M-2 -9V9M1.5 -9V9M5 -9V9" stroke="{ink}" stroke-width="1.2"/>' },
  'stairs-up': { name: 'Stairs up (climb toward its angle)', svg: '<path d="M-9 -4L9 -9V9L-9 4Z" fill="{fill}" stroke="{ink}" stroke-width="1.4" stroke-linejoin="round"/><path d="M-5.5 -4.6V4.6M-2 -5.8V5.8M1.5 -7V7M5 -8.2V8.2" stroke="{ink}" stroke-width="1.2"/><path d="M-7.5 0H5.5M2.2 -3.2L5.8 0L2.2 3.2Z" fill="{ink}" stroke="{ink}" stroke-width="1.2" stroke-linejoin="round"/>' },
  'stairs-down': { name: 'Stairs down (fall toward its angle)', svg: '<path d="M-9 -9L9 -4V4L-9 9Z" fill="{fill}" stroke="{ink}" stroke-width="1.4" stroke-linejoin="round"/><path d="M-5.5 -8.2V8.2M-2 -7V7M1.5 -5.8V5.8M5 -4.6V4.6" stroke="{ink}" stroke-width="1.2" stroke-dasharray="2.2 1.4"/><path d="M-7.5 0H4M2.2 -3.2L5.8 0L2.2 3.2" fill="none" stroke="{ink}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>' },
  curtain: { name: 'Curtain (along an edge or across a passage)', svg: '<path d="M-9.5 0q1.6 -3.6 3.2 0t3.2 0t3.2 0t3.2 0t3.2 0t3.2 0" fill="none" stroke="{ink}" stroke-width="1.5" stroke-linecap="round"/><path d="M-9.5 -3V3M9.5 -3V3" stroke="{ink}" stroke-width="1.6" stroke-linecap="round"/>' },
  dais: { name: 'Dais (a raised floor, by its outline)', svg: '<rect x="-9" y="-9" width="18" height="18" fill="{fill}" stroke="{ink}" stroke-width="1.6"/><rect x="-6" y="-6" width="12" height="12" fill="none" stroke="{ink}" stroke-width="0.9"/><path d="M-9 -9L-6 -6M9 -9L6 -6M-9 9L-6 6M9 9L6 6" stroke="{ink}" stroke-width="0.9"/>' },
  gate: { name: 'Gate (a break in a wall line)', svg: MAP_SYMBOLS.gate!.svg },
  ladder: { name: 'Ladder / shaft', svg: '<circle r="8" fill="{fill}" stroke="{ink}" stroke-width="1.4"/><path d="M-3 -7V7M3 -7V7M-3 -3.5H3M-3 0H3M-3 3.5H3" stroke="{ink}" stroke-width="1.2"/>' },
  'shaft-up': { name: 'Shaft up (a ladder or rope to the level above)', svg: `${SHAFT}<path d="M3.6 5.2V-1.5" stroke="{ink}" stroke-width="1.7" stroke-linecap="round"/><path d="M0.9 -0.6L3.6 -5.4L6.3 -0.6Z" fill="{ink}" stroke="{ink}" stroke-width="0.8" stroke-linejoin="round"/>` },
  'shaft-down': { name: 'Shaft down (a ladder or rope to the level below)', svg: `${SHAFT}<path d="M3.6 -5.2V1.5" stroke="{ink}" stroke-width="1.7" stroke-linecap="round"/><path d="M0.9 0.6L3.6 5.4L6.3 0.6Z" fill="{ink}" stroke="{ink}" stroke-width="0.8" stroke-linejoin="round"/>` },
  pillar: { name: 'Pillar', svg: '<circle r="5.5" fill="{ink}"/>' },
  statue: { name: 'Statue', svg: '<circle r="7" fill="{fill}" stroke="{ink}" stroke-width="1.4"/><path d="M0 -4.5L1.3 -1.3L4.5 -1L2 1.2L2.8 4.5L0 2.8L-2.8 4.5L-2 1.2L-4.5 -1L-1.3 -1.3Z" fill="{ink}"/>' },
  altar: { name: 'Altar', svg: '<rect x="-8" y="-4.5" width="16" height="9" fill="{fill}" stroke="{ink}" stroke-width="1.5"/><path d="M0 -2.5V2.5M-2.5 0H2.5" stroke="{ink}" stroke-width="1.3"/>' },
  chest: { name: 'Chest / treasure', svg: MAP_SYMBOLS.treasure!.svg },
  trap: { name: 'Trap', svg: '<rect x="-7" y="-7" width="14" height="14" fill="none" stroke="{ink}" stroke-width="1.3" stroke-dasharray="2.4 1.6"/><path d="M-4 -4L4 4M4 -4L-4 4" stroke="{ink}" stroke-width="1.5" stroke-linecap="round"/>' },
  pit: { name: 'Pit', svg: '<rect x="-8" y="-8" width="16" height="16" fill="{fill}" stroke="{ink}" stroke-width="1.5"/><path d="M-8 8L8 -8M-8 2L2 -8M-2 8L8 -2M-8 -4L-4 -8M4 8L8 4" stroke="{ink}" stroke-width="1"/>' },
  pool: { name: 'Pool / well', svg: '<circle r="7.5" fill="{fill}" stroke="{ink}" stroke-width="1.5"/><circle r="4.5" fill="none" stroke="{ink}" stroke-width="0.9"/><path d="M-2.5 0q1.25 -1.2 2.5 0t2.5 0" fill="none" stroke="{ink}" stroke-width="0.9"/>' },
  fountain: { name: 'Fountain', svg: '<circle r="8.5" fill="{fill}" stroke="{ink}" stroke-width="1.5"/><circle r="2.5" fill="{ink}"/><path d="M0 -6.5V-4M0 4V6.5M-6.5 0H-4M4 0H6.5" stroke="{ink}" stroke-width="1"/>' },
  rubble: { name: 'Rubble', svg: '<path d="M-8 3L-5 0L-2 2.5L-4 6ZM1 -6L5 -7L6 -3L2 -2ZM2 3L6 2L7.5 6L3 7ZM-6 -6L-3 -7L-3 -3Z" fill="{ink}"/>' },
  throne: { name: 'Throne', svg: '<path d="M-6 8V-8H6V8M-6 0H6" fill="{fill}" stroke="{ink}" stroke-width="1.5" stroke-linejoin="round"/><path d="M-6 -8L-3.5 -5L0 -8L3.5 -5L6 -8" fill="none" stroke="{ink}" stroke-width="1.2"/>' },
  bed: { name: 'Bed', svg: '<rect x="-5" y="-8.5" width="10" height="17" fill="{fill}" stroke="{ink}" stroke-width="1.4"/><rect x="-3.5" y="-7" width="7" height="3.5" fill="none" stroke="{ink}" stroke-width="1"/><path d="M-5 -1.5H5" stroke="{ink}" stroke-width="1"/>' },
  table: { name: 'Table', svg: '<rect x="-8" y="-5" width="16" height="10" fill="{fill}" stroke="{ink}" stroke-width="1.5"/>' },
  coffin: { name: 'Coffin / sarcophagus', svg: '<path d="M-3 -9H3L5 -4L3.5 9H-3.5L-5 -4Z" fill="{fill}" stroke="{ink}" stroke-width="1.4" stroke-linejoin="round"/><path d="M0 -5V3M-2.5 -2.5H2.5" stroke="{ink}" stroke-width="1.1"/>' },
  barrel: { name: 'Barrel', svg: '<circle r="6" fill="{fill}" stroke="{ink}" stroke-width="1.4"/><circle r="3.4" fill="none" stroke="{ink}" stroke-width="0.9"/>' },
  crate: { name: 'Crate', svg: '<rect x="-6" y="-6" width="12" height="12" fill="{fill}" stroke="{ink}" stroke-width="1.4"/><path d="M-6 -6L6 6" stroke="{ink}" stroke-width="1.1"/>' },
  fire: { name: 'Brazier / fire', svg: '<circle r="7" fill="{fill}" stroke="{ink}" stroke-width="1.4"/><path d="M0 -5Q4 -1 2.5 3Q1.5 5 0 5Q-1.5 5 -2.5 3Q-4 -1 0 -5Z" fill="{ink}"/>' },
  web: { name: 'Web', svg: '<path d="M-9 -9L9 9M9 -9L-9 9M0 -9V9M-9 0H9" stroke="{ink}" stroke-width="0.7"/><path d="M-3 -3Q0 -1.6 3 -3Q1.6 0 3 3Q0 1.6 -3 3Q-1.6 0 -3 -3ZM-6 -6Q0 -3.6 6 -6Q3.6 0 6 6Q0 3.6 -6 6Q-3.6 0 -6 -6Z" fill="none" stroke="{ink}" stroke-width="0.7"/>' },
  bones: { name: 'Bones', svg: '<path d="M-6 -6L6 6M6 -6L-6 6" stroke="{ink}" stroke-width="2.2" stroke-linecap="round"/><circle cx="-6.5" cy="-6.5" r="1.8" fill="{ink}"/><circle cx="6.5" cy="-6.5" r="1.8" fill="{ink}"/><circle cx="-6.5" cy="6.5" r="1.8" fill="{ink}"/><circle cx="6.5" cy="6.5" r="1.8" fill="{ink}"/>' },
  skull: { name: 'Danger', svg: MAP_SYMBOLS.skull!.svg },
  door: { name: 'Door (free-standing)', svg: '<rect x="-7" y="-2.5" width="14" height="5" fill="{fill}" stroke="{ink}" stroke-width="1.5"/>' },
  arrow: { name: 'Arrow (way on)', svg: '<path d="M-8 0H5M1 -5L7 0L1 5" fill="none" stroke="{ink}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>' },
};

/** A stair that curves round a central post: a half ring of steps, in the 20 × 20 box. */
function archStair(): string {
  const R = 9, r = 3, steps = 8;
  let g = `<path d="M${-R} 0A${R} ${R} 0 0 1 ${R} 0L${r} 0A${r} ${r} 0 0 0 ${-r} 0Z" fill="{fill}" stroke="{ink}" stroke-width="1.4" stroke-linejoin="round"/>`;
  let d = '';
  for (let k = 1; k < steps; k++) { const a = Math.PI + (k / steps) * Math.PI, c = exact.cos(a), s = exact.sin(a); d += `M${(r * c).toFixed(2)} ${(r * s).toFixed(2)}L${(R * c).toFixed(2)} ${(R * s).toFixed(2)}`; }
  g += `<path d="${d}" stroke="{ink}" stroke-width="1.1"/><circle r="1.8" fill="{ink}"/>`;
  return `<g transform="translate(0 4.5)">${g}</g>`;
}

/** The default turn of a `curved-arrow`, in degrees. */
export const CURVED_ARROW_SWEEP = 120;

/**
 * An arrow that turns: an arc round a centre `R` below its apex, `sweep` degrees of it (clockwise on the page when positive), with
 * the head at the end. At angle 0 it runs east at the apex; the box is centred on the arc.
 */
function curvedArrow(sweep: number): string {
  const R = 7, half = (sweep / 2) * (Math.PI / 180), sign = sweep < 0 ? -1 : 1, th0 = -half, th1 = half;
  const at = (th: number): [number, number] => [R * exact.sin(th), R - R * exact.cos(th)];
  const [x0, y0] = at(th0), [x1, y1] = at(th1);
  // the heading at the end: the derivative along the arc, turned by the sign of the sweep
  const dx = sign * exact.cos(th1), dy = sign * exact.sin(th1), nx = -dy, ny = dx, back = 4.2, wing = 3.4;
  const f = (v: number) => v.toFixed(2);
  const head = `M${f(x1 - dx * back + nx * wing)} ${f(y1 - dy * back + ny * wing)}L${f(x1)} ${f(y1)}L${f(x1 - dx * back - nx * wing)} ${f(y1 - dy * back - ny * wing)}`;
  const arc = `M${f(x0)} ${f(y0)}A${R} ${R} 0 ${Math.abs(sweep) > 180 ? 1 : 0} ${sign > 0 ? 1 : 0} ${f(x1)} ${f(y1)}`;
  return `<g transform="translate(0 ${f(-(R - R * exact.cos(half)) / 2)})"><path d="${arc}${head}" fill="none" stroke="{ink}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></g>`;
}

Object.assign(SYMBOLS, {
  'spiral-stair': { name: 'Spiral stair (a circle with spokes)', svg: '<circle r="8.5" fill="{fill}" stroke="{ink}" stroke-width="1.4"/><path d="M0 -8.5V8.5M-8.5 0H8.5M-6 -6L6 6M6 -6L-6 6" stroke="{ink}" stroke-width="1"/><circle r="2" fill="{ink}"/>' },
  'pit-filled': { name: 'Pit, filled (a dark disc in a ring)', svg: '<circle r="8.5" fill="{fill}" stroke="{ink}" stroke-width="1.5"/><circle r="5.6" fill="{ink}"/>' },
  'pool-filled': { name: 'Pool, filled (a grey disc in a double ring)', svg: '<circle r="8.8" fill="{fill}" stroke="{ink}" stroke-width="1.5"/><circle r="6.9" fill="{ink}" fill-opacity="0.28" stroke="{ink}" stroke-width="0.9"/>' },
  'arch-stair': { name: 'Arched stair (steps curving round a post)', svg: archStair() },
  'curved-arrow': { name: 'Curved arrow (a turn; sweep sets how far)', svg: curvedArrow(CURVED_ARROW_SWEEP) },
} satisfies Record<string, { name: string; svg: string }>);

export const SYMBOL_KINDS = Object.keys(SYMBOLS);

/** A symbol as drawn, in the 20 × 20 box: its svg with the ink and the fill put in (a `curved-arrow` turns by its `sweep`). */
export function symbolSvg(s: { kind: string; sweep?: number }, ink: string, fill: string): string {
  const svg = s.kind === 'curved-arrow' && s.sweep !== undefined ? curvedArrow(s.sweep) : (SYMBOLS[s.kind]! ?? SYMBOLS.trap!).svg;
  return svg.replaceAll('{ink}', ink).replaceAll('{fill}', fill);
}

/** A symbol's width and length factors: `scale` times `scaleX` and `scaleY`. */
export const symbolScale = (s: { scale?: number; scaleX?: number; scaleY?: number }): [number, number] => [(s.scale ?? 1) * (s.scaleX ?? 1), (s.scale ?? 1) * (s.scaleY ?? 1)];
