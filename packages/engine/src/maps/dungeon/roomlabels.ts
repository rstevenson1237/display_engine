/**
 * Where each room's number badge and name are drawn. A room's label stands at its anchor; where it would lie on a symbol or
 * on another room's label, it moves to the first clear spot inside the room by its north, south, west or east wall, then to the
 * clear spot nearest its anchor, then takes a smaller size (`LABEL_SCALES`), and last stands on the rock beside the room with a
 * leader into it. A room's `labelAt` puts it by that wall (`n e s w`, or `c` the anchor) or at an offset from the anchor in
 * cells, and it stays there. A label that finds no clear spot at all stays where it is and is reported (`unplaced`), so `check`
 * and a render's `--json` say so.
 *
 * Positions are in cells; sizes follow the render's pixels per cell `k` (and its page scale when it has one), so the render,
 * the overlay label placer and `check` all read the same placement.
 */
import { overlaps, PAGE_PT, PAGE_SYMBOL_MM, pageUnit, pointsToPx, textBox, type Box } from '../../primitives/page.ts';
import * as exact from '../../primitives/exact.ts';
import { ownersAt } from './floor.ts';
import { inPolygon, type DungeonLayout, type RoomGeom } from './layout.ts';
import { fileMarks, markScale, NOTE_OF } from './marks.ts';
import type { DungeonSpec } from './spec.ts';

/** The room number and name sizes in pixels. */
export const numberSize = (u: number, pageScale?: number) => (pageScale ? pointsToPx(PAGE_PT.dungeon.number, pageScale) : 19 * u);
export const nameSize = (u: number, pageScale?: number) => (pageScale ? pointsToPx(PAGE_PT.dungeon.room, pageScale) : 15 * u);

/** Where `labelAt` may put a room's label. */
export const LABEL_SIDES = ['c', 'n', 's', 'w', 'e'] as const;
export type LabelSide = (typeof LABEL_SIDES)[number];

/**
 * A room's label as drawn: the badge's centre (cells), the badge and the name's boxes (cells), its size as a factor (1, or less
 * where it only fits smaller), whether it is clear, and for a label beside its room the `leader` (cells: from the label into the room).
 */
export interface RoomLabel { room: number; x: number; y: number; badge: Box | null; name: Box | null; scale: number; placed: boolean; moved: boolean; leader?: [number, number, number, number] }

/** The sizes a label is tried at inside its room, largest first: at the last, a room's name is 6 pt on a page. */
const LABEL_SCALES = [1, 0.85, 0.75];
/** A bold text's width in ems by its letters: closer than `textBox`'s one width for all, for a label that must fit a tight spot. */
const tightEms = (text: string) => [...text].reduce((w, c) => w + (/[.,:;'!|Iil]/.test(c) ? 0.32 : /[1jrtf \-]/.test(c) ? 0.5 : /[MWmw]/.test(c) ? 0.95 : 0.68), 0);
/** Cells between the spots tried inside a room. */
const STEP = 0.25;
/** How far into the room a leader reaches (cells). */
const LEADER_IN = 0.4;

/** Cells kept between a label moved to a wall and the wall. */
const PAD = 0.2;

const union = (a: Box | null, b: Box | null): Box | null => {
  if (!a || !b) return a ?? b;
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
};
const shift = (b: Box | null, dx: number, dy: number): Box | null => (b ? { ...b, x: b.x + dx, y: b.y + dy } : null);

/**
 * Each room's label, in file order. `numbers`: whether badges are drawn (the file's `numbers`, or a render's layer); `labels`:
 * whether names are. Symbols and labels already placed are kept clear of.
 */
export function roomLabelLayout(spec: DungeonSpec, l: DungeonLayout, o: { ppu?: number; pageScale?: number | undefined; numbers?: boolean; labels?: boolean } = {}): RoomLabel[] {
  const k = o.ppu ?? 40, u = o.pageScale ? pageUnit(o.pageScale) : k / 40, numbers = o.numbers ?? spec.numbers, labels = o.labels ?? true;
  const taken: Box[] = [], notes: Box[] = [];
  for (const s of spec.overlay.symbols) {
    const z = (o.pageScale ? PAGE_SYMBOL_MM * o.pageScale : k * 0.9) * (s.scale ?? 1) / k;
    taken.push({ x: s.x - z / 2, y: s.y - z / 2, w: z, h: z });
  }
  // the notes of rooms' exits are in the way too: a label that would lie on one moves to a clear spot
  const noteSize = (o.pageScale ? pointsToPx(PAGE_PT.dungeon.note, o.pageScale) : 12 * u) / k;
  // (a note that goes outside its room is placed after the labels, clear of them)
  for (const { mark: n, source } of fileMarks(spec, l, markScale(k, o.pageScale)).labels) if (source.startsWith('rooms[') && !NOTE_OF.get(n)?.outside) notes.push(textBox(n.text, n.x, n.y + noteSize * 0.35, noteSize, { bold: false }));
  const out: RoomLabel[] = [], clear = (b: Box, over = false) => !taken.some(t => overlaps(b, t)) && (over || !notes.some(t => overlaps(b, t))), beside: { at: number; g: RoomGeom }[] = [];
  /** The label's boxes with its badge's centre at 0, 0, and the box round both. */
  const boxes = (g: RoomGeom, hasBadge: boolean, text: string | undefined, scale: number, tight = false) => {
    const fs = numberSize(u, o.pageScale) * scale, bh = fs * 1.45, bw = Math.max(bh, String(g.number ?? '').length * fs * 0.62 + fs * 0.7);
    const badge: Box | null = hasBadge ? { x: -bw / 2 / k, y: -bh / 2 / k, w: bw / k, h: bh / k } : null;
    const nb = text ? textBox(text, 0, hasBadge ? fs * 1.6 : fs * 0.3, nameSize(u, o.pageScale) * scale, { bold: true }) : null;
    if (nb && tight) { nb.w = tightEms(text!) * nameSize(u, o.pageScale) * scale; nb.x = -nb.w / 2; }
    const name: Box | null = nb ? { x: nb.x / k, y: nb.y / k, w: nb.w / k, h: nb.h / k } : null;
    return { badge, name, block: union(badge, name)! };
  };
  type Boxes = ReturnType<typeof boxes>;
  const label = (g: RoomGeom, b: Boxes, [x, y]: [number, number], scale: number, placed: boolean, moved: boolean): RoomLabel =>
    ({ room: g.index, x, y, badge: shift(b.badge, x, y), name: shift(b.name, x, y), scale, placed, moved });
  for (const g of l.rooms) {
    const hasBadge = numbers && g.number !== undefined, text = labels ? g.room.label : undefined;
    if (!hasBadge && !text) continue;
    const r = g.room, set = r.labelAt, full = boxes(g, hasBadge, text, 1);
    const at = (side: LabelSide, block: Box): [number, number] => {
      if (side === 'n') return [g.cx, r.y + PAD - block.y];
      if (side === 's') return [g.cx, r.y + r.h - PAD - (block.y + block.h)];
      if (side === 'w') return [r.x + PAD - block.x, g.cy];
      if (side === 'e') return [r.x + r.w - PAD - (block.x + block.w), g.cy];
      return [g.cx, g.cy];
    };
    let found: RoomLabel | undefined;
    if (set) {
      const spot: [number, number] = Array.isArray(set) ? [g.cx + set[0], g.cy + set[1]] : at(set, full.block);
      found = label(g, full, spot, 1, clear(shift(full.block, ...spot)!), false);
    } else if (clear(shift(full.block, g.cx, g.cy)!)) found = label(g, full, [g.cx, g.cy], 1, true, false);
    // full size, then full size measured closely, then smaller; on a page, then over an exit's note, which moves off the label
    else for (const { scale, tight, over } of [{ scale: 1, tight: false, over: false }, ...LABEL_SCALES.map(scale => ({ scale, tight: true, over: false })), ...(o.pageScale ? LABEL_SCALES.map(scale => ({ scale, tight: true, over: true })) : [])]) {
      const b = boxes(g, hasBadge, text, scale, tight), { block } = b, free = ([x, y]: [number, number]) => clear(shift(block, x, y)!, over);
      // a label by a wall has its middle in its room (in a narrow hall a label overhangs its walls wherever it stands)
      const middle = ([x, y]: [number, number]) => inPolygon(g.outline, x + block.x + block.w / 2, y + block.y + block.h / 2);
      const spot = LABEL_SIDES.map(side => at(side, block)).find(p => middle(p) && free(p)) ?? inRoom(g, block).find(free);
      if (spot) { found = label(g, b, spot, scale, true, true); break; }
    }
    if (found) taken.push(union(found.badge, found.name)!);
    else beside.push({ at: out.length, g });
    out.push(found ?? label(g, full, [g.cx, g.cy], 1, false, false));
  }
  // the labels no room could hold, once every other label stands: beside the room, on the rock
  if (beside.length && !o.pageScale) for (const lb of spec.overlay.labels) taken.push(textBox(lb.text, lb.x, lb.y + noteSize * 0.35, noteSize, { bold: false }));
  for (const { at, g } of beside) {
    const text = labels ? g.room.label : undefined, b = boxes(g, numbers && g.number !== undefined, text, 1);
    const spot = besideRoom(spec, l, g, b.block, x => clear(x));
    if (spot) out[at] = { ...label(g, b, spot.at, 1, true, true), leader: spot.leader };
    taken.push(union(out[at]!.badge, out[at]!.name)!);
  }
  return out;
}

/** The spots of a grid over the room where a label's whole box lies on its floor, nearest its anchor first. */
function inRoom(g: RoomGeom, block: Box): [number, number][] {
  const r = g.room, spots: [number, number][] = [];
  const whole = (x: number, y: number) => [0, 0.5, 1].every(fx => [0, 0.5, 1].every(fy => inPolygon(g.outline, x + block.x - PAD + fx * (block.w + 2 * PAD), y + block.y - PAD + fy * (block.h + 2 * PAD))));
  for (let i = -Math.ceil(r.w / STEP); i <= r.w / STEP; i++) for (let j = -Math.ceil(r.h / STEP); j <= r.h / STEP; j++) if (whole(g.cx + i * STEP, g.cy + j * STEP)) spots.push([g.cx + i * STEP, g.cy + j * STEP]);
  const far = ([x, y]: [number, number]) => exact.hypot(x - g.cx, y - g.cy);
  return spots.sort((a, b) => far(a) - far(b));
}

/**
 * A clear spot for a label beside its room: off every floor, on the sheet, as near the room as it can stand, with a leader into
 * the room that crosses no other room or passage. None when there is no such spot.
 */
function besideRoom(spec: DungeonSpec, l: DungeonLayout, g: RoomGeom, block: Box, clear: (b: Box) => boolean): { at: [number, number]; leader: [number, number, number, number] } | undefined {
  const r = g.room, { w, h } = block, onFloor = (x: number, y: number) => ownersAt(l, x, y, true);
  const offFloor = (b: Box) => {
    const nx = Math.max(2, Math.ceil(w / 0.4)), ny = Math.max(2, Math.ceil(h / 0.4));
    for (let i = 0; i <= nx; i++) for (let j = 0; j <= ny; j++) if (onFloor(b.x + (i / nx) * w, b.y + (j / ny) * h).length) return false;
    return true;
  };
  /** From the label's edge toward the room's anchor, to a little way inside the room; none when another floor is in the way. */
  const leaderOf = (b: Box): [number, number, number, number] | undefined => {
    const cx = b.x + w / 2, cy = b.y + h / 2, L = exact.hypot(g.cx - cx, g.cy - cy) || 1, dx = (g.cx - cx) / L, dy = (g.cy - cy) / L;
    const from = Math.min(Math.abs(dx) > 1e-9 ? w / 2 / Math.abs(dx) : Infinity, Math.abs(dy) > 1e-9 ? h / 2 / Math.abs(dy) : Infinity);
    for (let t = from; t <= L; t += 0.05) {
      const x = cx + dx * t, y = cy + dy * t;
      if (inPolygon(g.outline, x, y)) return [cx + dx * from, cy + dy * from, x + dx * LEADER_IN, y + dy * LEADER_IN];
      if (onFloor(x, y).length) return undefined;
    }
    return undefined;
  };
  for (const gap of [0.5, 1, 1.75, 2.75, 4].map(f => f * h)) {
    // along each side of the room, the spots level with its middle first
    const spots: { b: Box; off: number }[] = [];
    for (let s = -Math.ceil((r.w + w) / 2 / STEP); s <= (r.w + w) / 2 / STEP; s++) for (const y of [r.y - gap - h, r.y + r.h + gap]) spots.push({ b: { x: r.x + r.w / 2 + s * STEP - w / 2, y, w, h }, off: Math.abs(s) });
    for (let s = -Math.ceil((r.h + h) / 2 / STEP); s <= (r.h + h) / 2 / STEP; s++) for (const x of [r.x - gap - w, r.x + r.w + gap]) spots.push({ b: { x, y: r.y + r.h / 2 + s * STEP - h / 2, w, h }, off: Math.abs(s) });
    for (const { b } of spots.sort((p, q) => p.off - q.off)) {
      if (b.x < 0 || b.y < 0 || b.x + w > spec.cols || b.y + h > spec.rows || !clear(b) || !offFloor(b)) continue;
      const leader = leaderOf(b);
      if (leader) return { at: [b.x - block.x, b.y - block.y], leader };
    }
  }
  return undefined;
}
