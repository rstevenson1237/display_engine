// Drawing checks (`dungeon check`) and the grid in the map's own unit.
import { describe, expect, test } from 'vitest';
import * as D from './index.ts';

const base = (over: Partial<D.DungeonSpec> = {}) => D.newDungeon('t', { cols: 30, rows: 20, ...over });
const paths = (s: D.DungeonSpec) => D.lintDungeon(s).map(f => `${f.severity} ${f.path}`);

describe('lintDungeon', () => {
  test('a clean layout has no findings', () => {
    const s = base({ rooms: [{ id: 'a', shape: 'rect', x: 2, y: 2, w: 6, h: 4 }, { id: 'b', shape: 'rect', x: 14, y: 2, w: 4, h: 4 }], corridors: [{ from: { room: 'a' }, to: { room: 'b' }, doors: ['door', null] }] });
    expect(D.lintDungeon(s)).toEqual([]);
    for (const seed of [1, 2, 3, 4]) expect(D.lintDungeon(D.generateDungeon(base({ seed }))).filter(f => f.severity === 'error')).toEqual([]);
  });

  test('rooms: an outline that crosses itself or has no area is an error; a repeated corner, off the sheet and overlap are warnings', () => {
    const bow: D.Room = { id: 'bow', shape: 'poly', points: [2, 2, 8, 8, 8, 2, 2, 8], ...D.polyBox([2, 2, 8, 8, 8, 2, 2, 8]) };
    const flat: D.Room = { id: 'flat', shape: 'poly', points: [10, 2, 14, 2, 18, 2], ...D.polyBox([10, 2, 14, 2, 18, 2]) };
    const rep: D.Room = { id: 'rep', shape: 'poly', points: [20, 2, 24, 2, 24, 2, 24, 6, 20, 6], ...D.polyBox([20, 2, 24, 2, 24, 6, 20, 6]) };
    expect(paths(base({ rooms: [bow, flat, rep] }))).toEqual(expect.arrayContaining(['error rooms[0].points', 'error rooms[1]', 'warning rooms[2].points']));
    const off = base({ rooms: [{ id: 'x', shape: 'rect', x: 27, y: 2, w: 6, h: 4 }, { id: 'y', shape: 'rect', x: 40, y: 2, w: 2, h: 2 }] });
    expect(D.lintDungeon(off).map(f => f.message)).toEqual([expect.stringContaining('runs off the sheet'), expect.stringContaining('is off the sheet')]);
    const over = base({ rooms: [{ id: 'a', shape: 'rect', x: 2, y: 2, w: 6, h: 4 }, { id: 'b', shape: 'rect', x: 5, y: 3, w: 6, h: 4 }, { id: 'c', shape: 'rect', x: 4, y: 3, w: 2, h: 2, fill: 'cellar' }] });
    expect(D.lintDungeon(over).filter(f => f.id === 'rooms-overlap')).toEqual([{ severity: 'warning', path: 'rooms[1]', id: 'rooms-overlap', message: expect.stringMatching(/b lies over a \(9 cells\)/) }]);
  });

  test('corridors: through a third room, crossing another, never leaving a room, ending inside one, a repeated bend', () => {
    const rooms: D.Room[] = [
      { id: 'a', shape: 'rect', x: 1, y: 8, w: 4, h: 4 }, { id: 'b', shape: 'rect', x: 25, y: 8, w: 4, h: 4 },
      { id: 'm', shape: 'rect', x: 12, y: 8, w: 4, h: 4 }, { id: 'n', shape: 'rect', x: 12, y: 1, w: 4, h: 3 }, { id: 's', shape: 'rect', x: 12, y: 16, w: 4, h: 3 },
    ];
    const s = base({ rooms, corridors: [
      { from: { room: 'a' }, to: { room: 'b' } },                                  // through m
      { from: { room: 'n' }, to: { room: 's' }, via: [18, 2.5, 18, 17.5] },          // crosses corridor 0 outside the rooms
      { from: { room: 'a' }, to: { at: [3, 10] }, doors: ['door', null] },          // never leaves a, ends inside it
      { from: { room: 'n' }, to: { at: [20, 2.5] }, via: [17, 2.5, 17, 2.5] },
    ] });
    const f = D.lintDungeon(s);
    expect(f.find(x => x.path === 'corridors[0]')?.message).toMatch(/runs through m/);
    expect(f.find(x => x.path === 'corridors[1]')?.message).toMatch(/crosses corridor 0 at 18\.0,10\.5/);
    expect(f.filter(x => x.path.startsWith('corridors[2]')).map(x => x.message)).toEqual([expect.stringMatching(/never leaves a .*door is not drawn/), expect.stringMatching(/inside a; link to the room/)]);
    expect(f.find(x => x.path === 'corridors[3].via')?.message).toMatch(/bend 1 repeats bend 0/);
  });

  test('marks: off the sheet, a symbol on a room number, labels on labels', () => {
    const s = base({
      rooms: [{ id: 'a', shape: 'rect', x: 2, y: 2, w: 6, h: 4 }],
      overlay: {
        labels: [{ text: 'Bone pit', x: 15, y: 10, kind: 'name' }, { text: 'Bone pit too', x: 15.5, y: 10.1, kind: 'name' }, { text: 'Far', x: 35, y: 1, kind: 'note' }],
        symbols: [{ kind: 'pillar', x: 5, y: 4 }, { kind: 'altar', x: -1, y: 4 }],
      },
    });
    // the pillar at a's anchor: a's number moves by a wall, clear of it, so nothing is reported for it
    expect(paths(s)).toEqual(['warning overlay.symbols[1]', 'warning overlay.labels[1]', 'warning overlay.labels[2]']);
    expect(D.roomLabelLayout(s, D.layoutDungeon(s))[0]).toMatchObject({ moved: true, placed: true });
    // a label held at the anchor (labelAt c) stays on the pillar, and check says so
    const held = { ...s, rooms: [{ ...s.rooms[0]!, labelAt: 'c' as const }] };
    expect(paths(held)).toContain('warning overlay.symbols[0]');
  });
});

describe('drawing defects a consumer used to find by rebuilding the floor (R9 D1)', () => {
  const ids = (s: D.DungeonSpec) => D.lintDungeon(s).map(f => `${f.id} ${f.path}`);
  test('every finding has an id from CHECK_IDS', () => {
    const s = base({ rooms: [{ id: 'a', shape: 'rect', x: 2, y: 2, w: 6, h: 4 }, { id: 'b', shape: 'rect', x: 5, y: 3, w: 6, h: 4 }], corridors: [{ from: { room: 'a' }, to: { at: [40, 3] } }] });
    for (const f of D.lintDungeon(s)) expect(Object.keys(D.CHECK_IDS)).toContain(f.id);
  });

  test('rooms-merge: floor rooms that touch while shared walls are off', () => {
    const rooms: D.Room[] = [{ id: 'a', shape: 'rect', x: 2, y: 2, w: 4, h: 4 }, { id: 'b', shape: 'rect', x: 6, y: 2, w: 4, h: 4 }];
    expect(ids(base({ rooms, style: { ...D.DEFAULTS.style, sharedWalls: false } }))).toEqual(['rooms-merge rooms[1]']);
    expect(ids(base({ rooms, style: { ...D.DEFAULTS.style, sharedWalls: true } }))).toEqual([]);
  });

  test('corridor-along-wall: a corridor laid against a room\'s wall, with nothing drawn between them', () => {
    const rooms: D.Room[] = [{ id: 'a', shape: 'rect', x: 2, y: 2, w: 4, h: 4 }, { id: 'm', shape: 'rect', x: 8, y: 2, w: 6, h: 3 }, { id: 'b', shape: 'rect', x: 16, y: 2, w: 4, h: 4 }];
    // from a's east wall along m's south wall (y 5) to b: the band y 5..6 touches m along x 8..14
    const s = base({ style: { ...D.DEFAULTS.style, sharedWalls: 'rooms' }, rooms, corridors: [{ from: { room: 'a', side: 'e', offset: 3.5 }, to: { room: 'b', side: 'w', offset: 3.5 } }] });
    expect(D.lintDungeon(s).filter(f => f.id === 'corridor-along-wall').map(f => f.message)).toEqual([expect.stringMatching(/runs along m's wall for 6\.0 cells/)]);
    // with walls between any two units (the default) one is drawn there, and nothing is reported
    expect(D.lintDungeon({ ...s, style: { ...s.style, sharedWalls: true } }).filter(f => f.id === 'corridor-along-wall')).toEqual([]);
    expect(D.layoutDungeon({ ...s, style: { ...s.style, sharedWalls: true } }).partitions).toEqual([[14, 5, 8, 5]]);
  });

  test('door-off-wall and doors-stacked: a door in open floor, on rock, or on another door', () => {
    const rooms: D.Room[] = [{ id: 'a', shape: 'rect', x: 2, y: 2, w: 4, h: 4 }, { id: 'big', shape: 'rect', x: 5, y: 1, w: 8, h: 8 }, { id: 'c', shape: 'rect', x: 20, y: 2, w: 4, h: 4 }];
    const s = base({ rooms, corridors: [{ from: { room: 'a' }, to: { at: [29, 4] }, doors: ['door', null] }, { from: { room: 'c', side: 'w', offset: 2 }, to: { room: 'big', side: 'e' }, doors: ['door', 'door'] }, { from: { room: 'c', side: 'w', offset: 2 }, to: { at: [16, 4.5] }, doors: ['locked', null] }] });
    expect(ids(s)).toEqual(expect.arrayContaining(['door-off-wall corridors[0].doors', 'doors-stacked corridors[2].doors']));
  });

  test('port-outside-room and reenters-room: an anchor set outside the room, a corridor across an L\'s notch', () => {
    const L = [2, 2, 10, 2, 10, 4, 4, 4, 4, 10, 2, 10], a: D.Room = { id: 'a', shape: 'poly', points: L, ...D.polyBox(L) };
    // an anchor in the L's notch: the corridor starts outside a, so it never reaches it
    const outside = base({ rooms: [{ ...a, anchor: [7, 7] }, { id: 'c', shape: 'rect', x: 14, y: 8, w: 4, h: 4 }], corridors: [{ from: { room: 'a' }, to: { room: 'c' }, doors: ['door', null] }] });
    expect(ids(outside)).toEqual(['port-outside-room corridors[0].from']);
    // a via from the anchor (6, 3, in the top arm) down into the bottom arm leaves a over the notch and comes back in
    const notch = base({ rooms: [a, { id: 'b', shape: 'rect', x: 14, y: 8, w: 4, h: 4 }], corridors: [{ from: { room: 'a' }, to: { room: 'b' }, via: [3, 9, 14.5, 9] }] });
    expect(ids(notch)).toEqual(['reenters-room corridors[0].from']);
  });

  test('way-no-passage: a corridor between rooms that touch draws nothing; a connection between rooms that share no wall', () => {
    const rooms: D.Room[] = [{ id: 'a', shape: 'rect', x: 2, y: 2, w: 4, h: 4 }, { id: 'b', shape: 'rect', x: 6, y: 2, w: 4, h: 4 }, { id: 'c', shape: 'rect', x: 20, y: 2, w: 4, h: 4 }];
    expect(ids(base({ rooms, corridors: [{ from: { room: 'a' }, to: { room: 'b' } }], connections: [{ a: 'a', b: 'c' }] }))).toEqual(['way-no-passage corridors[0]', 'way-no-passage connections[0]']);
  });
});

describe('not isolated in report 2 (A17), settled', () => {
  test('two rooms meeting in a partial overlap of their walls get the whole shared stretch as a wall', () => {
    const s = base({ style: { ...D.DEFAULTS.style, sharedWalls: true }, rooms: [{ id: 'a', shape: 'rect', x: 2, y: 2, w: 4, h: 4 }, { id: 'b', shape: 'rect', x: 6, y: 4, w: 4, h: 4 }] });
    expect(D.layoutDungeon(s).partitions).toEqual([[6, 4, 6, 6]]);
    // corner to corner: no stretch, no wall
    expect(D.layoutDungeon({ ...s, rooms: [s.rooms[0]!, { ...s.rooms[1]!, y: 6 }] }).partitions).toEqual([]);
  });

  test('sync replaces an origin\'s corridor whole: an end that turns from a side port to a waypointed one keeps no side or offset', () => {
    const rooms: D.Room[] = [{ id: 'a', shape: 'rect', x: 2, y: 2, w: 4, h: 4, origin: 'tables' }, { id: 'b', shape: 'rect', x: 14, y: 2, w: 4, h: 4, origin: 'tables' }];
    const old = base({ rooms, corridors: [{ from: { room: 'a', side: 'e', offset: 1.5 }, to: { room: 'b', side: 'w', offset: 1.5 }, origin: 'tables' }] });
    const fresh = base({ rooms, corridors: [{ from: { room: 'a' }, to: { room: 'b' }, via: [4, 9, 16, 9], origin: 'tables' }] });
    expect(D.syncDungeon(old, fresh, 'tables').spec.corridors).toEqual([{ from: { room: 'a' }, to: { room: 'b' }, via: [4, 9, 16, 9], origin: 'tables' }]);
  });

  test('a poly drawn anticlockwise lays out as the clockwise one: the same walls, doors and facts', () => {
    const cw = [2, 2, 10, 2, 10, 4, 4, 4, 4, 10, 2, 10], ccw: number[] = [];
    for (let i = cw.length - 2; i >= 0; i -= 2) ccw.push(cw[i]!, cw[i + 1]!);
    const at = (pts: number[]) => base({ style: { ...D.DEFAULTS.style, sharedWalls: true }, rooms: [{ id: 'a', shape: 'poly', points: pts, ...D.polyBox(pts) }, { id: 'b', shape: 'rect', x: 10, y: 2, w: 4, h: 2 }, { id: 'c', shape: 'rect', x: 14, y: 8, w: 4, h: 4 }], connections: [{ a: 'a', b: 'b' }], corridors: [{ from: { room: 'a' }, to: { room: 'c' }, doors: ['door', null] }] });
    const seg = (p: number[]) => (p[0]! < p[2]! || (p[0] === p[2] && p[1]! <= p[3]!) ? p : [p[2], p[3], p[0], p[1]]);
    const f = (s: D.DungeonSpec) => { const x = D.dungeonFacts(s); return JSON.stringify([x.doors, x.corridors, x.adjacent, D.layoutDungeon(s).partitions.map(seg)]); };
    expect(f(at(ccw))).toBe(f(at(cw)));
  });

  test('a connection wider than the wall the rooms share is drawn whole, and check says the wall is too short', () => {
    const s = base({ rooms: [{ id: 'a', shape: 'rect', x: 2, y: 2, w: 4, h: 4 }, { id: 'b', shape: 'rect', x: 6, y: 5, w: 4, h: 4 }], connections: [{ a: 'a', b: 'b', width: 2 }] });
    expect(D.layoutDungeon(s).doors[0]).toMatchObject({ width: 2, inner: true });
    expect(D.lintDungeon(s).map(f => f.id)).toContain('wall-too-short');
  });
});

describe('grid in the map unit', () => {
  test('size in feet → squares; the sub-grid needs two squares or more', () => {
    const s = base();
    expect(D.gridFromUnits(s, { size: 15, sub: false })).toMatchObject({ show: true, size: 3, sub: false });
    expect(() => D.gridFromUnits(s, { size: 12 })).toThrow(/whole number of squares/);
    expect(() => D.gridFromUnits(s, { size: 0 })).toThrow(/whole number/);
    expect(D.gridFromUnits(s, { show: false })).toMatchObject({ show: false, size: 2 });
    expect(D.gridInUnits(s)).toEqual({ show: true, size: 10, unit: 'ft', sub: true, subSize: 5 });
    expect(D.gridInUnits({ ...s, grid: { ...s.grid, size: 1 } }).sub).toBe(false);
    expect(D.gridInUnits({ ...s, scale: { perCell: 1.5, unit: 'm' } })).toMatchObject({ size: 3, unit: 'm' });
  });
});
