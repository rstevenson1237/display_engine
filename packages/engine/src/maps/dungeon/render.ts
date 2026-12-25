/**
 * Dungeon → SVG, in black and white. Layers in a fixed order, each its own `<g id="…">`: rock (hatching along the
 * walls), floors (walls and white floor), grid, doors, symbols, numbers, labels, then the title, scale bar and compass.
 * Any layer can be turned off, so the same file gives the bare plan or the keyed map once labels are added.
 *
 * Walls come from stroking: every floor shape is stroked thick in black, then every floor shape is filled white on
 * top, so where a corridor runs into a room (or two rooms overlap) the walls between them disappear on their own.
 */
import { rng } from '../../primitives/rng.ts';
import { compassSvg, esc, FONT, haloText, n1, windowRect } from '../../primitives/svgdraw.ts';
import { pathData } from '../../primitives/trace.ts';
import { frameOf, sizeAttrs, type Crop, type SizeUnit } from '../../primitives/view.ts';
import type { MapField } from '../terrain/generate.ts';
import type { MapSpec } from '../terrain/spec.ts';
import { overlaps, PAGE_PT, PAGE_SYMBOL_MM, pageUnit, placeLabels, pointsToPx, textBox, type Box } from '../../primitives/page.ts';
import { inPolygon, layoutDungeon, type DoorGeom, type DungeonLayout } from './layout.ts';
import { DOOR_NAMES, isFloor, type DoorKind, type DungeonLabel, type DungeonSpec, type RockStyle, type Room } from './spec.ts';
import { SYMBOLS, symbolScale, symbolSvg } from './symbols.ts';
import { wavyEdges } from './edging.ts';
import { layoutExits } from './exits.ts';
import { area2 } from './geom.ts';
import { coversContent, placeFurniture, type FurnitureItem, type FurnitureLayout } from './furniture.ts';
import { clipSheet, isWindow, underlaySvg } from './underlay.ts';
import { nameSize, numberSize, roomLabelLayout } from './roomlabels.ts';
import { markScale, NOTE_OF, withMarks } from './marks.ts';
import { ownersAt } from './floor.ts';
import { turnedGrids, type TurnedGridGeom } from './grids.ts';
import { hullSeams, layoutHulls } from './hulls.ts';
import { layoutWalls } from './walls.ts';

export const DUNGEON_LAYERS = ['underlay', 'rock', 'hulls', 'floors', 'water', 'buildings', 'enclosure', 'rings', 'grid', 'edging', 'exits', 'doors', 'symbols', 'cellars', 'numbers', 'labels', 'legend', 'title', 'scale', 'compass'] as const;
export type DungeonLayer = (typeof DUNGEON_LAYERS)[number];

const INK = '#000000', PAPER = '#ffffff';

/**
 * The colours a map is drawn in (`style.palette`; black on white by default). `rock` falls back to `style.rockColor`.
 * `hatch` is the colour of the rock's hatching: the rock's colour where the file sets one, else the ink.
 */
export interface DungeonPalette {
  paper: string; rock: string; floor: string; ink: string; wall: string; grid: string; partition: string; hatch: string; water: string; open: string;
  /** The grid colour was set, so it is drawn as given, not faint. */ gridSet: boolean;
}
const ROCK_COLOR = '#bdbdbd';
/** A colour's lightness, 0 (black) to 1 (white). */
export function lightness(hex: string): number {
  const v = parseInt(hex.slice(1), 16), r = (v >> 16) & 255, g = (v >> 8) & 255, b = v & 255;
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}
/** A colour moved toward white by `t` (0 the colour, 1 white). */
const lighten = (hex: string, t: number): string => `#${[1, 3, 5].map(i => { const v = parseInt(hex.slice(i, i + 2), 16); return Math.round(v + (255 - v) * t).toString(16).padStart(2, '0'); }).join('')}`;
/** Water where the palette names none: pale under dark ink, deep under light ink, so labels on it can be read. */
const WATER = '#bcd6e0', DEEP_WATER = '#2f5566';
export function paletteOf(spec: Pick<DungeonSpec, 'style'>): DungeonPalette {
  const p = spec.style.palette ?? {}, ink = p.ink ?? INK, rockSet = p.rock ?? spec.style.rockColor, rock = rockSet ?? ROCK_COLOR, wall = p.wall ?? ink;
  // light ink on white paper cannot be read: the title, scale bar and legend then stand on the rock's colour (or black)
  const paper = p.paper ?? (lightness(ink) > 0.6 ? (rockSet && lightness(rockSet) < 0.4 ? rockSet : '#000000') : PAPER);
  return {
    paper, rock, floor: p.floor ?? PAPER, ink, wall, grid: p.grid ?? ink, gridSet: p.grid !== undefined,
    water: p.water ?? (lightness(ink) > 0.6 ? DEEP_WATER : WATER), open: p.open ?? lighten(p.floor ?? PAPER, 0.55),
    partition: p.partition ?? (wall.toLowerCase() === rock.toLowerCase() ? ink : wall), hatch: rockSet ?? ink,
  };
}

export interface RenderDungeonOptions {
  /** Pixels per cell (default 40). */
  ppu?: number;
  /** Layers to turn on or off; unset layers follow the file (grid, numbers, scale bar, compass, title, hatching). */
  layers?: Partial<Record<DungeonLayer, boolean>>;
  /** A layout already made from this spec. */
  layout?: DungeonLayout;
  /** A window on the sheet, in cells: the render is the full sheet's, cut to it, with the furniture inside the window. */
  crop?: Crop;
  /** The unit of the SVG's width and height (default px). */
  unit?: SizeUnit;
  /** The map named by the file's `underlay` (read by the caller: the engine reads no files). Without it the underlay is not drawn. */
  underlay?: { map: MapSpec; field?: MapField };
  /**
   * Output pixels per millimetre on the page (`--fit` sets it, `--page-scale` gives it). Label sizes, symbol sizes and
   * stroke widths are then set in points and millimetres on the page, and labels are kept off one another. Unset: sizes
   * follow `ppu`.
   */
  pageScale?: number;
}

/** A tone for the roof of a `building`, and the line along its ridge. */
const ROOF = '#dcdcdc', RIDGE = '#8c8c8c';

/** What a room is, whatever the file leaves out. */
const fillOf = (r: Room) => r.fill ?? 'floor';

/** A label that found no free spot: an overlay label, with its index in `overlay.labels`, or a room's own label, with the room's id. */
export interface UnplacedLabel { index?: number; room?: string; text: string }

const BASE_PX = { area: 24, name: 15, note: 12 } as const;

/** A label's font size in pixels: its kind's default (points on the page with a page scale, else relative to `u`) times `size`. */
function labelSize(l: DungeonLabel, u: number, pageScale?: number): number {
  return (pageScale ? pointsToPx(PAGE_PT.dungeon[l.kind], pageScale) : BASE_PX[l.kind] * u) * (l.size ?? 1);
}


/**
 * Where each overlay label is drawn, and the labels that could not be kept clear of the others or of a symbol or a room's
 * badge and name (only with a page scale, when the labels are moved). The lines of one exit note move together. A note that
 * cannot lie whole in its room at the page's scale goes outside it, off every other room's floor (onto the rock where it can),
 * with a `leader` (px: from the mark's edge to the note) drawn to its mark.
 */
export function dungeonLabelLayout(spec: DungeonSpec, k: number, pageScale?: number, l: DungeonLayout = layoutDungeon(spec), numbers = spec.numbers): { at: { x: number; y: number }[]; unplaced: UnplacedLabel[]; leaders: [number, number, number, number][] } {
  const raw = spec.overlay.labels.map(lb => ({ x: lb.x * k, y: lb.y * k }));
  if (!pageScale) return { at: raw, unplaced: [], leaders: [] };
  const u = pageUnit(pageScale), mark = PAGE_SYMBOL_MM * pageScale, obstacles: Box[] = spec.overlay.symbols.map(s => { const z = mark * (s.scale ?? 1); return { x: s.x * k - z / 2, y: s.y * k - z / 2, w: z, h: z }; });
  // the rooms' badges and names, where they are drawn
  for (const r of roomLabelLayout(spec, l, { ppu: k, pageScale, numbers })) for (const b of [r.badge, r.name]) if (b) obstacles.push({ x: b.x * k, y: b.y * k, w: b.w * k, h: b.h * k });
  const boxOf = (lb: DungeonLabel) => {
    const size = labelSize(lb, u, pageScale), text = lb.kind === 'area' ? lb.text.toUpperCase() : lb.text;
    return textBox(text, lb.x * k, lb.y * k + size * 0.35, size, { bold: lb.kind !== 'note', spacing: lb.kind === 'area' ? size * 0.16 : 0 });
  };
  // the labels as placed units: a note's lines are one unit, with the box round them all
  const units: { lines: number[]; box: Box; x: number; y: number; outside?: { at: [number, number]; room: number } }[] = [], byGroup = new Map<number, number>();
  spec.overlay.labels.forEach((lb, i) => {
    const note = NOTE_OF.get(lb), box = boxOf(lb), at = note ? byGroup.get(note.group) : undefined;
    if (at === undefined) {
      if (note) byGroup.set(note.group, units.length);
      units.push({ lines: [i], box, x: lb.x * k, y: lb.y * k, ...(note?.outside ? { outside: { at: note.at, room: note.room } } : {}) });
      return;
    }
    const u0 = units[at], x0 = Math.min(u0!.box.x, box.x), y0 = Math.min(u0!.box.y, box.y);
    u0!.box = { x: x0, y: y0, w: Math.max(u0!.box.x + u0!.box.w, box.x + box.w) - x0, h: Math.max(u0!.box.y + u0!.box.h, box.y + box.h) - y0 };
    u0!.lines.push(i);
  });
  const inside = units.filter(v => !v.outside), outside = units.filter(v => v.outside), gap = pageScale * 0.3;
  const placed = placeLabels(inside.map(v => ({ x: v.x, y: v.y, box: v.box, clear: 0 })), obstacles, { x: 0, y: 0, w: spec.cols * k, h: spec.rows * k }, gap);
  const at = raw.map(p => ({ ...p })), unplaced: UnplacedLabel[] = [], leaders: [number, number, number, number][] = [], taken = obstacles.slice();
  const move = (v: (typeof units)[number], dx: number, dy: number) => { for (const i of v.lines) at[i] = { x: raw[i]!.x + dx, y: raw[i]!.y + dy }; };
  inside.forEach((v, j) => {
    const p = placed[j];
    move(v, p!.x - v.x, p!.y - v.y);
    taken.push({ ...v.box, x: v.box.x + p!.x - v.x, y: v.box.y + p!.y - v.y });
    if (!p!.placed) for (const i of v.lines) unplaced.push({ index: i, text: spec.overlay.labels[i]!.text });
  });
  // a note outside its room: round its mark, further out step by step, clear of every label and mark, on the sheet, and off
  // the floor of every other room and passage (the rock first, then its own room's floor)
  const W = spec.cols * k, H = spec.rows * k;
  for (const v of outside) {
    const [mx, my] = [v.outside!.at[0] * k, v.outside!.at[1] * k], { w, h } = v.box, own = v.outside!.room;
    const floorAt = (x: number, y: number) => ownersAt(l, x / k, y / k).filter(o => !('room' in o && o.room === own)).length ? 2 : ownersAt(l, x / k, y / k).length ? 1 : 0;
    const cost = (b: Box) => {
      let worst = 0;
      for (const fx of [0, 0.5, 1]) for (const fy of [0, 0.5, 1]) worst = Math.max(worst, floorAt(b.x + fx * b.w, b.y + fy * b.h));
      return worst;
    };
    let best: { b: Box; c: number } | undefined;
    for (const r of [0.6, 0.9, 1.3, 1.8, 2.5, 3.4, 4.5]) {
      for (let s = 0; s < 16; s++) {
        const ang = (s * Math.PI) / 8, dx = Math.cos(ang), dy = Math.sin(ang);
        // the box's centre far enough along the ray that its near edge is r marks from the mark's centre
        const reach = r * mark + Math.min(Math.abs(dx) > 1e-9 ? w / 2 / Math.abs(dx) : Infinity, Math.abs(dy) > 1e-9 ? h / 2 / Math.abs(dy) : Infinity);
        const b: Box = { x: mx + dx * reach - w / 2, y: my + dy * reach - h / 2, w, h };
        if (b.x < 0 || b.y < 0 || b.x + w > W || b.y + h > H || taken.some(t => overlaps(b, t, gap))) continue;
        const c = cost(b);
        if (c < 2 && (!best || c < best.c)) best = { b, c };
        if (best?.c === 0) break;
      }
      if (best) break;
    }
    if (!best) { for (const i of v.lines) unplaced.push({ index: i, text: spec.overlay.labels[i]!.text }); taken.push(v.box); continue; }
    const { b } = best, cx = b.x + w / 2, cy = b.y + h / 2;
    move(v, cx - (v.box.x + w / 2), cy - (v.box.y + h / 2));
    taken.push(b);
    // the leader: from the mark's edge toward the note, to the nearest point of its box
    const nx = Math.max(b.x, Math.min(b.x + w, mx)), ny = Math.max(b.y, Math.min(b.y + h, my)), d = Math.hypot(nx - mx, ny - my);
    if (d > mark / 2) leaders.push([mx + ((nx - mx) / d) * (mark / 2), my + ((ny - my) / d) * (mark / 2), nx, ny]);
  }
  unplaced.sort((p, q) => (p.index ?? 0) - (q.index ?? 0));
  return { at, unplaced, leaders };
}

/** The legend's name for a symbol: its name up to the first bracket. */
export const LEGEND_NAMES = (kind: string): string => (SYMBOLS[kind]! ?? SYMBOLS.trap!).name.split(' (')[0]!;

/** How the rock is drawn: `style.rock`, else hatching unless `hatch` is none. */
export const rockOf = (spec: DungeonSpec): RockStyle => spec.style.rock ?? (spec.style.hatch === 'none' ? 'none' : 'hatch');

/** Which layers render: everything on, the optional ones as the file says, then the caller's overrides. */
export function dungeonLayersFor(spec: DungeonSpec, over: Partial<Record<DungeonLayer, boolean>> = {}): Record<DungeonLayer, boolean> {
  const on = Object.fromEntries(DUNGEON_LAYERS.map(l => [l, true])) as Record<DungeonLayer, boolean>;
  on.rock = rockOf(spec) !== 'none' || !!spec.areas?.length; on.underlay = !!spec.underlay; on.enclosure = !!spec.walls?.length; on.hulls = !!spec.hulls?.length; on.water = spec.rooms.some(r => r.flooded); on.rings = !!spec.rings?.length; on.edging = spec.rooms.some(r => r.edge === 'wavy'); on.legend = !!spec.legend; on.grid = spec.grid.show; on.numbers = spec.numbers;
  on.scale = spec.scaleBar; on.compass = spec.compass; on.title = !!spec.title;
  return { ...on, ...over };
}

/**
 * Rock hatching: clusters of three short parallel strokes at random angles (the classic hand-hatched look), in a
 * seamless tile `cells` wide. Fixed seed, so every render of every map hatches the same way.
 */
function hatchPattern(k: number, INK: string, cells = 4): string {
  const T = cells * k, r = rng(7), step = 0.5 * k, L = 0.42 * k, gap = 0.11 * k, sw = Math.max(0.8, 0.045 * k);
  let d = '';
  for (let gy = 0; gy < T / step; gy++) for (let gx = 0; gx < T / step; gx++) {
    const cx = (gx + 0.5 + (r() - 0.5) * 0.5) * step, cy = (gy + 0.5 + (r() - 0.5) * 0.5) * step, a = r() * Math.PI;
    const dx = Math.cos(a) * L / 2, dy = Math.sin(a) * L / 2, px = -Math.sin(a) * gap, py = Math.cos(a) * gap;
    for (const ox of [-T, 0, T]) for (const oy of [-T, 0, T]) {
      const x = cx + ox, y = cy + oy;
      if (x < -L || y < -L || x > T + L || y > T + L) continue;
      for (const s of [-1, 0, 1]) d += `M${n1(x - dx + px * s)} ${n1(y - dy + py * s)}L${n1(x + dx + px * s)} ${n1(y + dy + py * s)}`;
    }
  }
  return `<pattern id="hatch" patternUnits="userSpaceOnUse" width="${n1(T)}" height="${n1(T)}"><path d="${d}" stroke="${INK}" stroke-width="${n1(sw)}" stroke-linecap="round"/></pattern>`;
}

/** Water's marks: short double ripples, staggered, in a seamless tile. */
function wavePattern(k: number, INK: string): string {
  const T = 2 * k, w = 0.34 * k, a = 0.12 * k, ripple = (x: number, y: number) => `M${n1(x)} ${n1(y)}q${n1(w / 2)} ${n1(-a)} ${n1(w)} 0t${n1(w)} 0`;
  return `<pattern id="waves" patternUnits="userSpaceOnUse" width="${n1(T)}" height="${n1(T)}"><path d="${ripple(0.16 * k, 0.5 * k)}${ripple(1.16 * k, 1.5 * k)}" fill="none" stroke="${INK}" stroke-opacity="0.45" stroke-width="${n1(Math.max(0.7, 0.045 * k))}" stroke-linecap="round"/></pattern>`;
}

/** Open ground's marks: small flecks scattered in a seamless tile. Fixed seed, so every render flecks the same way. */
function fleckPattern(k: number, INK: string): string {
  const T = 3 * k, r = rng(11), step = 0.5 * k;
  let d = '';
  for (let gy = 0; gy < T / step; gy++) for (let gx = 0; gx < T / step; gx++) {
    const x = (gx + 0.2 + r() * 0.5) * step, y = (gy + 0.2 + r() * 0.6) * step;
    d += `M${n1(x)} ${n1(y)}h${n1(0.07 * k)}`;
  }
  return `<pattern id="flecks" patternUnits="userSpaceOnUse" width="${n1(T)}" height="${n1(T)}"><path d="${d}" stroke="${INK}" stroke-opacity="0.5" stroke-width="${n1(Math.max(0.7, 0.05 * k))}" stroke-linecap="round"/></pattern>`;
}

/** The door kinds whose marks a reader cannot guess, so the legend names them (a plain door, a double door and an arch explain themselves). */
const LEGEND_DOORS: DoorKind[] = ['locked', 'secret', 'portcullis'];

function doorSvg(door: DoorGeom, k: number, t: number, u: number, pal: DungeonPalette, glyph: 'bar' | 'square' = 'bar'): string {
  const dr = drawnDoor(door), INK = pal.ink, PAPER = pal.floor, TH = { ink: INK, paper: pal.paper, halo: PAPER };
  const W = dr.width * k, d = Math.max(t * 1.5, 0.28 * k), hw = W / 2, sw = n1(Math.max(1, 1.4 * u));
  const rect = (x: number, y: number, w: number, h: number, fill: string) => `<rect x="${n1(x)}" y="${n1(y)}" width="${n1(w)}" height="${n1(h)}" fill="${fill}"${fill === PAPER ? ` stroke="${INK}" stroke-width="${sw}"` : ''}/>`;
  // a door (or two leaves of a double door) as a thin bar across the opening, or as squares with a jamb each side
  const leaves = (n: number) => {
    let out = '';
    const lw = W / n;
    for (let i = 0; i < n; i++) out += glyph === 'square' ? rect(-lw / 2, -hw + i * lw, lw, lw, PAPER) : rect(-d / 2, -hw + i * lw, d, lw, PAPER);
    if (glyph === 'square') { const j = Math.max(2, 0.14 * k); out += rect(-t / 2, -hw - j, t, j, INK) + rect(-t / 2, hw, t, j, INK); }
    return out;
  };
  let g = '';
  if (dr.kind === 'door') g = leaves(1);
  else if (dr.kind === 'double') g = leaves(2);
  else if (dr.kind === 'locked') g = rect(-d / 2, -hw, d, W, PAPER) + `<path d="M${n1(-d / 2)} 0H${n1(d / 2)}" stroke="${INK}" stroke-width="${n1(Math.max(2, d * 0.35))}"/>`;
  else if (dr.kind === 'secret') g = rect(-t / 2 - 0.5, -hw - 0.5, t + 1, W + 1, INK);
  else if (dr.kind === 'portcullis') {
    const n = Math.max(3, Math.round(dr.width * 4));
    for (let i = 0; i < n; i++) g += `<circle cy="${n1(-hw + (W * (i + 0.5)) / n)}" r="${n1(Math.max(1.2, 0.06 * k))}" fill="${INK}"/>`;
  } else if (dr.kind === 'arch') {
    // an end flush with a room wall that runs on (a corridor leaving at the room's corner) gets a stub of wall along the door's
    // line, so the arch is narrower than its corridor and the passage reads apart from the room
    const s = Math.min(0.25 * k, W / 4), [f0, f1] = dr.flush ?? [false, false];
    if (f0) g += rect(-t / 2, -hw - t / 2, t, s + t / 2, INK);
    if (f1) g += rect(-t / 2, hw - s, t, s + t / 2, INK);
    g += rect(-d / 2, -hw + (f0 ? s : 0) - d * 0.25, d, d * 0.6, INK) + rect(-d / 2, hw - (f1 ? s : 0) - d * 0.35, d, d * 0.6, INK);
  }
  // stand on the wall: the outline is the floor's edge and the wall is t thick outside it (a shared wall is centred on the line)
  const off = dr.inner ? 0 : t / 2, ox = dr.x * k + Math.cos((dr.angle * Math.PI) / 180) * off, oy = dr.y * k + Math.sin((dr.angle * Math.PI) / 180) * off;
  let out = `<g transform="translate(${n1(ox)} ${n1(oy)}) rotate(${n1(dr.angle)})">${g}</g>`;
  if (dr.kind === 'secret') {
    const fs = Math.max(10, 0.5 * k);
    out += haloText('S', ox, oy + fs * 0.35, fs, INK, TH, 'font-weight="700"');
  }
  return out;
}

/** A door as drawn: across its `span` when the corridor meets the wall at a slant (facing the same way), else as laid out. */
function drawnDoor(d: DoorGeom): DoorGeom {
  if (!d.span) return d;
  const [[ax, ay], [bx, by]] = d.span, w = Math.hypot(bx - ax, by - ay);
  if (w < 1e-6) return d;
  let a = Math.atan2(bx - ax, -(by - ay)); // a normal to the span
  const da = (d.angle * Math.PI) / 180;
  if (Math.cos(a) * Math.cos(da) + Math.sin(a) * Math.sin(da) < 0) a += Math.PI;
  return { ...d, x: (ax + bx) / 2, y: (ay + by) / 2, angle: (a * 180) / Math.PI, width: w, flush: undefined };
}

/** Text broken into lines of at most `max` characters, at spaces (a longer word keeps a line of its own). */
export function wrapText(text: string, max: number): string[] {
  const lines: string[] = [];
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const last = lines[lines.length - 1];
    if (last !== undefined && last.length + 1 + word.length <= max) lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word);
  }
  return lines.length ? lines : [''];
}

/** A circle as a closed polygon of points, for a ring. */
function ringPoints([cx, cy]: [number, number], r: number): number[] {
  const n = Math.max(24, Math.min(160, Math.round(r * 16))), out: number[] = [];
  for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; out.push(cx + Math.cos(a) * r, cy + Math.sin(a) * r); }
  return out;
}

/** A ring turned clockwise on screen (the way `roomOutline` draws a rectangle). */
function clockwise(p: number[]): number[] {
  if (area2(p) >= 0) return p;
  const out: number[] = [];
  for (let i = p.length - 2; i >= 0; i -= 2) out.push(p[i]!, p[i + 1]!);
  return out;
}

/** Drawing wrapped in a link when there is one (the PNG ignores it; an SVG viewer follows it). */
export const linked = (href: string | undefined, svg: string): string => (href ? `<a href="${esc(href)}">${svg}</a>` : svg);

/** A round number of cells for the scale bar, about a fifth of the map wide. */
function scaleCells(width: number): number {
  const target = width / 5;
  for (const n of [2, 4, 6, 8, 10, 12, 16, 20, 24, 30, 40]) if (n >= target * 0.75) return n;
  return Math.max(1, Math.round(target));
}

/** The title, scale bar, compass and legend as furniture items, and where each goes (see `furniture.ts`). */
export function dungeonFurniture(spec: DungeonSpec, o: RenderDungeonOptions = {}, l: DungeonLayout = o.layout ?? layoutDungeon(spec), on = dungeonLayersFor(spec, o.layers)): FurnitureLayout {
  const k = o.ppu ?? 40, u = o.pageScale ? pageUnit(o.pageScale) : k / 40, fr = frameOf(o.crop, spec.cols, spec.rows, k), pad = 12 * u;
  const pal = paletteOf(spec), INK = pal.ink, PAPER = pal.paper, TH = { ink: INK, paper: PAPER, halo: pal.floor };
  const box = (x: number, y: number, w: number, h: number) => `<rect x="${n1(x)}" y="${n1(y)}" width="${n1(w)}" height="${n1(h)}" rx="${n1(4 * u)}" fill="${PAPER}" stroke="${INK}" stroke-width="${n1(u)}"/>`;
  const items: FurnitureItem[] = [];

  if (on.legend) {
    // the entries: the symbols used, then the doors that need naming, then the looks a room can have; each draws its key in an 18u box round 0, 0
    const swatch = (fill: string, marks: string) => `<rect x="${n1(-8 * u)}" y="${n1(-6 * u)}" width="${n1(16 * u)}" height="${n1(12 * u)}" fill="${fill}" stroke="${INK}" stroke-width="${n1(u)}"/>${marks}`;
    const ripple = (x: number, y: number) => `<path d="M${n1(x * u)} ${n1(y * u)}q${n1(2 * u)} ${n1(-2 * u)} ${n1(4 * u)} 0t${n1(4 * u)} 0" fill="none" stroke="${INK}" stroke-opacity="0.6" stroke-width="${n1(0.8 * u)}" stroke-linecap="round"/>`;
    const flecks = [[-5, -3], [0, -2], [4, -3.4], [-3, 1], [2, 2], [5, 0.6], [-5.6, 3.4], [-0.6, 4]].map(([x, y]) => `M${n1(x! * u)} ${n1(y! * u)}h${n1(1.2 * u)}`).join('');
    const entries: { name: string; draw: string }[] = [...new Set(spec.overlay.symbols.map(s => s.kind))].map(kind => ({
      name: LEGEND_NAMES(kind), draw: `<g transform="scale(${((18 * u) / 20).toFixed(3)})">${(SYMBOLS[kind]! ?? SYMBOLS.trap!).svg.replaceAll('{ink}', INK).replaceAll('{fill}', pal.floor)}</g>`,
    }));
    if (on.doors) for (const kind of LEGEND_DOORS) if (l.doors.some(d => d.kind === kind)) {
      // the door in a stretch of wall, as the map draws it
      const size = 14 * u, t = 2.4 * u, w = 0.62, gap = (w * size) / 2;
      entries.push({ name: DOOR_NAMES[kind], draw: `<path d="M0 ${n1(-9 * u)}V${n1(-gap)}M0 ${n1(gap)}V${n1(9 * u)}" stroke="${pal.wall}" stroke-width="${n1(t)}"/>${doorSvg({ x: 0, y: 0, angle: 0, width: w, kind, corridor: -1, inner: true }, size, t, u, pal, spec.style.doors)}` });
    }
    if (on.floors && spec.rooms.some(r => r.fill === 'open')) entries.push({ name: 'Open to the sky', draw: swatch(pal.open, `<path d="${flecks}" stroke="${INK}" stroke-opacity="0.7" stroke-width="${n1(u)}" stroke-linecap="round"/>`) });
    if (on.water && spec.rooms.some(r => r.flooded)) entries.push({ name: 'Flooded', draw: swatch(pal.water, ripple(-6, -1) + ripple(-2, 3.4)) });
    if (entries.length) {
      // a long legend runs in columns, so it stands no taller than about a third of the map (a map is not shrunk to fit it);
      // in a band right of the map it may stand as tall as the map, so it takes fewer columns from the page's width.
      // A column is as wide as its longest name needs.
      const rh = 22 * u, fs = 12 * u, f = spec.furniture, beside = f?.place === 'outside' && f.side === 'right';
      const cw = 36 * u + Math.max(...entries.map(e => textBox(e.name, 0, 0, fs, { bold: false }).w)) + 14 * u;
      const rows = Math.max(6, Math.floor((beside ? fr.h - 2 * pad - 12 * u : fr.h * 0.34) / rh)), cols = Math.ceil(entries.length / rows), per = Math.ceil(entries.length / cols);
      const w = cols * cw, h = per * rh + 12 * u;
      items.push({
        id: 'legend', rank: 2, w, h, over: { x: fr.r - w - pad, y: fr.b - h - pad },
        draw: (x, y) => {
          let g = box(x, y, w, h);
          entries.forEach((e, i) => {
            const cx = x + Math.floor(i / per) * cw, sy = y + 6 * u + (i % per) * rh + rh / 2;
            g += `<g transform="translate(${n1(cx + 18 * u)} ${n1(sy)})">${e.draw}</g>`;
            g += `<text x="${n1(cx + 36 * u)}" y="${n1(sy + fs * 0.35)}" font-size="${n1(fs)}" fill="${INK}">${esc(e.name)}</text>`;
          });
          return `<g id="legend">${g}</g>`;
        },
      });
    }
  }

  if (on.scale) {
    const n = scaleCells(fr.w / k), len = n * k, fs = 11 * u, seg = Math.min(4, n), h = 40 * u;
    // on a narrow map the note under the bar is wider than the bar
    const note = `1 square = ${spec.scale.perCell} ${spec.scale.unit}`, noteW = textBox(note, 0, 0, fs * 0.85, { bold: false }).w, w = Math.max(len + 34 * u, noteW + 16 * u);
    items.push({
      id: 'scale', rank: 1, w, h, over: { x: fr.x + pad, y: fr.b - pad - 38 * u },
      draw: (bx, by) => {
        const x = bx + 8 * u, y = by + 18 * u;
        let g = box(bx, by, w, h);
        for (let i = 0; i < seg; i++) g += `<rect x="${n1(x + (len / seg) * i)}" y="${n1(y)}" width="${n1(len / seg)}" height="${n1(5 * u)}" fill="${i % 2 ? PAPER : INK}" stroke="${INK}" stroke-width="${n1(0.8 * u)}"/>`;
        g += `<text x="${n1(x)}" y="${n1(y - 5 * u)}" font-size="${n1(fs)}" fill="${INK}" text-anchor="middle">0</text>`;
        g += `<text x="${n1(x + len)}" y="${n1(y - 5 * u)}" font-size="${n1(fs)}" fill="${INK}" text-anchor="middle">${n * spec.scale.perCell} ${esc(spec.scale.unit)}</text>`;
        g += `<text x="${n1(Math.max(x + len / 2, x + noteW / 2))}" y="${n1(y + 16 * u)}" font-size="${n1(fs * 0.85)}" fill="${INK}" text-anchor="middle">${esc(note)}</text>`;
        return `<g id="scale">${g}</g>`;
      },
    });
  }

  // the compass: a disc 18u across with N above it, in a 40u × 52u box
  if (on.compass) items.push({ id: 'compass', rank: 3, w: 40 * u, h: 52 * u, over: { x: fr.r - pad - 42 * u, y: fr.y + pad }, draw: (x, y) => compassSvg(x + 20 * u, y + 32 * u, 18 * u, u, TH) });

  if (on.title && spec.title) {
    const fs = 24 * u, w = Math.max(120 * u, spec.title.length * fs * 0.62 + 30 * u), h = fs * 1.7, title = spec.title;
    items.push({ id: 'title', rank: 0, w, h, over: { x: fr.x + pad, y: fr.y + pad }, draw: (x, y) => `<g id="title">${box(x, y, w, h)}<text x="${n1(x + w / 2)}" y="${n1(y + fs * 1.18)}" font-size="${n1(fs)}" font-weight="700" letter-spacing="${n1(fs * 0.06)}" text-anchor="middle" fill="${INK}">${esc(title)}</text></g>` });
  }

  const f = spec.furniture ?? { place: 'over' as const };
  return placeFurniture(items, fr, f.place, f.side ?? 'bottom', pad, b => coversContent(spec, l, k, b));
}

/** The render's size in pixels: the window (the whole sheet, or the crop) and the furniture band beside it. */
export function dungeonRenderSize(spec: DungeonSpec, o: RenderDungeonOptions = {}): { width: number; height: number; band: { right: number; bottom: number } } {
  // measured on the file as drawn: with its rooms' exits among the marks (their kinds are in the legend)
  const k = o.ppu ?? 40, fr = frameOf(o.crop, spec.cols, spec.rows, k), l = o.layout ?? layoutDungeon(spec);
  const band = dungeonFurniture(withMarks(spec, l, markScale(k, o.pageScale)).spec, o, l).band;
  return { width: fr.w + band.right, height: fr.h + band.bottom, band };
}

export function renderDungeonSvg(file: DungeonSpec, o: RenderDungeonOptions = {}): string {
  const k = o.ppu ?? 40, l = o.layout ?? layoutDungeon(file), spec = withMarks(file, l, markScale(k, o.pageScale)).spec, on = dungeonLayersFor(spec, o.layers);
  const W = spec.cols * k, H = spec.rows * k, u = o.pageScale ? pageUnit(o.pageScale) : k / 40, t = 0.14 * k * spec.style.wall, fr = frameOf(o.crop, spec.cols, spec.rows, k);
  const tp = 0.14 * k * (spec.style.partition ?? spec.style.wall), rock = rockOf(spec), pal = paletteOf(spec), rockFill = pal.rock;
  // the paper, the ink (labels, doors, symbols), the floor, and the walls (the ink unless the palette says)
  const INK = pal.ink, PAPER = pal.paper, FLOOR = pal.floor, WALL = pal.wall, TH = { ink: INK, paper: PAPER, halo: FLOOR };
  const parts: string[] = [`<rect width="${W}" height="${H}" fill="${PAPER}"/>`], defs: string[] = [];
  // floor shapes: the floor rooms and natural passages (filled), and built corridors (stroked to their width)
  // every ring turns the same way, so where floors overlap the non-zero fill adds them up instead of cutting a hole
  const roomD = pathData([...l.rooms.filter(g => isFloor(g.room)).map(g => ({ pts: clockwise(g.outline), closed: true })), ...l.corridors.flatMap(c => (c.outline ? [{ pts: clockwise(c.outline), closed: true }] : []))], k);
  const corr = l.corridors.filter(c => !c.outline).map(c => ({ d: pathData([{ pts: c.pts, closed: false }], k), w: c.width * k }));

  if (on.underlay && spec.underlay && o.underlay) parts.push(underlaySvg(spec, o.underlay.map, k, o.underlay.field, undefined, o.crop, u));

  // the level's ground: the rock and the grid are drawn inside it
  if (spec.bounds) defs.push(`<clipPath id="bounds-clip"><path d="${pathData([{ pts: spec.bounds, closed: true }], k)}"/></clipPath>`);
  // in a window, a clipped or masked layer holds a rect over it and none stands in another (see `clipped` in svgdraw.ts)
  const window = isWindow(fr, W, H), pane = window ? windowRect(fr) : '';
  const inBounds = (g: string) => (spec.bounds ? `<g clip-path="url(#bounds-clip)">${pane}${g}</g>` : g);
  const wet = on.water ? l.rooms.filter(g => g.room.flooded) : [];
  if (wet.length || (on.rock && rock === 'water')) defs.push(wavePattern(k, pal.ink));
  if (on.rock) {
    const hatched = rock === 'hatch' || spec.areas?.some(a => a.kind === 'rock');
    if (hatched) defs.push(hatchPattern(k, pal.hatch));
    const band = spec.style.band * k;
    let g = rock === 'solid' ? `<rect width="${W}" height="${H}" fill="${rockFill}"/>`
      : rock === 'none' ? ''
      : rock === 'water' ? `<rect width="${W}" height="${H}" fill="${pal.water}"/><rect width="${W}" height="${H}" fill="url(#waves)"/>`
      : spec.style.hatch === 'full' ? `<rect width="${W}" height="${H}" fill="url(#hatch)"/>`
      : `<g fill="url(#hatch)" stroke="url(#hatch)" stroke-linejoin="round" stroke-linecap="round">${roomD ? `<path d="${roomD}" stroke-width="${n1(2 * (t + band))}"/>` : ''}${corr.map(c => `<path d="${c.d}" fill="none" stroke-width="${n1(c.w + 2 * (t + band))}"/>`).join('')}</g>`;
    // rock within the level is drawn as rock; a void is open paper, edged with a dashed line
    for (const a of spec.areas ?? []) {
      const d = pathData([{ pts: a.points, closed: true }], k);
      g += a.kind === 'rock' ? `<path d="${d}" fill="${rock === 'solid' ? rockFill : 'url(#hatch)'}" stroke="${INK}" stroke-width="${n1(u)}"/>`
        : `<path d="${d}" fill="${PAPER}" stroke="${INK}" stroke-width="${n1(1.4 * u)}" stroke-dasharray="${n1(5 * u)} ${n1(3 * u)}"/>`;
    }
    parts.push(`<g id="rock">${inBounds(g)}</g>`);
  }
  if (spec.bounds) parts.push(`<path id="bounds" d="${pathData([{ pts: spec.bounds, closed: true }], k)}" fill="none" stroke="${INK}" stroke-width="${n1(1.5 * u)}"/>`);

  // ships' hulls: solid timber round the rooms, its planks running from stern to bow
  if (on.hulls && spec.hulls?.length) {
    const g = layoutHulls(spec, l).map(h => {
      const d = pathData([{ pts: h.ring, closed: true }], k), planks = hullSeams(h).map(([x0, y0, x1, y1]) => `M${n1(x0 * k)} ${n1(y0 * k)}L${n1(x1 * k)} ${n1(y1 * k)}`).join('');
      return `<g id="hull-${h.index}"><path d="${d}" fill="${rockFill}"/><path d="${planks}" stroke="${INK}" stroke-opacity="0.3" stroke-width="${n1(0.8 * u)}"/><path d="${d}" fill="none" stroke="${WALL}" stroke-width="${n1(h.thickness * k)}" stroke-linejoin="round"/></g>`;
    }).join('');
    parts.push(`<g id="hulls">${g}</g>`);
  }

  // the floor's shape: rooms filled, corridors stroked to their width (square ends, so dead ends close with a wall)
  const floor = (fill: string, extra: number) =>
    (roomD ? `<path d="${roomD}" fill="${fill}"${extra ? ` stroke="${fill}" stroke-width="${n1(extra * 2)}" stroke-linejoin="miter"` : ''}/>` : '') +
    corr.map(c => `<path d="${c.d}" fill="none" stroke="${fill}" stroke-width="${n1(c.w + extra * 2)}" stroke-linecap="square" stroke-linejoin="miter"/>`).join('');
  // the walls rooms share: drawn over the floor, as thick as an outer wall shows, with the openings left out
  // the walls rooms share, grouped by their stroke: the plain wall, a wall of its own weight, a dashed one
  const groups = new Map<string, { weight: number; dashed: boolean; d: string }>();
  l.partitions.forEach((p, i) => {
    const st = l.partitionStyle?.[i] ?? null, weight = st?.weight !== undefined ? 0.14 * k * st.weight : tp, dashed = !!st?.dashed, key = `${n1(weight)}${dashed ? 'd' : ''}`;
    const g = groups.get(key) ?? { weight, dashed, d: '' };
    g.d += `M${n1(p[0]! * k)} ${n1(p[1]! * k)}L${n1(p[2]! * k)} ${n1(p[3]! * k)}`;
    groups.set(key, g);
  });
  const inner = [...groups.values()].map((g, i) => `<path id="partitions${i ? `-${i}` : ''}" d="${g.d}" stroke="${pal.partition}" stroke-width="${n1(g.weight * 1.1)}" stroke-linecap="${g.dashed ? 'butt' : 'square'}"${g.dashed ? ` stroke-dasharray="${n1(0.34 * k)} ${n1(0.22 * k)}"` : ''} fill="none"/>`).join('');
  const outline = (g: DungeonLayout['rooms'][number]) => pathData([{ pts: clockwise(g.outline), closed: true }], k);
  // rooms under the sky: paler, flecked ground, with a line of light along the middle of their outer walls (a low wall seen from above)
  const sky = l.rooms.filter(g => g.room.fill === 'open'), skyD = sky.map(outline).join('');
  if (sky.length) defs.push(fleckPattern(k, INK));
  const openSky = sky.length ? `<g id="open"><path d="${skyD}" fill="${pal.open}"/><path d="${skyD}" fill="url(#flecks)"/></g>` : '';
  const parapet = sky.length ? `<g id="parapets" stroke-linejoin="miter"><path d="${skyD}" fill="none" stroke="${pal.open}" stroke-width="${n1(t * 1.36)}"/><path d="${skyD}" fill="none" stroke="${WALL}" stroke-width="${n1(t * 0.64)}"/></g>` : '';
  // a flooded room's floor lies under water
  const wetD = wet.map(outline).join(''), water = wet.length ? `<g id="water"><path d="${wetD}" fill="${pal.water}"/><path d="${wetD}" fill="url(#waves)"/></g>` : '';
  if (on.floors) parts.push(`<g id="floors"><g id="walls">${floor(WALL, t)}${parapet}</g><g id="floor">${floor(FLOOR, 0)}</g>${openSky}${water}${inner}</g>`);

  const ofFill = (f: string) => l.rooms.filter(g => fillOf(g.room) === f);
  if (on.buildings && ofFill('building').length) {
    const sw = n1(Math.max(1, t * 0.55));
    parts.push(`<g id="buildings">${ofFill('building').map(g => {
      const d = pathData([{ pts: g.outline, closed: true }], k), r = g.room;
      // the roof's ridge runs along the long side, a cell short of each end
      const long = r.w >= r.h, inset = Math.min(0.5, (long ? r.h : r.w) / 2), ridge = r.shape === 'rect' || r.shape === 'octagon' ? (long
        ? `M${n1((r.x + inset) * k)} ${n1((r.y + r.h / 2) * k)}H${n1((r.x + r.w - inset) * k)}` : `M${n1((r.x + r.w / 2) * k)} ${n1((r.y + inset) * k)}V${n1((r.y + r.h - inset) * k)}`) : '';
      return `<path d="${d}" fill="${ROOF}" stroke="${WALL}" stroke-width="${sw}" stroke-linejoin="miter"/>${ridge ? `<path d="${ridge}" stroke="${RIDGE}" stroke-width="${n1(Math.max(1, t * 0.5))}" stroke-linecap="round"/>` : ''}`;
    }).join('')}</g>`);
  }

  if (on.enclosure && spec.walls?.length) {
    const defs2: string[] = [];
    let g = '';
    for (const w of layoutWalls(spec, l)) {
      const ring = pathData([{ pts: w.ring, closed: true }], k), th = w.thickness * k, cut = w.gates.map(gt => `<rect x="${n1(-gt.width * k / 2)}" y="${n1(-th)}" width="${n1(gt.width * k)}" height="${n1(2 * th)}" transform="translate(${n1(gt.x * k)} ${n1(gt.y * k)}) rotate(${n1(gt.angle)})" fill="#000"/>`).join('');
      const mid = `gates-${w.index}`;
      if (cut) defs2.push(`<mask id="${mid}" maskUnits="userSpaceOnUse" x="0" y="0" width="${W}" height="${H}"><rect width="${W}" height="${H}" fill="#fff"/>${cut}</mask>`);
      g += `<g id="wall-${w.index}"><g${cut ? ` mask="url(#${mid})"` : ''}>${cut ? pane : ''}<path d="${ring}" fill="none" stroke="${WALL}" stroke-width="${n1(th)}" stroke-linejoin="miter"/></g>`;
      const tower = (tw: { x: number; y: number; shape: string; size: number }) => {
        const r = (tw.size * k) / 2, ring2 = Math.max(1, th * 0.4);
        return tw.shape === 'square'
          ? `<rect x="${n1(tw.x * k - r)}" y="${n1(tw.y * k - r)}" width="${n1(2 * r)}" height="${n1(2 * r)}" fill="${FLOOR}" stroke="${INK}" stroke-width="${n1(ring2)}"/>`
          : `<circle cx="${n1(tw.x * k)}" cy="${n1(tw.y * k)}" r="${n1(r)}" fill="${FLOOR}" stroke="${INK}" stroke-width="${n1(ring2)}"/>`;
      };
      g += w.towers.map(tower).join('');
      g += w.gates.map(gt => `<g transform="translate(${n1(gt.x * k)} ${n1(gt.y * k)}) rotate(${n1(gt.angle)}) scale(${((gt.width * k) / 10).toFixed(3)})">${SYMBOLS.gate!.svg.replaceAll('{ink}', INK).replaceAll('{fill}', FLOOR)}</g>`).join('');
      g += '</g>';
    }
    defs.push(...defs2);
    parts.push(`<g id="enclosure">${g}</g>`);
  }

  // rings: lines over the rock with no floor (a ring of dashes, an illusory wall)
  if (on.rings && spec.rings?.length) {
    const g = spec.rings.map(r => {
      const pts = r.shape === 'circle' ? ringPoints(r.at!, r.r!) : r.points!, w = (r.width ?? 0.12) * k, dash = r.dash ?? [0.5, 0.3];
      return `<path d="${pathData([{ pts, closed: true }], k)}" fill="none" stroke="${INK}" stroke-width="${n1(w)}"${(r.line ?? 'dashed') === 'dashed' ? ` stroke-dasharray="${n1(dash[0] * k)} ${n1(dash[1] * k)}"` : ''} stroke-linejoin="round"/>`;
    }).join('');
    parts.push(`<g id="rings">${g}</g>`);
  }

  if (on.grid && spec.grid.show) {
    const s = spec.grid.size, square = (step: number) => {
      let d = '';
      for (let x = 0; x <= spec.cols + 1e-9; x += step) d += `M${n1(x * k)} 0V${H}`;
      for (let y = 0; y <= spec.rows + 1e-9; y += step) d += `M0 ${n1(y * k)}H${W}`;
      return d;
    };
    // a grid colour the file sets is drawn as given (the sub-grid a little fainter); the default is the ink at a low opacity
    const [subOp, mainOp] = pal.gridSet ? [0.5, 1] : [0.16, 0.38];
    const rule = (line: (step: number) => string) => (spec.grid.sub && s > 1 ? `<path d="${line(1)}" stroke="${pal.grid}" stroke-opacity="${subOp}" stroke-width="${n1(0.8 * u)}"/>` : '')
      + `<path d="${line(s)}" stroke="${pal.grid}" stroke-opacity="${mainOp}" stroke-width="${n1(1.1 * u)}"/>`;
    const maskOf = (id: string, body: string) => { defs.push(`<mask id="${id}" maskUnits="userSpaceOnUse" x="0" y="0" width="${W}" height="${H}">${body}</mask>`); return ` mask="url(#${id})"`; };
    const layer = (id: string, mask: string, g: string) => parts.push(window ? `<g id="${id}" fill="none"${mask}${spec.bounds ? ' clip-path="url(#bounds-clip)"' : ''}>${pane}${g}</g>` : inBounds(`<g id="${id}" fill="none"${mask}>${g}</g>`));
    // rooms with a turned grid are left out of the level's own
    const turned = turnedGrids(spec, l), shape = (t: TurnedGridGeom) => pathData(t.floor.map(p => ({ pts: clockwise(p), closed: true })), k);
    const clip = spec.grid.clip === 'floor', holes = turned.map(t => `<path d="${shape(t)}" fill="#000000"/>`).join('');
    layer('grid', clip || holes ? maskOf('floor-mask', (clip ? floor('#ffffff', 0) : `<rect width="${W}" height="${H}" fill="#ffffff"/>`) + holes) : '', rule(square));
    turned.forEach(t => layer(`grid-turned-${t.index}`, maskOf(`turned-mask-${t.index}`, `<path d="${shape(t)}" fill="#ffffff"/>`),
      rule(step => t.lines(step).map(([x0, y0, x1, y1]) => `M${n1(x0 * k)} ${n1(y0 * k)}L${n1(x1 * k)} ${n1(y1 * k)}`).join(''))));
  }

  // wavy edging along rooms' walls (a curtain, drapery, a rubble margin)
  if (on.edging) {
    const d = l.rooms.flatMap(g => wavyEdges(g.room, g.outline)).map(line => pathData([{ pts: line, closed: false }], k)).join('');
    if (d) parts.push(`<g id="edging" fill="none" stroke="${INK}" stroke-width="${n1(Math.max(1.2 * u, 0.04 * k))}" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></g>`);
  }

  // exits off the map: the corridor fades to white toward the edge, and a boxed note says where it leads
  const exits = on.exits ? layoutExits(spec, l) : [];
  if (exits.length) {
    // (a way out that ends inside a ship is a hatch or a companionway: the hull goes on past it, so nothing fades)
    const hulls = on.hulls ? layoutHulls(spec, l) : [];
    let g = '';
    exits.forEach((x, i) => {
      const len = Math.hypot(x.edge[0] - x.from[0], x.edge[1] - x.from[1]) * k, ext = 2 * k, wide = (x.width + 1) * k + 2 * (t + (spec.style.hatch === 'band' ? spec.style.band * k : 0));
      if (len > 0.5 && !hulls.some(h => inPolygon(h.ring, x.edge[0], x.edge[1]))) {
        const angle = (Math.atan2(x.dir[1], x.dir[0]) * 180) / Math.PI, stop = (len / (len + ext)).toFixed(3);
        defs.push(`<linearGradient id="exit-fade-${i}" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${PAPER}" stop-opacity="0"/><stop offset="${stop}" stop-color="${PAPER}" stop-opacity="1"/></linearGradient>`);
        g += `<g transform="translate(${n1(x.from[0] * k)} ${n1(x.from[1] * k)}) rotate(${n1(angle)})"><rect x="0" y="${n1(-wide / 2)}" width="${n1(len + ext)}" height="${n1(wide)}" fill="url(#exit-fade-${i})"/></g>`;
      }
      // a note across an east or west edge is kept narrow (it lies along the corridor), wrapped to more lines
      const fs = o.pageScale ? pointsToPx(PAGE_PT.dungeon.note, o.pageScale) : 12 * u, lines = wrapText(x.exit.text, Math.abs(x.dir[0]) > Math.abs(x.dir[1]) ? 16 : 28);
      const w = Math.max(...lines.map(t => t.length)) * fs * 0.56 + 14 * u, h = fs * (0.7 + 1.2 * lines.length);
      // the note sits on the faded end, just inside the map, and never past the sheet's edge
      const reach = Math.abs(x.dir[0]) * w / 2 + Math.abs(x.dir[1]) * h / 2 + 4 * u;
      const cx = Math.min(fr.r - w / 2 - 2 * u, Math.max(fr.x + w / 2 + 2 * u, x.edge[0] * k - x.dir[0] * reach));
      const cy = Math.min(fr.b - h / 2 - 2 * u, Math.max(fr.y + h / 2 + 2 * u, x.edge[1] * k - x.dir[1] * reach));
      const text = lines.map((t, j) => `<text x="${n1(cx)}" y="${n1(cy + fs * (0.35 + 1.2 * (j - (lines.length - 1) / 2)))}" font-size="${n1(fs)}" text-anchor="middle" fill="${INK}">${esc(t)}</text>`).join('');
      g += linked(x.exit.href, `<rect x="${n1(cx - w / 2)}" y="${n1(cy - h / 2)}" width="${n1(w)}" height="${n1(h)}" fill="${PAPER}" stroke="${INK}" stroke-width="${n1(1.2 * u)}"/>${text}`);
    });
    parts.push(`<g id="exits">${g}</g>`);
  }

  if (on.doors && l.doors.length) parts.push(`<g id="doors">${l.doors.map(d => doorSvg(d, k, t, u, pal, spec.style.doors)).join('')}</g>`);

  if (on.symbols && spec.overlay.symbols.length)
    parts.push(`<g id="symbols">${spec.overlay.symbols.map(s => {
      const f = (o.pageScale ? PAGE_SYMBOL_MM * o.pageScale : k) / 20, [sx, sy] = symbolScale(s);
      return `<g transform="translate(${n1(s.x * k)} ${n1(s.y * k)})${s.angle ? ` rotate(${n1(s.angle)})` : ''} scale(${(f * sx).toFixed(3)}${sy !== sx ? ` ${(f * sy).toFixed(3)}` : ''})">${symbolSvg(s, INK, FLOOR)}</g>`;
    }).join('')}</g>`);

  if (on.cellars && ofFill('cellar').length)
    parts.push(`<g id="cellars" fill="none" stroke="${INK}" stroke-width="${n1(Math.max(1.4 * u, t * 0.7))}" stroke-dasharray="${n1(6 * u)} ${n1(4 * u)}" stroke-linejoin="round">${ofFill('cellar').map(g => `<path d="${pathData([{ pts: g.outline, closed: true }], k)}"/>`).join('')}</g>`);

  // the overlay labels' places; a note moved off its room has a leader to its mark, drawn under the rooms' names and the labels
  const labelLay = dungeonLabelLayout(spec, k, o.pageScale, l, on.numbers);
  const roomLabels = on.numbers || on.labels ? roomLabelLayout(spec, l, { ppu: k, pageScale: o.pageScale, numbers: on.numbers, labels: on.labels }) : [];
  const leaders = [...(on.labels ? labelLay.leaders : []), ...roomLabels.flatMap(r => (r.leader ? [r.leader.map(v => v * k)] : []))];
  if (leaders.length) parts.push(`<g id="leaders" stroke="${INK}" stroke-width="${n1(Math.max(1, 0.8 * u))}" stroke-linecap="round">${leaders.map(([x1, y1, x2, y2]) => `<path d="M${n1(x1!)} ${n1(y1!)}L${n1(x2!)} ${n1(y2!)}"/>`).join('')}</g>`);

  if (on.numbers || on.labels) {
    let nums = '', names = '';
    const placed = new Map(roomLabels.map(r => [r.room, r]));
    for (const g of l.rooms) {
      const at = placed.get(g.index);
      if (!at) continue;
      const x = at.x * k, y = at.y * k, badge = on.numbers && g.number !== undefined;
      if (badge) {
        const txt = String(g.number), fs = numberSize(u, o.pageScale) * at.scale, bh = fs * 1.45, bw = Math.max(bh, txt.length * fs * 0.62 + fs * 0.7);
        // `plain`: bold numerals on the floor; the default: white on a badge of ink
        nums += linked(g.room.href, spec.style.numbers === 'plain' ? haloText(txt, x, y + fs * 0.36, fs, INK, TH, 'font-weight="700"')
          : `<rect x="${n1(x - bw / 2)}" y="${n1(y - bh / 2)}" width="${n1(bw)}" height="${n1(bh)}" rx="${n1(bh * 0.32)}" fill="${INK}"/><text x="${n1(x)}" y="${n1(y + fs * 0.36)}" font-size="${n1(fs)}" font-weight="700" text-anchor="middle" fill="${PAPER}">${esc(txt)}</text>`);
      }
      if (on.labels && g.room.label) names += linked(g.room.href, haloText(g.room.label, x, y + (badge ? numberSize(u, o.pageScale) * (31 / 19) : 5 * u) * at.scale, nameSize(u, o.pageScale) * at.scale, INK, TH, 'font-weight="700"'));
    }
    if (nums) parts.push(`<g id="numbers">${nums}</g>`);
    if (names) parts.push(`<g id="room-labels">${names}</g>`);
  }

  if (on.labels && spec.overlay.labels.length) {
    const { at } = labelLay;
    const g = spec.overlay.labels.map((lb, i) => {
      const base = labelSize(lb, u, o.pageScale), lx = at[i]!.x / k, ly = at[i]!.y / k;
      const attrs = lb.kind === 'area' ? `font-weight="700" letter-spacing="${n1(base * 0.16)}"` : lb.kind === 'name' ? 'font-weight="700"' : 'font-style="italic"';
      const tx = haloText(lb.kind === 'area' ? lb.text.toUpperCase() : lb.text, lx * k, ly * k + base * 0.35, base, INK, TH, attrs);
      return linked(lb.href, lb.angle ? `<g transform="rotate(${n1(lb.angle)} ${n1(lx * k)} ${n1(ly * k)})">${tx}</g>` : tx);
    }).join('');
    parts.push(`<g id="labels">${g}</g>`);
  }

  const furn = dungeonFurniture(spec, o, l, on);
  const drawn = furn.placed.map(p => p.item.draw(p.x, p.y)).join('');
  const out = { ...fr, w: fr.w + furn.band.right, h: fr.h + furn.band.bottom, r: fr.r + furn.band.right, b: fr.b + furn.band.bottom };
  // with a band, the map gets a frame and the band plain paper (no grid or hatching runs into it)
  const band = furn.band.right || furn.band.bottom ? `<rect x="${n1(out.x)}" y="${n1(out.y)}" width="${n1(out.w)}" height="${n1(out.h)}" fill="${PAPER}"/>` : '';
  const frame = band ? `<rect x="${n1(fr.x)}" y="${n1(fr.y)}" width="${n1(fr.w)}" height="${n1(fr.h)}" fill="none" stroke="${INK}" stroke-width="${n1(1.5 * u)}"/>` : '';
  // with no band, the furniture is drawn on the map, inside its clip; with one, over the band and the frame
  return `<svg xmlns="http://www.w3.org/2000/svg" ${sizeAttrs(out, o.unit)} font-family="${FONT}"><defs>${defs.join('')}<clipPath id="map-clip"><rect x="${fr.x}" y="${fr.y}" width="${fr.w}" height="${fr.h}"/></clipPath></defs>${band}${clipSheet(band ? parts : [...parts, drawn], fr, window, furn.band, PAPER)}${frame}${band ? drawn : ''}</svg>`;
}
