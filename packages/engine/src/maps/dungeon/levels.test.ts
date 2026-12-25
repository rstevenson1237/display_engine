// Level features from setting_builder's reports: labels in crowded rooms (#89), hulls and water (#91), open rooms and the legend's doors (#92).
import { describe, expect, test } from 'vitest';
import * as D from './index.ts';

const room = (over: Partial<D.Room> & { id: string }): D.Room => ({ shape: 'rect', x: 10, y: 8, w: 6, h: 4, ...over });
const make = (over: Partial<D.DungeonSpec> = {}) => D.newDungeon('t', { cols: 30, rows: 24, rooms: [room({ id: 'a' })], ...over });
const svg = (s: D.DungeonSpec, o: D.RenderDungeonOptions = {}) => D.renderDungeonSvg(s, o);
const ids = (s: D.DungeonSpec) => D.lintDungeon(s).map(i => i.id);
const labels = (s: D.DungeonSpec, o = {}) => D.roomLabelLayout(s, D.layoutDungeon(s), o);
/** A room of `w` by `h` with a crate on every whole cell but those listed. */
const crowded = (w: number, h: number, free: string[], over: Partial<D.DungeonSpec> = {}) => make({
  numbers: false, rooms: [room({ id: 'a', w, h, label: 'A.1' })], ...over,
  overlay: { labels: [], symbols: Array.from({ length: w * h }, (_, i) => [i % w, Math.floor(i / w)]).filter(([x, y]) => !free.includes(`${x},${y}`)).map(([x, y]) => ({ kind: 'crate', x: 10.5 + x!, y: 8.5 + y! })) },
});

describe('#89 a room label in a crowded room', () => {
  test('takes the clear spot nearest its anchor when the spots by the walls are taken', () => {
    const [a] = labels(crowded(8, 5, ['1,1', '2,1']));
    expect(a).toMatchObject({ placed: true, moved: true, scale: 1 });
    expect(a!.leader).toBeUndefined();
    expect([a!.name!.x >= 10.9, a!.name!.x + a!.name!.w <= 13.1, a!.name!.y >= 8.9, a!.name!.y + a!.name!.h <= 10.1]).toEqual([true, true, true, true]);
  });
  test('is drawn smaller where it fits no other way, and never under 6 pt on a page', () => {
    const s = make({ numbers: false, rooms: [room({ id: 'a', w: 4, h: 3, label: 'HB.1234567' })] }), at = labels(s, { ppu: 12, pageScale: 96 / 25.4 })[0];
    expect(at).toMatchObject({ scale: 1, moved: false });
    const tight = crowded(6, 3, ['2,1', '3,1'], { rooms: [room({ id: 'a', w: 6, h: 3, label: 'Old cellars' })] }), [b] = labels(tight);
    expect(b!.placed).toBe(true);
    expect(b!.scale).toBeLessThan(1);
    expect(b!.scale).toBeGreaterThanOrEqual(0.75);
    expect(svg(tight)).toContain(`font-size="${Math.round(150 * b!.scale) / 10}"`);
  });
  test('stands on the rock beside a full room, with a leader into it', () => {
    const s = crowded(4, 4, []), l = D.layoutDungeon(s), [a] = labels(s), [x1, y1, x2, y2] = a!.leader!;
    expect(a!.placed).toBe(true);
    expect(D.inPolygon(l.rooms[0]!.outline, x1, y1)).toBe(false);
    expect(D.inPolygon(l.rooms[0]!.outline, x2, y2)).toBe(true);
    expect(svg(s)).toContain('<g id="leaders"');
    expect(ids(s)).not.toContain('label-overlap');
  });
  test('a label held with labelAt stays there and is reported', () => {
    const s = crowded(4, 4, []);
    s.rooms[0]!.labelAt = 'c';
    expect(labels(s)[0]).toMatchObject({ placed: false, moved: false, scale: 1 });
  });
});

describe('#91 hulls', () => {
  const deck = [room({ id: 'a', x: 10, y: 6, w: 6, h: 4 }), room({ id: 'b', x: 10, y: 10, w: 6, h: 8 }), room({ id: 'c', x: 6, y: 12, w: 4, h: 3 })];
  test.each(D.SIDES)('a ship round its rooms holds them all, its stem to the %s', bow => {
    const s = D.fitDungeon(make({ rooms: deck, hulls: [{ bow }] })), l = D.layoutDungeon(s), [h] = D.layoutHulls(s, l);
    expect(h!.outside).toEqual([]);
    expect(ids(s)).not.toContain('off-sheet');
    // the stem is the one point furthest toward the bow, on the ship's middle line
    const ax = bow === 'n' || bow === 's' ? 1 : 0, sign = bow === 's' || bow === 'e' ? 1 : -1, pts = Array.from({ length: h!.ring.length / 2 }, (_, i) => [h!.ring[2 * i], h!.ring[2 * i + 1]]);
    const far = Math.max(...pts.map(p => sign * p[ax]!)), tips = pts.filter(p => sign * p[ax]! > far - 1e-6), across = pts.map(p => p[1 - ax]!);
    expect(tips).toHaveLength(1);
    expect(tips[0]![1 - ax]).toBeCloseTo((Math.min(...across) + Math.max(...across)) / 2, 6);
  });
  test.each(['n', 'e'] as const)('the planks run from stern to bow, inside the outline (bow %s)', bow => {
    const s = make({ rooms: deck, hulls: [{ bow }] }), [h] = D.layoutHulls(s, D.layoutDungeon(s)), seams = D.hullSeams(h!);
    expect(seams.length).toBeGreaterThan(10);
    for (const [x0, y0, x1, y1] of seams) {
      expect(bow === 'n' ? x0 === x1 : y0 === y1).toBe(true);
      expect(D.inPolygon(h!.ring, (x0 + x1) / 2, (y0 + y1) / 2)).toBe(true);
    }
  });
  test('one deck, wider than it is long, still has a hull that holds it', () => {
    const s = make({ rooms: [room({ id: 'a', x: 4, w: 20, h: 2 })], hulls: [{ bow: 'n' }] });
    expect(D.layoutHulls(s, D.layoutDungeon(s))[0]!.outside).toEqual([]);
  });
  test('check names a room outside a drawn hull, and a hull off the sheet', () => {
    const s = make({ rooms: deck, hulls: [{ poly: [9, 5, 17, 5, 17, 19, 9, 19] }] }), f = D.lintDungeon(s).filter(i => i.id === 'outside-hull');
    expect(f.map(i => [i.path, i.message.split(' ')[0]])).toEqual([['hulls[0]', 'c']]);
    expect(ids(make({ rooms: [room({ id: 'a', y: 0 })], hulls: [{}] }))).toContain('off-sheet');
  });
  test('the hull is under the floors, and water lies round it when the rock is water', () => {
    const out = svg(make({ rooms: deck, hulls: [{ bow: 'n' }], style: { hatch: 'none', band: 0.9, wall: 1, rock: 'water' } }));
    expect(out).toMatch(/<g id="rock"><rect[^>]*fill="#bcd6e0"\/><rect[^>]*fill="url\(#waves\)"/);
    expect(out.indexOf('<g id="hulls">')).toBeGreaterThan(out.indexOf('<g id="rock">'));
    expect(out.indexOf('<g id="hulls">')).toBeLessThan(out.indexOf('<g id="floors">'));
  });
  test('a hull is checked, and loses a room that is removed', () => {
    expect(() => make({ hulls: [{ bow: 'x' as D.Side }] })).toThrow(/hulls\[0\].bow/);
    expect(() => make({ hulls: [{ rooms: ['zz'] }] })).toThrow(/hulls\[0\].rooms: no room "zz"/);
    const s = make({ rooms: deck, hulls: [{ rooms: ['a', 'b'] }, { rooms: ['c'] }] });
    D.removeRoom(s, 'c');
    expect(s.hulls).toEqual([{ rooms: ['a', 'b'] }]);
  });
  test('sync replaces an origin\'s hulls and keeps the rest', () => {
    const a = make({ rooms: deck.map(r => ({ ...r, origin: 't' })), hulls: [{ bow: 'n', origin: 't' }, { bow: 'e' }] }), b = make({ rooms: deck.map(r => ({ ...r, origin: 't' })), hulls: [{ bow: 's', origin: 't' }] });
    expect(D.syncDungeon(a, b, 't').spec.hulls!.map(h => h.bow).sort()).toEqual(['e', 's']);
  });
  test('fit moves everything placed by a point with the rooms', () => {
    const s = make({
      rooms: [room({ id: 'a', x: 14, anchor: [16, 10], exits: [{ kind: 'arrow', at: [15, 9] }] }), room({ id: 'b', x: 24, w: 4 })], bounds: [12, 6, 29, 6, 29, 14, 12, 14], areas: [{ kind: 'rock', points: [21, 8, 22, 8, 22, 9] }],
      corridors: [{ from: { room: 'a', port: [20, 10] }, to: { room: 'b', port: [24, 10] }, midDoors: [{ at: [22, 10], kind: 'door' }] }], hulls: [{ poly: [12, 6, 29, 6, 29, 14, 12, 14] }],
    }), f = D.fitDungeon(s), dx = f.rooms[0]!.x - 14, dy = f.rooms[0]!.y - 8, mv = (p: number[]) => p.map((v, i) => v + (i % 2 ? dy : dx));
    expect(dx).not.toBe(0);
    expect([f.rooms[0]!.anchor, f.rooms[0]!.exits![0]!.at, f.bounds, f.areas![0]!.points, f.hulls![0]!.poly]).toEqual([mv([16, 10]), mv([15, 9]), mv(s.bounds!), mv(s.areas![0]!.points), mv(s.hulls![0]!.poly!)]);
    expect(f.corridors[0]).toMatchObject({ from: { port: mv([20, 10]) }, to: { port: mv([24, 10]) }, midDoors: [{ at: mv([22, 10]) }] });
  });
});

describe('#91 flooded and #92 open rooms', () => {
  const two = (a: Partial<D.Room>, over: Partial<D.DungeonSpec> = {}) => make({ rooms: [room({ id: 'a', ...a }), room({ id: 'b', x: 16 })], connections: [{ a: 'a', b: 'b', kind: 'locked' }], legend: true, ...over });
  test('a flooded floor lies under water, under the grid and the walls between rooms', () => {
    const out = svg(two({ flooded: true }));
    expect(out).toMatch(/<g id="water"><path d="[^"]*" fill="#bcd6e0"\/><path d="[^"]*" fill="url\(#waves\)"\/><\/g><path id="partitions"/);
    expect(out.indexOf('<g id="water">')).toBeLessThan(out.indexOf('<g id="grid"'));
    expect(out).toMatch(/<g id="legend">.*>Flooded</);
    expect(svg(two({ flooded: true }), { layers: { water: false } })).not.toMatch(/id="water"|>Flooded</);
    expect(() => two({ flooded: true, fill: 'cellar' })).toThrow(/flooded: goes with fill floor or open/);
  });
  test('an open room is floor: the same doors, walls between rooms and findings, with its own ground and legend entry', () => {
    const a = two({}), b = two({ fill: 'open' }), la = D.layoutDungeon(a), lb = D.layoutDungeon(b);
    expect([lb.doors, lb.partitions]).toEqual([la.doors, la.partitions]);
    expect(D.lintDungeon(b)).toEqual(D.lintDungeon(a));
    expect(svg(b)).toMatch(/<g id="parapets".*<g id="open"><path d="[^"]*" fill="#ffffff"\/><path d="[^"]*" fill="url\(#flecks\)"/);
    expect(svg(b)).toContain('>Open to the sky<');
    expect(svg(a)).not.toMatch(/parapets|flecks|Open to the sky/);
  });
  test('the palette names the water and the open ground; light ink takes a deep water', () => {
    const style = (palette: D.Palette) => ({ hatch: 'none', band: 0.9, wall: 1, palette } as D.DungeonSpec['style']);
    expect(svg(two({ fill: 'open', flooded: true }, { style: style({ water: '#123456', open: '#abcdef' }) }))).toMatch(/fill="#abcdef".*fill="#123456"/);
    expect(D.paletteOf({ style: style({ ink: '#ffffff', floor: '#000000' }) }).water).toBe('#2f5566');
  });
  test('the legend names locked, secret and barred doors, and no plain ones', () => {
    const with_ = (kind: D.DoorKind) => svg(two({}, { connections: [{ a: 'a', b: 'b', kind }] }));
    for (const [kind, name] of [['locked', 'Locked door'], ['secret', 'Secret door'], ['portcullis', 'Portcullis / bars']] as const) expect(with_(kind)).toMatch(new RegExp(`<g id="legend">.*>${name}<`));
    for (const kind of ['door', 'arch', 'double'] as const) expect(with_(kind)).not.toContain('<g id="legend">');
  });
});
