/**
 * Terrain map → SVG. Layers in a fixed order, each its own `<g id="…">`: terrain, rivers, roads, contours, grid,
 * symbols, labels, then the legend, scale bar, compass and title. Any layer can be turned off, so the same file
 * gives a bare terrain image, or the full map once labels and symbols are added as a follow-up.
 */
import { generateMap, terrainsUsed, type MapField } from './generate.ts';
import { gridGeometry } from './gridlines.ts';
import { TERRAIN_NAMES, TERRAINS, type MapLabel, type MapSpec, type MapSymbol, type Terrain } from './spec.ts';
import { SYMBOLS } from './symbols.ts';
import { PAGE_PT, PAGE_SYMBOL_MM, pageUnit, placeLabels, pointsToPx, textBox, type Box, type PlaceLabel } from '../../primitives/page.ts';
import { hexCorner, hexMap, hexMode, hexRiver, isSeaTile, NEIGHBOURS, type Hex, type HexMap } from './hexes.ts';
import { HEX_TILE_KINDS, HEX_TILES, hexGlyphsSvg } from './hextiles.ts';
import { PATTERNS, THEME, type MapTheme, type ThemeName } from './theme.ts';
import { clipped, compassSvg, esc, FONT, FONT_FAMILY, haloText, n1, windowRect } from '../../primitives/svgdraw.ts';
import { frameOf, sizeAttrs, type Crop, type SizeUnit } from '../../primitives/view.ts';
import { chaikin, isolines, lineLength, pathData, simplifyLine, simplifyShared, type Line } from '../../primitives/trace.ts';

export { FONT_FAMILY };

export const MAP_LAYERS = ['terrain', 'rivers', 'roads', 'contours', 'grid', 'symbols', 'labels', 'legend', 'scale', 'compass', 'title'] as const;
export type MapLayer = (typeof MAP_LAYERS)[number];


/**
 * The terrain the renderer paints at a point (map units) of a window: where the samples are large on the sheet, as under a
 * village on a map of miles, its smoothed edges are what a reader sees, not the samples'.
 */
export function paintedTerrain(f: MapField, window: Crop = [0, 0, f.w / f.res, f.h / f.res]): (x: number, y: number) => Terrain {
  const y0 = window[1], y1 = window[1] + window[3];
  // of each layer, the edges that can cross a line drawn to the right of a point in the window
  const layers = terrainLayers(f).map(l => ({
    terrain: l.terrain,
    edges: l.lines.flatMap(({ pts }) => {
      const out: [number, number, number, number][] = [];
      for (let i = 0, j = pts.length - 2; i < pts.length; j = i, i += 2) if (Math.min(pts[i + 1]!, pts[j + 1]!) <= y1 && Math.max(pts[i + 1]!, pts[j + 1]!) >= y0) out.push([pts[i]!, pts[i + 1]!, pts[j]!, pts[j + 1]!]);
      return out;
    }),
  }));
  return (x, y) => {
    for (let i = layers.length - 1; i > 0; i--) {
      let inside = false;
      for (const [ax, ay, bx, by] of layers[i]!.edges) if ((ay > y) !== (by > y) && x < ax + ((y - ay) / (by - ay)) * (bx - ax)) inside = !inside;
      if (inside) return layers[i]!.terrain;
    }
    return layers[0]!.terrain;
  };
}

export interface RenderMapOptions {
  theme?: ThemeName;
  /** Pixels per map unit (default 40). */
  ppu?: number;
  /** Layers to turn on or off; unset layers follow the map (legend, scaleBar, compass, title). */
  layers?: Partial<Record<MapLayer, boolean>>;
  /** A field already generated from this spec (the web tool reuses it while only the overlay changes). */
  field?: MapField;
  /** A window on the sheet, in map units: the render is the full sheet's, cut to it, with the furniture inside the window. */
  crop?: Crop;
  /** Draw as hex icons (true) or as smooth terrain (false), whatever the file's `hexes.on` says; hex icons need a hex grid. */
  hexes?: boolean;
  /** The unit of the SVG's width and height (default px). */
  unit?: SizeUnit;
  /**
   * Output pixels per millimetre on the page (`--fit` sets it, `--page-scale` gives it). Label sizes, symbol sizes and
   * stroke widths are then set in points and millimetres on the page, and labels are kept off one another. Unset: sizes
   * follow `ppu`.
   */
  pageScale?: number;
  /** The pixels a line one unit wide is drawn at (an underlay's: the sheet over it sets them). Unset: as `pageScale` or `ppu` say. */
  lineUnit?: number;
}

/** Symbols the legend lists when the map uses them (the stock ones have always been read from the map's own labels). */
export const LEGEND_SYMBOLS = ['cave-mouth', 'gate'];

/** A label that found no free spot on the page, with its index in `overlay.labels`. */
export interface UnplacedLabel { index: number; text: string }

/** Where each overlay label is drawn, and the labels that could not be kept clear of the others (only with a page scale). */
export function mapLabelLayout(spec: MapSpec, k: number, pageScale?: number): { at: { x: number; y: number }[]; unplaced: UnplacedLabel[] } {
  const raw = spec.overlay.labels.map(l => ({ x: l.x * k, y: l.y * k }));
  if (!pageScale) return { at: raw, unplaced: [] };
  const symBox = (s: MapSymbol): Box => { const z = PAGE_SYMBOL_MM * pageScale * (s.scale ?? 1); return { x: s.x * k - z / 2, y: s.y * k - z / 2, w: z, h: z }; };
  const items: PlaceLabel[] = spec.overlay.labels.map(l => {
    const size = labelSize(l, 1, pageScale), base = size * 1;
    const box = textBox(l.kind === 'region' ? l.text.toUpperCase() : l.text, l.x * k, l.y * k + base * 0.35, size, { bold: l.kind === 'region' || l.kind === 'place', spacing: l.kind === 'region' ? size * 0.18 : 0 });
    return { x: l.x * k, y: l.y * k, box, clear: 0 };
  });
  const placed = placeLabels(items, spec.overlay.symbols.map(symBox), { x: 0, y: 0, w: spec.cols * k, h: spec.rows * k }, pageScale * 0.3);
  return { at: placed.map(p => ({ x: p.x, y: p.y })), unplaced: placed.flatMap((p, index) => (p.placed ? [] : [{ index, text: spec.overlay.labels[index]!.text }])) };
}

/** A label's font size in pixels: its kind's default (points on the page with a page scale, else relative to the unit `u`) times `size`. */
function labelSize(l: MapLabel, u: number, pageScale?: number): number {
  return (pageScale ? pointsToPx(PAGE_PT.map[l.kind], pageScale) : { region: 30, place: 16, water: 20, note: 13 }[l.kind] * u) * (l.size ?? 1);
}

/** The part of a map that decides its terrain: when this key is unchanged, the generated field can be reused. */
export const fieldKey = (s: MapSpec): string => JSON.stringify([s.preset, s.cols, s.rows, s.seed, s.gen, s.edits]);

/** Which layers render: everything on (no contours over hex icons), decorations as the map says, then the caller's overrides. */
export function layersFor(spec: MapSpec, over: Partial<Record<MapLayer, boolean>> = {}, hexes = hexMode(spec)): Record<MapLayer, boolean> {
  const on = Object.fromEntries(MAP_LAYERS.map(l => [l, true])) as Record<MapLayer, boolean>;
  on.contours = !hexes; on.grid = spec.grid.type !== 'none'; on.legend = spec.legend; on.scale = spec.scaleBar; on.compass = spec.compass; on.title = !!spec.title;
  return { ...on, ...over };
}

/** Sample-space lines → map units (sample i sits at (i + 0.5 - pad) / res), smoothed and thinned. */
function toUnits(lines: Line[], res: number, pad: number, passes: number): Line[] {
  return lines.map(l => simplifyLine(chaikin({ pts: l.pts.map(v => (v + 0.5 - pad) / res), closed: l.closed }, passes), 0.04));
}

/** A terrain as it is painted: its ground and that of every terrain painted after it. */
export interface TerrainLayer { terrain: Terrain; lines: Line[] }

/**
 * The ground as layers to paint in order, the last on top: land from the most common terrain, then water, then deep water. The first
 * covers the whole map. Each other one is outlined together with all that is painted over it, as closed rings in map units (holes are
 * rings too: fill with evenodd), so neighbours share one line and no other terrain shows between them.
 */
export function terrainLayers(f: MapField): TerrainLayer[] {
  const used = terrainsUsed(f), order = [...used.filter(t => t !== 'deep' && t !== 'water'), ...(['water', 'deep'] as const).filter(t => used.includes(t))];
  const pw = f.w + 4, ph = f.h + 4, rank = new Uint8Array(TERRAINS.length);
  order.forEach((t, i) => { rank[TERRAINS.indexOf(t)] = i; });
  const outlines = order.map((_, layer): Line[] => {
    if (!layer) return [];
    const m = new Float32Array(pw * ph);
    // two rings of padding: the first repeats the edge (shapes run off the map), the second closes every outline
    for (let j = 1; j < ph - 1; j++) for (let i = 1; i < pw - 1; i++) {
      const sx = Math.min(f.w - 1, Math.max(0, i - 2)), sy = Math.min(f.h - 1, Math.max(0, j - 2));
      m[j * pw + i] = rank[f.terrain[sy * f.w + sx]!]! >= layer ? 1 : 0;
    }
    const sm = new Float32Array(m.length);
    for (let j = 1; j < ph - 1; j++) for (let i = 1; i < pw - 1; i++) {
      let s = 0;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) s += m[(j + dj) * pw + i + di]! * (di && dj ? 1 : di || dj ? 2 : 4);
      sm[j * pw + i] = s / 16;
    }
    return isolines(sm, pw, ph, 0.5).map(l => chaikin({ pts: l.pts.map(v => (v + 0.5 - 2) / f.res), closed: l.closed }, 1)).filter(l => l.closed && l.pts.length >= 6);
  });
  return simplifyShared(outlines, 0.04).map((lines, i) => ({ terrain: order[i]!, lines }));
}

/** Contour lines per level (level 1 = one interval above the waterline); tiny loops are dropped. */
export function contourLines(spec: MapSpec, f: MapField): { level: number; lines: Line[] }[] {
  const step = spec.topo.interval / spec.topo.maxElevation, e = Float32Array.from(f.elevation), w = f.w, h = f.h;
  const passes = 1 + Math.round(spec.gen.simplify / 2);
  for (let p = 0; p < passes; p++) {
    const src = Float32Array.from(e);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      let s = 0, n = 0;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const x = i + di, y = j + dj; if (x >= 0 && y >= 0 && x < w && y < h) { s += src[y * w + x]!; n++; } }
      e[j * w + i] = s / n;
    }
  }
  const out: { level: number; lines: Line[] }[] = [], minLen = spec.preset === 'local' ? 2 : 1.5;
  for (let k = 1; k * step < 1 - 1e-9; k++) {
    const lines = toUnits(isolines(e, w, h, k * step), f.res, 0, 2).filter(l => lineLength(l.closed ? [...l.pts, l.pts[0]!, l.pts[1]!] : l.pts) >= minLen);
    if (lines.length) out.push({ level: k, lines });
  }
  return out;
}

function patternDefs(th: MapTheme, tile: number): string {
  return TERRAINS.map(t => {
    const st = th.terrain[t];
    if (!st.pattern) return '';
    return `<pattern id="pat-${t}" patternUnits="userSpaceOnUse" width="${n1(tile)}" height="${n1(tile)}"><g transform="scale(${n1(tile / 10)})">${PATTERNS[st.pattern]!.replaceAll('{ink}', st.ink ?? th.ink)}</g></pattern>`;
  }).join('');
}

function symbolSvg(kind: string, x: number, y: number, size: number, th: MapTheme, angle = 0): string {
  const s = SYMBOLS[kind] ?? SYMBOLS.poi;
  return `<g transform="translate(${n1(x)} ${n1(y)})${angle ? ` rotate(${n1(angle)})` : ''} scale(${(size / 20).toFixed(3)})">${s!.svg.replaceAll('{ink}', th.ink).replaceAll('{fill}', th.symbolFill)}</g>`;
}

/** A round number of cells for the scale bar, about a fifth of the map wide. */
function scaleCells(width: number): number {
  const target = width / 5;
  for (const n of [1, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30, 40, 50]) if (n >= target * 0.75) return n;
  return Math.max(1, Math.round(target));
}

const polygon = (pts: [number, number][], k: number): string => `M${pts.map(([x, y]) => `${n1(x * k)} ${n1(y * k)}`).join('L')}Z`;
const outline = (h: Pick<Hex, 'x' | 'y'>, R: number, k: number): string => polygon([0, 1, 2, 3, 4, 5].map(i => hexCorner(h, R, i)), k);
const hexFill = (tile: string, th: MapTheme): string => (th.name === 'bw' ? th.paper : HEX_TILES[tile]!.fill);
const hexInk = (tile: string, th: MapTheme): string => (th.name === 'bw' ? th.ink : HEX_TILES[tile]!.ink);

/** The kinds of hex whose icons show in a window (map units), in the order the icons are listed. */
const tilesUsed = (m: HexMap, [x, y, w, h]: Crop): string[] => { const on = new Set(m.hexes.filter(c => c.name && c.x > x && c.x < x + w && c.y > y && c.y < y + h).map(c => c.tile)); return HEX_TILE_KINDS.filter(t => on.has(t)); };

/**
 * The ground of a hex map: land hexes, the rivers over them, then the water hexes over the rivers, so a river ends at the
 * shore it runs into, and the coast along the hexes' edges. The icons lie under the rivers. Coordinates, when shown, take
 * the top of each hex, so the icons stand a little lower.
 */
function hexGroundSvg(spec: MapSpec, m: HexMap, f: MapField, th: MapTheme, k: number, u: number, on: Record<MapLayer, boolean>): string {
  const s = spec.grid.size, drop = on.grid && spec.grid.coords ? 0.09 * s : 0, scale = drop ? 0.86 : 1;
  const ground = (hexes: Hex[], id: string): string => {
    if (!on.terrain || !hexes.length) return '';
    const kinds = new Map<string, Hex[]>();
    for (const h of hexes) kinds.set(h.tile, [...(kinds.get(h.tile) ?? []), h]);
    let fills = '', icons = '';
    for (const [tile, of] of kinds) {
      const fill = hexFill(tile, th), glyphs = hexGlyphsSvg(tile, m.R * k * scale, hexInk(tile, th));
      // stroked in its own fill, so no paper shows between hexes when the grid is off
      fills += `<path d="${of.map(h => outline(h, m.R, k)).join('')}" fill="${fill}" stroke="${fill}" stroke-width="${n1(0.6 * u)}"/>`;
      for (const h of of) if (h.name) icons += `<g transform="translate(${n1(h.x * k)} ${n1((h.y + drop) * k)})">${glyphs}</g>`;
    }
    return `<g id="${id}">${fills}${icons}</g>`;
  };
  let g = ground(m.hexes.filter(h => !isSeaTile(h.tile)), 'terrain');
  if (on.rivers && f.rivers.length) {
    const d = pathData(f.rivers.map(r => ({ pts: hexRiver(m, r), closed: false })), k), w = 0.1 * s * k, bw = th.name === 'bw';
    g += `<g id="rivers" fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="${d}" stroke="${bw ? th.ink : '#ffffff'}"${bw ? '' : ' stroke-opacity="0.7"'} stroke-width="${n1(w * 1.8)}"/><path d="${d}" stroke="${bw ? th.paper : '#2f74a3'}" stroke-width="${n1(w)}"/></g>`;
  }
  const sea = m.hexes.filter(h => isSeaTile(h.tile)), wet = new Set(sea.map(h => `${h.q},${h.r}`)), known = new Set(m.hexes.map(h => `${h.q},${h.r}`));
  g += ground(sea, 'water');
  let coast = '';
  if (on.terrain) for (const h of sea) NEIGHBOURS.forEach(([dq, dr], i) => {
    const key = `${h.q + dq},${h.r + dr}`;
    if (!known.has(key) || wet.has(key)) return;
    const [ax, ay] = hexCorner(h, m.R, i), [bx, by] = hexCorner(h, m.R, i + 1);
    coast += `M${n1(ax * k)} ${n1(ay * k)}L${n1(bx * k)} ${n1(by * k)}`;
  });
  if (coast) g += `<path id="coast" d="${coast}" fill="none" stroke="${th.coast}" stroke-width="${n1(th.coastWidth * 1.6 * u)}" stroke-linecap="round"/>`;
  return g;
}

export function renderMapSvg(spec: MapSpec, o: RenderMapOptions = {}): string {
  const th = THEME[o.theme ?? 'color'], k = o.ppu ?? 40, W = spec.cols * k, H = spec.rows * k, u = o.lineUnit ?? (o.pageScale ? pageUnit(o.pageScale) : k / 40), fr = frameOf(o.crop, spec.cols, spec.rows, k);
  const f = o.field ?? generateMap(spec), hex = (o.hexes ?? !!spec.hexes?.on) && spec.grid.type === 'hex', on = layersFor(spec, o.layers, hex), tile = Math.max(9, Math.min(24, k * 0.4)) * (th.name === 'bw' ? 1.4 : 1);
  const parts: string[] = [];
  // a window's layers are not nested (see `clipped`): the masked groups stand outside the clip, and the mask's own box cuts them to the window
  const own = new Set<number>(), pushOwn = (g: string) => { own.add(parts.length); parts.push(g); };
  const part = fr.w < W || fr.h < H, cover = part ? windowRect(fr) : '', maskBox = part ? `x="${fr.x}" y="${fr.y}" width="${fr.w}" height="${fr.h}"` : `x="0" y="0" width="${W}" height="${H}"`;
  const used = terrainsUsed(f);

  const hexes = hex ? hexMap(spec, f) : null;
  if (hexes) parts.push((on.terrain ? '' : `<rect width="${W}" height="${H}" fill="${th.paper}"/>`) + hexGroundSvg(spec, hexes, f, th, k, u, on));
  const ground = !hexes && (on.terrain || (on.rivers && f.rivers.length)) ? terrainLayers(f) : [];
  if (hexes) { /* drawn above */ } else if (on.terrain) {
    let g = '';
    ground.forEach(({ terrain: t, lines }, i) => {
      const st = th.terrain[t], water = t === 'water' || t === 'deep', d = i ? pathData(lines, k) : `M0 0H${n1(W)}V${n1(H)}H0Z`;
      if (!d) return;
      const edge = water ? th.coast : th.edge === 'own' ? st.fill : th.edge, ew = water ? th.coastWidth : th.edgeWidth;
      g += `<path d="${d}" fill="${st.fill}"${i ? ` fill-rule="evenodd" stroke="${edge}" stroke-width="${n1(ew * u)}" stroke-linejoin="round"` : ''}/>`;
      if (st.pattern) g += `<path d="${d}" fill="url(#pat-${t})"${i ? ' fill-rule="evenodd"' : ''}/>`;
    });
    parts.push(`<g id="terrain">${g}</g>`);
  } else parts.push(`<rect width="${W}" height="${H}" fill="${th.paper}"/>`);

  const lineGroup = (id: string, lines: { pts: number[]; width: number }[], draw: (d: string, w: number) => string) =>
    lines.length ? `<g id="${id}" fill="none" stroke-linecap="round" stroke-linejoin="round">${lines.map(l => draw(pathData([{ pts: l.pts, closed: false }], k), Math.max(1.2 * u, l.width * k))).join('')}</g>` : '';
  const defs: string[] = [];
  const riverD = !hexes && on.rivers && f.rivers.length ? pathData(f.rivers.map(r => ({ pts: r.outline, closed: true })), k) : '';
  if (riverD) {
    // each river is a filled ribbon. Banks first: every outline in the bank colour with a wide stroke, masked out
    // over open water so the banks stop at the coastline and run into it; then every outline filled with the
    // shallow-water fill, which covers the coast where a river crosses it, matches the lake or sea it opens into,
    // and merges rivers where a tributary joins
    const d = riverD, sea = ground.findIndex(g => g.terrain === 'water' || g.terrain === 'deep'), water = sea > 0 ? pathData(ground[sea]!.lines, k) : sea ? '' : `M0 0H${n1(W)}V${n1(H)}H0Z`;
    defs.push(`<mask id="river-land" maskUnits="userSpaceOnUse" ${maskBox}><rect width="${W}" height="${H}" fill="#fff"/>${water ? `<path d="${water}" fill="#000" fill-rule="evenodd"/>` : ''}</mask>`);
    const fill = `<path d="${d}" fill="${th.terrain.water.fill}"/>`;
    pushOwn(`<g id="rivers" stroke-linejoin="round"><g mask="url(#river-land)">${cover}<path d="${d}" fill="${th.riverBank}" stroke="${th.riverBank}" stroke-width="${n1(th.riverBankWidth * 2 * u)}"/></g>${part ? clipped(fill, fr) : fill}</g>`);
  }
  if (on.roads) parts.push(lineGroup('roads', f.roads, (d, w) => `<path d="${d}" stroke="${th.road}" stroke-width="${n1(w)}" stroke-dasharray="${n1(w * 3)} ${n1(w * 2)}"/>`));

  if (on.contours) {
    const major = spec.topo.majorEvery;
    let g = '';
    for (const { level, lines } of contourLines(spec, f)) {
      const isMajor = level % major === 0, d = pathData(lines, k);
      g += `<path d="${d}" stroke-width="${n1((isMajor ? 1.5 : 0.75) * u)}"/>`;
      if (isMajor && spec.topo.labels) {
        const best = lines.reduce((a, b) => (b.pts.length > a.pts.length ? b : a));
        const mid = (best.pts.length >> 2) << 1, x = best.pts[mid]! * k, y = best.pts[mid + 1]! * k;
        g += `<g stroke="none">${haloText(`${level * spec.topo.interval} ${spec.topo.unit}`, x, y + 4 * u, 10 * u, th.contour, th)}</g>`;
      }
    }
    // contour lines stop at the river banks rather than crossing the water
    if (riverD) defs.push(`<mask id="no-river" maskUnits="userSpaceOnUse" ${maskBox}><rect width="${W}" height="${H}" fill="#fff"/><path d="${riverD}" fill="#000" stroke="#000" stroke-width="${n1(th.riverBankWidth * 2 * u)}" stroke-linejoin="round"/></mask>`);
    (riverD ? pushOwn : (s: string) => parts.push(s))(`<g id="contours"${riverD ? ' mask="url(#no-river)"' : ''} fill="none" stroke="${th.contour}" stroke-opacity="${th.contourOpacity}" stroke-linejoin="round" stroke-linecap="round">${riverD ? cover : ''}${g}</g>`);
  }

  if (on.grid && spec.grid.type !== 'none') {
    const gg = gridGeometry(spec, k);
    let g = `<path d="${gg.d}" fill="none" stroke="${th.grid}" stroke-opacity="${th.gridOpacity}" stroke-width="${n1(u)}"/>`;
    if (spec.grid.coords) {
      const fs = Math.max(6, 7 * u * spec.grid.size), dy = (spec.grid.type === 'hex' ? -0.33 : -0.34) * spec.grid.size * k;
      g += `<g fill="${th.grid}" fill-opacity="${Math.min(1, th.gridOpacity + 0.2)}" font-size="${n1(fs)}" text-anchor="middle">${gg.cells.map(c => `<text x="${n1(c.x * k)}" y="${n1(c.y * k + dy + fs * 0.35)}">${c.name}</text>`).join('')}</g>`;
    }
    parts.push(`<g id="grid">${g}</g>`);
  }

  if (on.symbols && spec.overlay.symbols.length)
    parts.push(`<g id="symbols">${spec.overlay.symbols.map(s => {
      const size = (o.pageScale ? PAGE_SYMBOL_MM * o.pageScale : 22 * u) * (s.scale ?? 1);
      // over hex icons a symbol stands on a disc, clear of the drawing under it
      return (hexes ? `<circle cx="${n1(s.x * k)}" cy="${n1(s.y * k)}" r="${n1(size * 0.62)}" fill="${th.halo}" fill-opacity="${th.name === 'bw' ? 1 : 0.85}"/>` : '') + symbolSvg(s.kind, s.x * k, s.y * k, size, th, s.angle);
    }).join('')}</g>`);

  if (on.labels && spec.overlay.labels.length) {
    const at = mapLabelLayout(spec, k, o.pageScale).at;
    const g = spec.overlay.labels.map((l, i) => {
      const base = labelSize(l, u, o.pageScale), lx = at[i]!.x / k, ly = at[i]!.y / k;
      const attrs = l.kind === 'region' ? `font-weight="700" letter-spacing="${n1(base * 0.18)}"` : l.kind === 'water' ? 'font-style="italic"' : l.kind === 'place' ? 'font-weight="700"' : '';
      const text = l.kind === 'region' ? l.text.toUpperCase() : l.text;
      const t = haloText(text, lx * k, ly * k + base * 0.35, base, th.label[l.kind], th, attrs);
      return l.angle ? `<g transform="rotate(${n1(l.angle)} ${n1(lx * k)} ${n1(ly * k)})">${t}</g>` : t;
    }).join('');
    parts.push(`<g id="labels">${g}</g>`);
  }

  const box = (x: number, y: number, w: number, h: number) => `<rect x="${n1(x)}" y="${n1(y)}" width="${n1(w)}" height="${n1(h)}" rx="${n1(4 * u)}" fill="${th.paper}" fill-opacity="0.92" stroke="${th.ink}" stroke-width="${n1(u)}"/>`;
  const pad = 12 * u;

  if (on.legend) {
    const rows: [string, string][] = hexes ? tilesUsed(hexes, [fr.x / k, fr.y / k, fr.w / k, fr.h / k]).map(t => [`hex:${t}`, HEX_TILES[t]!.name]) : used.map(t => [t, TERRAIN_NAMES[t]]);
    if (f.rivers.length) rows.push(['river', 'River']);
    if (f.roads.length) rows.push(['road', 'Road']);
    for (const kind of LEGEND_SYMBOLS) if (on.symbols && spec.overlay.symbols.some(s => s.kind === kind)) rows.push([`symbol:${kind}`, SYMBOLS[kind]!.name.split(' (')[0]!]);
    // a hex map can have many kinds: a second column from the 13th on
    const columns = rows.length > 12 ? 2 : 1, per = Math.ceil(rows.length / columns), rh = (hexes ? 20 : 18) * u, fs = 12 * u, cw = (hexes ? 165 : 150) * u, bw = cw * columns, bh = per * rh + 12 * u, x = fr.r - bw - pad, y = fr.b - bh - pad;
    let g = box(x, y, bw, bh);
    rows.forEach(([t, name], i) => {
      const sx = x + 8 * u + Math.floor(i / per) * cw, sy = y + 6 * u + (i % per) * rh + 2 * u, sw = 24 * u, sh = rh - 5 * u;
      if (t === 'river') g += `<path d="M${n1(sx)} ${n1(sy + sh / 2)}h${n1(sw)}" stroke="${th.riverBank}" stroke-width="${n1(5 * u)}"/><path d="M${n1(sx + th.riverBankWidth * u)} ${n1(sy + sh / 2)}h${n1(sw - 2 * th.riverBankWidth * u)}" stroke="${th.terrain.water.fill}" stroke-width="${n1(5 * u - 2 * th.riverBankWidth * u)}"/>`;
      else if (t.startsWith('hex:')) {
        const tile = t.slice(4), R = sh * 0.64, cx = sx + sw / 2, cy = sy + sh / 2;
        g += `<path d="${outline({ x: cx, y: cy }, R, 1)}" fill="${hexFill(tile, th)}" stroke="${th.ink}" stroke-width="${n1(0.6 * u)}"/><g transform="translate(${n1(cx)} ${n1(cy)})">${hexGlyphsSvg(tile, R, hexInk(tile, th))}</g>`;
      }
      else if (t.startsWith('symbol:')) g += symbolSvg(t.slice(7), sx + sw / 2, sy + sh / 2, 15 * u, th);
      else if (t === 'road') g += `<path d="M${n1(sx)} ${n1(sy + sh / 2)}h${n1(sw)}" stroke="${th.road}" stroke-width="${n1(2 * u)}" stroke-dasharray="${n1(5 * u)} ${n1(3 * u)}"/>`;
      else {
        const st = th.terrain[t as Terrain];
        g += `<rect x="${n1(sx)}" y="${n1(sy)}" width="${n1(sw)}" height="${n1(sh)}" fill="${st.fill}" stroke="${th.ink}" stroke-width="${n1(0.6 * u)}"/>`;
        if (st.pattern) g += `<rect x="${n1(sx)}" y="${n1(sy)}" width="${n1(sw)}" height="${n1(sh)}" fill="url(#pat-${t})"/>`;
      }
      g += `<text x="${n1(sx + sw + 7 * u)}" y="${n1(sy + sh / 2 + fs * 0.35)}" font-size="${n1(fs)}" fill="${th.ink}">${esc(name)}</text>`;
    });
    parts.push(`<g id="legend">${g}</g>`);
  }

  if (on.scale) {
    const n = scaleCells(fr.w / k), len = n * k, fs = 11 * u, x = fr.x + pad + 8 * u, y = fr.b - pad - 20 * u, seg = 4;
    let g = box(fr.x + pad, y - 18 * u, len + 34 * u, 40 * u);
    for (let i = 0; i < seg; i++) g += `<rect x="${n1(x + (len / seg) * i)}" y="${n1(y)}" width="${n1(len / seg)}" height="${n1(5 * u)}" fill="${i % 2 ? th.paper : th.ink}" stroke="${th.ink}" stroke-width="${n1(0.8 * u)}"/>`;
    g += `<text x="${n1(x)}" y="${n1(y - 5 * u)}" font-size="${n1(fs)}" fill="${th.ink}" text-anchor="middle">0</text>`;
    g += `<text x="${n1(x + len)}" y="${n1(y - 5 * u)}" font-size="${n1(fs)}" fill="${th.ink}" text-anchor="middle">${n * spec.scale.perCell} ${esc(spec.scale.unit)}</text>`;
    g += `<text x="${n1(x + len / 2)}" y="${n1(y + 16 * u)}" font-size="${n1(fs * 0.85)}" fill="${th.ink}" text-anchor="middle">1 ${spec.grid.type === 'hex' ? 'hex' : 'square'} = ${spec.scale.perCell} ${esc(spec.scale.unit)}</text>`;
    parts.push(`<g id="scale">${g}</g>`);
  }

  if (on.compass) parts.push(compassSvg(fr.r - pad - 18 * u - 4 * u, fr.y + pad + 18 * u + 14 * u, 18 * u, u, th));

  if (on.title && spec.title) {
    const fs = 26 * u, w = Math.max(120 * u, spec.title.length * fs * 0.62 + 30 * u);
    parts.push(`<g id="title">${box(fr.x + pad, fr.y + pad, w, fs * 1.7)}<text x="${n1(fr.x + pad + w / 2)}" y="${n1(fr.y + pad + fs * 1.18)}" font-size="${n1(fs)}" font-weight="700" letter-spacing="${n1(fs * 0.06)}" text-anchor="middle" fill="${th.ink}">${esc(spec.title)}</text></g>`);
  }

  let body = '', run = '';
  if (part) {
    parts.forEach((g, i) => { if (own.has(i)) { body += clipped(run, fr) + g; run = ''; } else run += g; });
    body += clipped(run, fr);
  } else body = `<g clip-path="url(#map-clip)">${parts.join('')}</g>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" ${sizeAttrs(fr, o.unit)} font-family="${FONT}"><defs>${patternDefs(th, tile)}${defs.join('')}<clipPath id="map-clip"><rect x="${fr.x}" y="${fr.y}" width="${fr.w}" height="${fr.h}"/></clipPath></defs>${body}</svg>`;
}
