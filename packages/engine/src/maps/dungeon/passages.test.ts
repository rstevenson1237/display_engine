// Passages beside other floors (#100, #101, #102) and the shaft marks (#103), from setting_builder's reports.
import { describe, expect, test } from 'vitest';
import * as D from './index.ts';

const room = (id: string, x: number, y: number, w = 4, h = 4, over: Partial<D.Room> = {}): D.Room => ({ id, shape: 'rect', x, y, w, h, ...over });
const make = (over: Partial<D.DungeonSpec>) => D.newDungeon('t', { cols: 24, rows: 20, numbers: false, ...over });
const ids = (s: D.DungeonSpec) => D.lintDungeon(s).map(f => f.id);
/** How many points of a grid over the sheet lie on the floors of both units. */
function shared(a: (x: number, y: number) => boolean, b: (x: number, y: number) => boolean): number {
  let n = 0;
  for (let y = 0.05; y < 20; y += 0.1) for (let x = 0.05; x < 24; x += 0.1) if (a(x, y) && b(x, y)) n++;
  return n;
}
const inRoom = (l: D.DungeonLayout, i: number) => (x: number, y: number) => D.inPolygon(l.rooms[i]!.outline, x, y);
const inPassage = (l: D.DungeonLayout, i: number) => (x: number, y: number) => D.inCorridor(l.corridors[i]!, x, y);

describe('#100 a natural passage running past a room', () => {
  const past = (over: Partial<D.DungeonSpec> = {}, seed = 1) => make({
    rooms: [room('a', 2, 2), room('b', 18, 2), room('vault', 8, 6, 8, 6)],
    corridors: [{ from: { room: 'a', port: [6, 5] }, to: { room: 'b', port: [18, 5] }, via: [7, 5, 17, 5], width: 2, style: 'natural', seed, doors: ['door', 'door'] }], ...over,
  });
  test('leaves the room its wall, at any seed', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const l = D.layoutDungeon(past({}, seed)), lowest = Math.max(...l.corridors[0]!.outline!.filter((_, i) => i % 2 && l.corridors[0]!.outline![i - 1]! > 8 && l.corridors[0]!.outline![i - 1]! < 16));
      expect(shared(inRoom(l, 2), inPassage(l, 0))).toBe(0);
      expect(lowest).toBeLessThanOrEqual(6 - 0.14 + 1e-6);
    }
  });
  test('still wanders on its free side, and keeps its floor whole at its doors', () => {
    const l = D.layoutDungeon(past()), ys = l.corridors[0]!.outline!.filter((_, i) => i % 2);
    expect(Math.min(...ys)).toBeLessThan(3.9);
    for (const x of [6.1, 17.9]) for (const y of [4.4, 5.6]) expect(inPassage(l, 0)(x, y)).toBe(true);
  });
  test('with shared walls off the floors do run together, and check says so', () => {
    expect(ids(past())).toEqual([]);
    expect(ids(past({ style: { ...past().style, sharedWalls: 'rooms' } }))).toContain('corridor-along-wall');
  });
  test('a passage with nothing beside it is outlined as before', () => {
    const alone = past({ rooms: [room('a', 2, 2), room('b', 18, 2)] });
    expect(D.layoutDungeon(alone).corridors[0]!.outline).toEqual(D.layoutDungeon({ ...alone, style: { ...alone.style, sharedWalls: false } }).corridors[0]!.outline);
  });
});

describe('#101 two natural passages side by side', () => {
  const pair = (gap: number, seeds: [number, number]) => make({
    rooms: [room('a', 2, 2), room('b', 16, 2), room('c', 2, 6 + gap), room('d', 16, 6 + gap)],
    corridors: [
      { id: 'p', from: { room: 'a', port: [6, 5] }, to: { room: 'b', port: [16, 5] }, width: 2, style: 'natural', seed: seeds[0], doors: ['door', 'door'] },
      { id: 'q', from: { room: 'c', port: [6, 7 + gap] }, to: { room: 'd', port: [16, 7 + gap] }, width: 2, style: 'natural', seed: seeds[1], doors: ['locked', 'door'] },
    ],
  });
  test('stay two spaces, touching or a cell apart', () => {
    for (const gap of [0, 0.5, 1]) for (let s = 1; s <= 12; s++) {
      const l = D.layoutDungeon(pair(gap, [s, s + 50]));
      expect(shared(inPassage(l, 0), inPassage(l, 1))).toBe(0);
    }
  });
  test('passages that join still open into each other', () => {
    const s = make({
      rooms: [room('a', 2, 2), room('b', 18, 2), room('c', 10, 12)],
      corridors: [
        { id: 'p', from: { room: 'a', port: [6, 4] }, to: { room: 'b', port: [18, 4] }, width: 2, style: 'natural' },
        { from: { room: 'c', side: 'n' }, to: { corridor: 'p' }, width: 2, style: 'natural' },
      ],
    }), l = D.layoutDungeon(s);
    expect(shared(inPassage(l, 0), inPassage(l, 1))).toBeGreaterThan(50);
  });
});

describe('#102 a diagonal passage beside a room', () => {
  const s = make({
    rooms: [room('a', 2, 2), room('b', 16, 12, 6, 6), room('vault', 8, 12, 8, 6)],
    corridors: [{ from: { room: 'a', port: [6, 5] }, to: { room: 'b', port: [17, 12] }, via: [7, 5, 9, 5, 15, 11, 17, 11], width: 2, doors: ['door', 'door'] }],
  });
  test('the wall they share runs unbroken from the bend to the next room', () => {
    const on = D.corridorBoundaries(D.layoutDungeon(s)).filter(b => 'room' in b.a && b.a.room === 2).map(b => [b.seg[0][0], b.seg[1][0]].sort((p, q) => p - q)).sort((p, q) => p[0]! - q[0]!);
    // the mitre of the 45° bend stands tan(22.5°) short of the corner
    expect(on[0]![0]).toBeCloseTo(15 - Math.tan(Math.PI / 8), 2);
    for (let i = 1; i < on.length; i++) expect(on[i]![0]).toBeCloseTo(on[i - 1]![1]!, 2);
    expect(on[on.length - 1]![1]).toBeCloseTo(16, 2);
  });
  test('a corridor\'s floor is its stroke: mitred at a bend, square at its ends only', () => {
    const pts = [0, 0, 6, 6, 12, 6];
    // past the corner along the diagonal was floor before; the stroke does not reach there
    expect(D.inBand(pts, 2, 6.5, 7.1)).toBe(false);
    expect(D.inBand(pts, 2, 5.7, 6.95)).toBe(true);
    expect(D.inBand(pts, 2, 12.9, 6.9)).toBe(true);
    expect(D.inBand(pts, 2, 13.1, 6)).toBe(false);
    // a right-angled bend keeps its square corner
    expect(D.inBand([0, 0, 6, 0, 6, 6], 2, 6.9, -0.9)).toBe(true);
  });
});

describe('#103 shaft marks for a room\'s exits', () => {
  const s = make({ legend: true, rooms: [room('a', 2, 2, 8, 8, { exits: [{ kind: 'shaft-up', side: 'e', text: 'Up to F.2' }, { kind: 'shaft-down', side: 's' }, { kind: 'stairs-down', side: 'n' }] })] });
  test('one mark each, upright by any wall, unless the file turns it', () => {
    expect(D.fileMarks(s, D.layoutDungeon(s)).symbols.map(m => [m.mark.kind, m.mark.angle])).toEqual([['shaft-up', 0], ['shaft-down', 0], ['stairs-down', -90]]);
    const turned = { ...s, rooms: [room('a', 2, 2, 8, 8, { exits: [{ kind: 'shaft-up', side: 'e', angle: 45 }] })] };
    expect(D.fileMarks(turned, D.layoutDungeon(turned)).symbols[0]!.mark.angle).toBe(45);
    expect(ids(s)).toEqual([]);
  });
  test('each has its own legend entry, and none is called an arrow', () => {
    const svg = D.renderDungeonSvg(s), legend = svg.slice(svg.indexOf('<g id="legend">'));
    expect(legend).toContain('Shaft up<');
    expect(legend).toContain('Shaft down<');
    expect(legend).not.toContain('Arrow');
    expect(D.symbolSvg({ kind: 'shaft-up' }, '#000', '#fff')).not.toBe(D.symbolSvg({ kind: 'shaft-down' }, '#000', '#fff'));
  });
});
