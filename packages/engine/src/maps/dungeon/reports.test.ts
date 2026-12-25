// Fixes from the `artgen report` issues filed against 0.14.0 (#61–#67).
import { describe, expect, test } from 'vitest';
import * as D from './index.ts';

const base = (over: Partial<D.DungeonSpec> = {}) => D.newDungeon('t', { cols: 36, rows: 36, numbers: false, ...over });
const room = (over: Partial<D.Room> & { id: string }): D.Room => ({ shape: 'rect', x: 4, y: 4, w: 4, h: 4, ...over });

describe('#61 a corridor leaving a room at its corner is parted from the room', () => {
  // D-3 (16,16 4×4) and a 10 ft corridor from its east wall at y 18–20, flush with its south wall (corridor r14 of the report)
  const spec = (doors: [D.DoorKind, D.DoorKind]) => base({
    rooms: [room({ id: 'a', x: 16, y: 16 }), room({ id: 'b', x: 26, y: 16 })],
    corridors: [{ from: { room: 'a', port: [20, 19] }, to: { room: 'b', port: [26, 19] }, via: [21, 19, 25, 19], width: 2, doors }],
  });

  test('the door knows which of its ends sits on a wall that runs on along the corridor', () => {
    const l = D.layoutDungeon(spec(['arch', 'arch']));
    // the way through is away from the room (east at a, west at b), so the south end is +width/2 at a and -width/2 at b
    expect(l.doors.map(d => d.flush)).toEqual([[false, true], [true, false]]);
    // a door in the middle of a wall has no flush end
    const mid = base({ rooms: [room({ id: 'a', x: 16, y: 16 }), room({ id: 'b', x: 26, y: 16 })], corridors: [{ from: { room: 'a', port: [20, 18] }, to: { room: 'b', port: [26, 18] }, width: 2, doors: ['arch', 'arch'] }] });
    expect(D.layoutDungeon(mid).doors.every(d => !d.flush)).toBe(true);
  });

  test('an arch at a flush end draws a stub of wall along its line, so it is narrower than its corridor', () => {
    const doorsOf = (svg: string) => { const at = svg.indexOf('<g id="doors">'), next = svg.indexOf('<g id="', at + 1); return svg.slice(at, next < 0 ? undefined : next); };
    const count = (svg: string) => (doorsOf(svg).match(/<rect/g) ?? []).length;
    const flush = D.renderDungeonSvg(spec(['arch', 'arch']), { ppu: 40 }), plain = D.renderDungeonSvg(spec(['door', 'door']), { ppu: 40 });
    expect(count(flush)).toBe(2 * 3); // two posts and a stub at each end
    expect(count(plain)).toBe(2); // a door's bar parts the floors already: unchanged
  });
});

describe('#62 a corridor meeting a curved wall leaves no gap in the curve', () => {
  const hub = (over: Partial<D.Corridor>) => base({
    rooms: [room({ id: 'hub', shape: 'circle', x: 18, y: 16, w: 12, h: 12 }), room({ id: 'far', x: 30, y: 6, w: 4, h: 4 })],
    corridors: [{ from: { room: 'hub', port: [28.24, 17.76] }, to: { room: 'far', port: [30, 8] }, width: 2, doors: ['arch', 'arch'], ...over }],
  });
  const dist = (a: number[], b: number[]) => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!);

  test('a via that repeats the port leaves no run too short to point anywhere, so the floor reaches into the room', () => {
    // the consumer's via starts with the port, a hair inside the circle (r2 of the report)
    const l = D.layoutDungeon(hub({ via: [28.24, 17.76, 30, 16, 30, 9] })), [x0, y0, x1, y1] = l.corridors[0]!.pts;
    expect(dist([x0!, y0!], [x1!, y1!])).toBeGreaterThan(0.5);
    // the first run heads out of the room (away from the hub's centre, 24,22)
    expect((x1! - x0!) * (x0! - 24) + (y1! - y0!) * (y0! - 22)).toBeGreaterThan(0);
  });

  test('a corridor meeting a curve at a slant draws its door across the wall\'s two ends', () => {
    // straight from the port toward the north-east room, far off the circle's normal there
    const l = D.layoutDungeon(hub({ via: [31, 10] })), door = l.doors.find(d => d.corridor === 0 && Math.hypot(d.x - 28.24, d.y - 17.76) < 0.1)!;
    expect(door.span).toBeDefined();
    const outline = l.rooms[0]!.outline, onCircle = (p: number[]) => Math.abs(Math.hypot(p[0]! - 24, p[1]! - 22) - 6) < 0.02;
    for (const p of door.span!) expect(onCircle(p)).toBe(true);
    // the span is wider than the corridor (a slanted cut) and holds the port between its ends
    expect(dist(door.span![0], door.span![1])).toBeGreaterThan(2);
    expect(D.inPolygon(outline, (door.span![0][0] + door.span![1][0]) / 2, (door.span![0][1] + door.span![1][1]) / 2)).toBe(true);
    // a door met square has no span: it spans the opening already
    expect(D.layoutDungeon(hub({ via: [28.24, 17.76, 30, 16, 30, 9] })).doors.find(d => d.corridor === 0)!.span).toBeUndefined();
  });
});

describe('#63 exit notes at print size stay whole, clear of the walls, and leave the room its label', () => {
  // the report's scale: --fit 110x150mm on a 52-cell map, about 8 px a cell at 3.78 px a millimetre
  const k = 8, pageScale = 3.7795;
  const spec = base({
    rooms: [
      room({ id: 'big', x: 22, y: 26, w: 8, h: 6, label: 'H.4' }),
      room({ id: 'small', x: 30, y: 30, w: 2, h: 4, label: 'H.12', exits: [{ kind: 'stairs-down', side: 'n', text: 'Down to I.1' }] }),
    ],
  });

  test('without a page scale the note is laid out as before: in its room, broken into lines', () => {
    const marks = D.fileMarks(spec, D.layoutDungeon(spec));
    expect(marks.labels.length).toBeGreaterThan(1);
  });

  test('at print size the note goes outside its room whole, off the other room\'s floor, with a leader to its stair', () => {
    const l = D.layoutDungeon(spec), marked = D.withMarks(spec, l, D.markScale(k, pageScale)).spec;
    const notes = marked.overlay.labels.map((lb, i) => [lb, i] as const).filter(([lb]) => lb.kind === 'note');
    expect(notes).toHaveLength(1); // one line: too wide for the room at any wrap, it is not broken
    expect(notes[0]![0].text).toBe('Down to I.1');
    const lay = D.dungeonLabelLayout(marked, k, pageScale, l);
    expect(lay.unplaced).toEqual([]);
    expect(lay.leaders).toHaveLength(1);
    // the note's middle is on neither room's floor
    const { x, y } = lay.at[notes[0]![1]]!;
    for (const g of l.rooms) expect(D.inPolygon(g.outline, x / k, y / k)).toBe(false);
    // and the small room keeps its own label
    expect(D.roomLabelLayout(marked, l, { ppu: k, pageScale }).find(r => r.room === 1)!.placed).toBe(true);
  });

  test('the lines of a note that stays in its room move together', () => {
    // a big room at 16 px a cell: the note wraps inside it, and a label in its way moves its lines as one
    const wide = base({ rooms: [room({ id: 'a', x: 2, y: 2, w: 8, h: 8, exits: [{ kind: 'stairs-up', side: 'n', text: 'Up to the long gallery of the old keep' }] })] });
    const l = D.layoutDungeon(wide), marked = D.withMarks(wide, l, D.markScale(16, 3.7795)).spec;
    const own = marked.overlay.labels;
    expect(own.length).toBeGreaterThan(1);
    const blocker = { ...marked, overlay: { ...marked.overlay, labels: [{ text: 'BLOCK', x: own[0]!.x, y: own[0]!.y, kind: 'name' as const }, ...own] } };
    const lay = D.dungeonLabelLayout(blocker, 16, 3.7795, l), moved = own.map((lb, i) => [lay.at[i + 1]!.x - lb.x * 16, lay.at[i + 1]!.y - lb.y * 16]);
    expect(Math.hypot(...moved[0]!)).toBeGreaterThan(0);
    for (const d of moved) expect(d).toEqual(moved[0]);
  });
});

describe('#64 a legend in a band right of the map', () => {
  const kinds = ['stairs-up', 'stairs-down', 'curtain', 'dais', 'ladder', 'pillar', 'statue', 'altar', 'chest'];
  const spec = (side: 'right' | 'bottom') => base({ cols: 56, rows: 62, legend: true, furniture: { place: 'outside', side }, rooms: [room({ id: 'a', x: 4, y: 4, w: 48, h: 54 })], overlay: { labels: [], symbols: kinds.map((kind, i) => ({ kind, x: 6 + i * 5, y: 8 })) } });
  const legend = (s: D.DungeonSpec, ppu: number) => D.dungeonFurniture(s, { ppu, pageScale: 3.7795 }).placed.find(p => p.item.id === 'legend')!.item;

  test('stands as tall as the map beside it, in one column, where below the map it keeps to a third of its height', () => {
    const right = legend(spec('right'), 7), bottom = legend(spec('bottom'), 7);
    expect(right.h).toBeGreaterThan(bottom.h);
    expect(right.w).toBeLessThan(bottom.w);
  });

  test('a column is as wide as its longest name needs, not a fixed width', () => {
    const one = base({ legend: true, rooms: [room({ id: 'a', w: 20, h: 20 })], overlay: { labels: [], symbols: [{ kind: 'pit', x: 5, y: 5 }] } });
    expect(legend(one, 20).w).toBeLessThan(legend(spec('right'), 20).w);
  });
});

describe('#65 a render\'s measured size is the size it is drawn', () => {
  test('with a legend at the bottom, the exits\' stairs (in the legend) count in the measured band', () => {
    const s = base({
      cols: 40, rows: 42, legend: true, furniture: { place: 'outside', side: 'bottom' },
      rooms: [room({ id: 'a', x: 4, y: 4, w: 10, h: 10, exits: [{ kind: 'stairs-up', side: 'n' }, { kind: 'stairs-down', side: 's' }] })],
      overlay: { labels: [], symbols: ['chest', 'crate', 'pool', 'trap'].map((kind, i) => ({ kind, x: 20 + i * 3, y: 20 })) },
    });
    const o = { ppu: 10, pageScale: 3.7795 }, size = D.dungeonRenderSize(s, o), svg = D.renderDungeonSvg(s, o);
    const [, , w, h] = svg.match(/viewBox="([^"]+)"/)![1]!.split(' ').map(Number);
    expect(w).toBeCloseTo(size.width, 1);
    expect(h).toBeCloseTo(size.height, 1);
  });
});
