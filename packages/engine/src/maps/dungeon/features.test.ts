// Dungeon additions: links on labels and rooms, furniture beside the map, corridor ends and shapes, exits off the map,
// rooms joined directly, blocks split into rooms and the dense generator.
import { describe, expect, test } from 'vitest';
import * as D from './index.ts';

const base = (over: Partial<D.DungeonSpec> = {}) => D.newDungeon('t', { cols: 30, rows: 20, ...over });

describe('links', () => {
  test('http(s), relative paths and anchors only', () => {
    for (const ok of ['https://example.com/a?b=1#c', 'http://x.org', 'level-2.svg#M.14', '../keep/index.html', '#M.3', 'notes/room 1'.replace(' ', '%20')]) expect(D.hrefError(ok), ok).toBeNull();
    for (const bad of ['javascript:alert(1)', 'JavaScript:x', 'data:text/html,x', 'file:///etc/passwd', 'java\tscript:x', '//evil.com', 'a b', 'x"onload="y', '']) expect(D.hrefError(bad), bad).not.toBeNull();
    const s = { ...base(), rooms: [{ id: 'a', shape: 'rect', x: 2, y: 2, w: 4, h: 4, href: 'javascript:x' }], overlay: { labels: [{ text: 'L', x: 1, y: 1, kind: 'note', href: 'data:x' }], symbols: [] } };
    expect(D.validateDungeon(s)).toEqual(['rooms[0].href: http(s) links only, not javascript:', 'overlay.labels[0].href: http(s) links only, not data:']);
  });

  test('a linked room wraps its number and name, a linked label its text; the link is escaped', () => {
    const s = base({
      rooms: [{ id: 'a', shape: 'rect', x: 2, y: 2, w: 6, h: 4, label: 'Hall', href: 'level-2.svg#M.1&x=1' }, { id: 'b', shape: 'rect', x: 12, y: 2, w: 4, h: 4 }],
      overlay: { labels: [{ text: 'To the river', x: 20, y: 12, kind: 'note', href: 'https://example.com/river' }, { text: 'Plain', x: 20, y: 16, kind: 'note' }], symbols: [] },
    });
    const svg = D.renderDungeonSvg(s);
    expect(svg.match(/<a href="level-2\.svg#M\.1&amp;x=1">/g)).toHaveLength(2);
    expect(svg).toMatch(/<a href="https:\/\/example\.com\/river">[^]*?To the river[^]*?<\/a>/);
    expect(svg.match(/<a /g)).toHaveLength(3);
  });
});

describe('furniture beside the map', () => {
  const room = (over: Partial<D.DungeonSpec> = {}) => base({ title: 'Crypt', compass: true, rooms: [{ id: 'a', shape: 'rect', x: 0, y: 0, w: 10, h: 6 }], ...over });
  const viewBox = (svg: string) => svg.match(/viewBox="([^"]+)"/)![1]!.split(' ').map(Number);

  test('over (the default) keeps the sheet size; outside adds a band below or right and frames the map', () => {
    const over = D.renderDungeonSvg(room());
    expect(viewBox(over)).toEqual([0, 0, 1200, 800]);
    const below = D.renderDungeonSvg(room({ furniture: { place: 'outside' } })), [, , w, h] = viewBox(below);
    expect(w).toBe(1200);
    expect(h).toBeGreaterThan(800);
    expect(D.dungeonRenderSize(room({ furniture: { place: 'outside' } }))).toMatchObject({ width: 1200, height: h, band: { right: 0 } });
    // every item is in the band: below the sheet's bottom edge
    for (const id of ['title', 'scale']) expect(Number(below.match(new RegExp(`<g id="${id}"><rect x="[^"]+" y="([^"]+)"`))![1]), id).toBeGreaterThan(800);
    const right = D.renderDungeonSvg(room({ furniture: { place: 'outside', side: 'right' } }));
    expect(viewBox(right)[2]).toBeGreaterThan(1200);
    expect(viewBox(right)[3]).toBe(800);
    expect(below).toContain('fill="none" stroke="#000000" stroke-width="1.5"/>');   // the map's frame
  });

  test('auto moves only what would cover a room: the title over the room goes, the scale bar in empty rock stays', () => {
    const f = D.dungeonFurniture(room({ furniture: { place: 'auto' } }));
    const where = Object.fromEntries(f.placed.map(p => [p.item.id, p.outside]));
    expect(where).toEqual({ title: true, scale: false, compass: false });
    expect(f.band.bottom).toBeGreaterThan(0);
    const clear = D.dungeonFurniture(room({ furniture: { place: 'auto' }, rooms: [{ id: 'a', shape: 'rect', x: 10, y: 6, w: 8, h: 6 }] }));
    expect(clear.placed.every(p => !p.outside)).toBe(true);
    expect(clear.band).toEqual({ right: 0, bottom: 0 });
  });

  test('a cropped render puts the band beside the window', () => {
    const s = room({ furniture: { place: 'outside' } }), size = D.dungeonRenderSize(s, { crop: [0, 0, 12, 8] });
    expect(size.width).toBe(480);
    expect(size.height).toBeGreaterThan(320);
    expect(D.validateDungeon({ ...s, furniture: { place: 'beside' } })).toEqual([expect.stringContaining('furniture:')]);
  });
});

describe('corridors: walls, junctions, routes, curves and natural passages', () => {
  const rooms: D.Room[] = [
    { id: 'a', shape: 'rect', x: 3, y: 3, w: 7, h: 5 }, { id: 'b', shape: 'rect', x: 28, y: 3, w: 8, h: 6 },
    { id: 'm', shape: 'rect', x: 15, y: 3, w: 6, h: 6 }, { id: 'd', shape: 'rect', x: 3, y: 17, w: 7, h: 6 },
  ];
  const s = (corridors: D.Corridor[]) => D.newDungeon('c', { cols: 40, rows: 28, rooms, corridors });

  test('a side end leaves through that wall, square to it; several corridors leave one room by different walls', () => {
    const l = D.layoutDungeon(s([
      { from: { room: 'a', side: 'e' }, to: { room: 'm', side: 'w' } },
      { from: { room: 'a', side: 's', offset: 2.5 }, to: { room: 'd', side: 'n' } },
      { from: { room: 'a', side: 'n' }, to: { at: [6.5, -1] } },
    ]));
    const at = (e: D.EndGeom | null) => [e!.x, e!.y, e!.angle].map(v => Math.round(v * 1000) / 1000);
    expect(at(l.corridors[0]!.ends[0])).toEqual([10, 5.5, 0]);
    expect(at(l.corridors[0]!.ends[1])).toEqual([15, 6.5, 180]);   // m's middle row: a Z between the two walls
    expect(at(l.corridors[1]!.ends[0])).toEqual([5.5, 8, 90]);
    expect(at(l.corridors[1]!.ends[1])[1]).toBe(17);
    expect(at(l.corridors[2]!.ends[0])).toEqual([6.5, 3, -90]);
    expect(D.validateDungeon({ ...s([]), corridors: [{ from: { room: 'a', side: 'x' as D.Side }, to: { room: 'b', offset: 2 } }] })).toEqual(['corridors[0].from.side: n, e, s, w', 'corridors[0].to.offset: goes with side']);
  });

  test('a corridor end joins another corridor on its centre line; facts say where; no crossing is reported', () => {
    const sp = s([
      { id: 'main', from: { room: 'a', side: 's' }, to: { room: 'd', side: 'n' } },
      { from: { corridor: 'main' }, to: { room: 'm', side: 's' } },
    ]);
    const l = D.layoutDungeon(sp), j = l.corridors[1]!.pts;
    expect([j[0], j[1]]).toEqual([6.5, 10]);   // on main (x 6.5), level with m's south door stub
    expect(D.dungeonFacts(sp).corridors[1]!.joins).toEqual([{ corridor: 0, at: [6.5, 10] }]);
    expect(D.lintDungeon(sp)).toEqual([]);
    expect(D.validateDungeon({ ...sp, corridors: [{ from: { corridor: 'nope' }, to: { room: 'a' } }] })).toEqual(['corridors[0].from.corridor: no corridor with id "nope"']);
    expect(D.validateDungeon({ ...sp, corridors: [{ id: 'x', from: { corridor: 'y' }, to: { room: 'a' } }, { id: 'y', from: { corridor: 'x' }, to: { room: 'b' } }] })).toEqual([expect.stringContaining('in a ring')]);
    expect(D.validateDungeon({ ...sp, corridors: [{ id: 'x', from: { corridor: 'x' }, to: { room: 'a' } }] })).toEqual(expect.arrayContaining([expect.stringContaining('cannot join itself')]));
    expect(D.validateDungeon({ ...sp, corridors: [{ id: 'x', from: { room: 'a' }, to: { room: 'b' } }, { id: 'x', from: { room: 'a' }, to: { room: 'b' } }] })).toEqual(['corridors[1].id: x is used twice']);
  });

  test('around goes round the rooms in the way, on the grid; the straight elbow would not', () => {
    const plain = s([{ from: { room: 'a' }, to: { room: 'b' } }]), round = s([{ from: { room: 'a' }, to: { room: 'b' }, route: 'around' }]);
    expect(D.lintDungeon(plain).map(f => f.message)).toEqual([expect.stringContaining('runs through m')]);
    expect(D.lintDungeon(round)).toEqual([]);
    const pts = D.layoutDungeon(round).corridors[0]!.pts;
    for (let i = 2; i < pts.length; i += 2) expect(pts[i] === pts[i - 2] || pts[i + 1] === pts[i - 1]).toBe(true);   // along the grid
  });

  test('smooth curves pass through the ends and bends; natural passages are a seeded outline drawn as floor', () => {
    const via = [20, 14, 26, 20];
    const sp = s([{ from: { room: 'd' }, to: { room: 'b' }, via, curve: 'smooth' }, { id: 'cave', from: { room: 'd', side: 'e' }, to: { room: 'b', side: 's' }, style: 'natural', width: 2 }]);
    const l = D.layoutDungeon(sp), c = l.corridors[0]!.pts;
    expect(c.length).toBeGreaterThan(20);
    expect([c[0], c[1], c[c.length - 2], c[c.length - 1]]).toEqual([6.5, 20, 32, 6]);
    for (let i = 0; i < via.length; i += 2) expect(D.geom.nearestOnLine(c, via[i]!, via[i + 1]!).d).toBeLessThan(1e-6);
    const n = l.corridors[1];
    expect(n!.outline!.length).toBeGreaterThan(40);
    expect(D.layoutDungeon(sp).corridors[1]!.outline).toEqual(n!.outline);
    expect(D.layoutDungeon({ ...sp, corridors: [sp.corridors[0]!, { ...sp.corridors[1]!, seed: 9 }] }).corridors[1]!.outline).not.toEqual(n!.outline);
    // only built corridors are stroked (walls, floor and the grid's mask): the natural one adds no stroke
    const strokes = (x: D.DungeonSpec) => D.renderDungeonSvg(x).match(/stroke-linecap="square"/g)?.length;
    expect(strokes(sp)).toBe(strokes({ ...sp, corridors: [sp.corridors[0]!] }));
  });

  test('fit moves a junction hint with everything else', () => {
    const sp = D.newDungeon('f', { cols: 60, rows: 50, rooms: [{ id: 'a', shape: 'rect', x: 20, y: 20, w: 4, h: 4 }], corridors: [
      { id: 'x', from: { room: 'a' }, to: { at: [30, 22] } }, { from: { corridor: 'x', near: [27, 22] }, to: { at: [27, 28] } },
    ] });
    expect(D.fitDungeon(sp, 2).corridors[1]!.from).toEqual({ corridor: 'x', near: [9, 4] });
  });
});

describe('exits off the map', () => {
  const sp = (exit: D.Exit, at: [number, number] = [34, 5.5]) => D.newDungeon('x', { cols: 30, rows: 12, rooms: [{ id: 'a', shape: 'rect', x: 3, y: 3, w: 6, h: 5 }], corridors: [{ from: { room: 'a', side: 'e' }, to: { at, exit } }] });

  test('the corridor fades over its last cells before the edge, and a boxed note (a link when set) says where it leads', () => {
    const s = sp({ text: 'To the river caves', href: 'caves.svg#1' }), x = D.layoutExits(s, D.layoutDungeon(s));
    expect(x).toEqual([expect.objectContaining({ corridor: 0, end: 1, edge: [30, 5.5], from: [27, 5.5], dir: [1, 0], off: true })]);
    const svg = D.renderDungeonSvg(s);
    expect(svg).toContain('<g id="exits">');
    expect(svg).toMatch(/<linearGradient id="exit-fade-0"[^]*stop-opacity="0"[^]*stop-opacity="1"/);
    expect(svg).toMatch(/<a href="caves\.svg#1"><rect [^>]*fill="#ffffff" stroke="#000000"[^>]*\/><text [^>]*>To the river<\/text><text [^>]*>caves<\/text><\/a>/);
    expect(D.renderDungeonSvg(s, { layers: { exits: false } })).not.toContain('<g id="exits">');
    expect(D.dungeonFacts(s).exits[0]).toMatchObject({ text: 'To the river caves', href: 'caves.svg#1', edge: 'e' });
  });

  test('a point on the sheet fades toward the point itself; the note stays inside the map; fade 0 draws only the note', () => {
    const s = sp({ text: 'Sealed', fade: 2 }, [20, 5.5]), [x] = D.layoutExits(s, D.layoutDungeon(s));
    expect(x).toMatchObject({ edge: [20, 5.5], from: [18, 5.5], off: false });
    expect(D.renderDungeonSvg(sp({ text: 'Up', fade: 0 }))).not.toContain('exit-fade');
    expect(D.wrapText('To the river caves (L2, area 14)', 16)).toEqual(['To the river', 'caves (L2, area', '14)']);
    expect(D.validateDungeon({ ...s, corridors: [{ from: { room: 'a' }, to: { at: [40, 5], exit: { text: 'x', href: 'javascript:1', fade: 50 } } }] }))
      .toEqual(['corridors[0].to.exit.href: http(s) links only, not javascript:', 'corridors[0].to.exit.fade: cells, 0..20']);
  });
});

describe('rooms joined directly', () => {
  const rooms: D.Room[] = [
    { id: 'hall', shape: 'rect', x: 2, y: 2, w: 10, h: 6 }, { id: 'a', shape: 'rect', x: 12, y: 2, w: 5, h: 6 },
    { id: 'b', shape: 'rect', x: 17, y: 2, w: 6, h: 3 }, { id: 'c', shape: 'rect', x: 17, y: 5, w: 6, h: 3 }, { id: 'far', shape: 'rect', x: 2, y: 12, w: 4, h: 4 },
  ];
  const sp = (connections: D.Connection[]) => D.newDungeon('k', { cols: 26, rows: 18, rooms, connections });

  test('touching rooms keep the wall between them (unless sharedWalls is false); a connection puts a door or an opening in it, on the grid', () => {
    // with shared walls off, rooms that touch run together
    const open = { ...sp([]), style: { ...sp([]).style, sharedWalls: false } };
    expect(D.layoutDungeon(open).partitions).toEqual([]);
    expect(D.renderDungeonSvg(open)).not.toContain('id="partitions"');
    const walled = sp([]), l = D.layoutDungeon(walled);
    // hall|a at x 12, a|b and a|c at x 17, b|c at y 5
    expect(l.partitions.map(p => p.map(v => Math.round(v * 100) / 100))).toEqual([[12, 2, 12, 8], [17, 2, 17, 5], [17, 5, 17, 8], [23, 5, 17, 5]].map(p => expect.arrayContaining(p)));
    const c = D.layoutDungeon(sp([{ a: 'hall', b: 'a' }, { a: 'b', b: 'c', kind: 'open', width: 2 }, { a: 'a', b: 'b', kind: 'secret', at: [17, 3] }]));
    expect(c.connections.map(x => [x.kind, x.x, x.y, Math.round(x.angle) + 0])).toEqual([['door', 12, 5.5, 0], ['open', 20, 5, 90], ['secret', 17, 3, 0]]);
    expect(c.doors.filter(d => d.inner).map(d => d.kind)).toEqual(['door', 'secret']);
    // the openings are cut out of the shared walls: hall|a now runs 2..5 and 6..8
    expect(c.partitions.filter(p => p[0] === 12 && p[2] === 12).map(p => [Math.min(p[1]!, p[3]!), Math.max(p[1]!, p[3]!)]).sort()).toEqual([[2, 5], [6, 8]]);
    expect(D.renderDungeonSvg(walled)).toContain('<path id="partitions"');
    const off = sp([{ a: 'hall', b: 'a' }]);
    expect(D.layoutDungeon({ ...off, style: { ...off.style, sharedWalls: false } }).partitions).toEqual([]);   // turned off by hand
  });

  test('facts list the connections and count them as reaching a room; a connection without a shared wall is a warning', () => {
    const s = sp([{ a: 'hall', b: 'a' }, { a: 'a', b: 'far' }]), f = D.dungeonFacts(s);
    expect(f.rooms.find(r => r.id === 'hall')!.connections).toEqual([{ to: 'a', kind: 'door', at: [12, 5.5], connection: 0 }]);
    expect(f.unreached).toEqual(['b', 'c']);
    expect(D.lintDungeon(s).map(x => `${x.path} ${x.message}`)).toEqual([expect.stringMatching(/^connections\[1\] a and far share no wall/)]);
    expect(D.validateDungeon({ ...s, connections: [{ a: 'hall', b: 'hall' }, { a: 'x', b: 'a', kind: 'gate' as D.DoorKind }] })).toEqual([
      'connections[0]: a room cannot connect to itself', 'connections[1].a: no room "x"', 'connections[1].kind: open or one of door, secret, locked, portcullis, arch, double',
    ]);
  });

  test('removing a room removes its connections; fit moves a connection point', () => {
    const s = sp([{ a: 'hall', b: 'a', at: [12, 4] }, { a: 'b', b: 'c' }]);
    D.removeRoom(s, 'b');
    expect(s.connections).toEqual([{ a: 'hall', b: 'a', at: [12, 4] }]);
    expect(D.fitDungeon(s, 1).connections![0]!.at).toEqual([11, 3]);
  });
});

describe('blocks split into rooms', () => {
  const blockSpec = (b: Partial<D.Block> = {}, over: Partial<D.DungeonSpec> = {}) => D.parseDungeon({ ...D.newDungeon('b', { cols: 30, rows: 24 }), blocks: [{ id: 'w', shape: 'rect', x: 2, y: 2, w: 16, h: 12, split: { mode: 'bsp', min: 3, seed: 5 }, ...b }], ...over });

  test('bsp: rooms tile the block on whole cells, every room joined; the same seed gives the same rooms', () => {
    const s = D.applyBlock(blockSpec(), 'w').spec, rooms = s.rooms;
    expect(rooms.length).toBeGreaterThan(4);
    expect(rooms.every(r => r.origin === 'block:w' && r.shape === 'rect' && Number.isInteger(r.x) && Number.isInteger(r.w) && r.w >= 3 && r.h >= 3)).toBe(true);
    expect(rooms.reduce((n, r) => n + r.w * r.h, 0)).toBe(16 * 12);
    expect(D.dungeonFacts(s).unreached).toEqual([]);
    expect(D.lintDungeon(s)).toEqual([]);
    expect(D.applyBlock(blockSpec(), 'w').spec).toEqual(s);
    expect(D.applyBlock(blockSpec({ split: { mode: 'bsp', min: 3, seed: 6 } }), 'w').spec.rooms).not.toEqual(rooms);
  });

  test('grid, rows and cuts; a hexagon is cut to its outline, its small corners joined to their neighbours', () => {
    const grid = D.splitBlock({ id: 'g', shape: 'rect', x: 0, y: 0, w: 12, h: 8, split: { mode: 'grid', min: 4 } });
    expect(grid.rooms.map(r => [r.x, r.y, r.w, r.h])).toEqual([[0, 0, 4, 4], [4, 0, 4, 4], [8, 0, 4, 4], [0, 4, 4, 4], [4, 4, 4, 4], [8, 4, 4, 4]]);
    expect(D.splitBlock({ id: 'r', shape: 'rect', x: 0, y: 0, w: 12, h: 9, split: { mode: 'rows', min: 3 } }).rooms.map(r => [r.y, r.h])).toEqual([[0, 3], [3, 3], [6, 3]]);
    expect(D.splitBlock({ id: 'c', shape: 'rect', x: 0, y: 0, w: 10, h: 6, split: { mode: 'cuts', cuts: { x: [4] } } }).rooms.map(r => r.w)).toEqual([4, 6]);
    const hex = D.splitBlock({ id: 'h', shape: 'poly', points: D.hexPoints(0, 0, 16, 12), ...D.polyBox(D.hexPoints(0, 0, 16, 12)), split: { mode: 'grid', min: 4 } });
    expect(hex.rooms.some(r => r.shape === 'poly')).toBe(true);
    const area = hex.rooms.reduce((n, r) => n + D.geom.polygonArea(D.roomOutline(r)), 0);
    expect(area).toBeCloseTo(D.geom.polygonArea(D.hexPoints(0, 0, 16, 12)), 3);   // the corners joined their neighbours: the whole hexagon is floor
    expect(D.geom.polygonArea(D.clipToRect([0, 0, 4, 0, 4, 4, 0, 4], [2, 2, 6, 6]))).toBe(4);
    expect(D.clipToRect([0, 0, 4, 0, 4, 4, 0, 4], [5, 5, 6, 6])).toEqual([]);
  });

  test('splitting again replaces the rooms in place; hand rooms keep their order and number; corridors to lost rooms are dropped', () => {
    let s = blockSpec({}, { rooms: [{ id: 'hand', shape: 'rect', x: 22, y: 2, w: 4, h: 4 }] });
    s = D.applyBlock(s, 'w').spec;
    expect(s.rooms[0]!.id).toBe('hand');
    s.corridors.push({ from: { room: 'hand' }, to: { room: s.rooms[s.rooms.length - 1]!.id } });
    s.blocks![0]!.split = { mode: 'grid', min: 8 };
    const r = D.applyBlock(D.parseDungeon(s), 'w');
    expect(r.spec.rooms[0]!.id).toBe('hand');
    expect(r.spec.rooms.length).toBe(1 + 2);
    expect(r.spec.corridors).toEqual([]);
    expect(r.dropped).toEqual([expect.stringMatching(/^corridor hand → w-\d+: w-\d+ is gone/)]);
    D.removeBlock(r.spec, 'w');
    expect(r.spec).toMatchObject({ rooms: [{ id: 'hand' }], corridors: [] });
    expect(r.spec.blocks).toBeUndefined();
    expect(D.validateDungeon({ ...s, blocks: [{ id: 'x', shape: 'cave' as 'rect', x: 0, y: 0, w: 4, h: 4, split: { mode: 'cuts' } }] })).toEqual(['blocks[0].shape: one of rect, octagon, circle, poly', 'blocks[0].split.cuts: the x and/or y lines to cut at']);
  });
});

describe('dense and blocks generators', () => {
  const gen = (layout: D.GenLayout, seed: number, over: Partial<D.DungeonSpec['gen']> = {}) => D.generateDungeon(D.newDungeon('g', { cols: 44, rows: 30, seed, gen: { ...D.DEFAULTS.gen, rooms: 16, minSize: 3, maxSize: 7, layout, ...over } }));

  test('dense: rooms side by side, never over each other, every room reached through shared walls; the same seed, the same map', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const s = gen('dense', seed), f = D.dungeonFacts(s);
      expect(s.rooms.length, `seed ${seed}`).toBeGreaterThan(6);
      expect(f.overlaps).toEqual([]);
      expect(f.unreached).toEqual([]);
      expect(s.connections!.length).toBeGreaterThanOrEqual(s.rooms.length - 1);
      expect(D.lintDungeon(s).filter(x => x.severity === 'error')).toEqual([]);
      expect(D.layoutDungeon(s).partitions.length).toBeGreaterThan(0);
    }
    expect(gen('dense', 3)).toEqual(gen('dense', 3));
    const sparse = gen('dense', 3, { density: 0.15, rooms: 40 }), full = gen('dense', 3, { density: 0.6, rooms: 40 });
    expect(sparse.rooms.length).toBeLessThan(full.rooms.length);
  });

  test('blocks: a few blocks split into rooms, linked wall to wall; nothing runs through a room', () => {
    for (const seed of [1, 2, 3, 4, 5, 11]) {
      const s = gen('blocks', seed, { round: 0.4 }), f = D.dungeonFacts(s);
      expect(s.blocks!.length, `seed ${seed}`).toBeGreaterThan(1);
      expect(s.rooms.every(r => s.blocks!.some(b => r.origin === `block:${b.id}`))).toBe(true);
      expect(f.unreached).toEqual([]);
      expect(D.lintDungeon(s).filter(x => /runs through|crosses itself/.test(x.message))).toEqual([]);
    }
  });

  test('scatter clears connections and blocks; the layout and density are checked', () => {
    const s = D.generateDungeon({ ...gen('blocks', 2), gen: { ...D.DEFAULTS.gen } });
    expect(s.blocks).toBeUndefined();
    expect(s.connections).toBeUndefined();
    expect(D.validateDungeon({ ...s, gen: { ...s.gen, layout: 'maze' as D.GenLayout, density: 2 } })).toEqual(['gen.layout: scatter, dense, blocks', 'gen.density: above 0, at most 1']);
  });
});

describe('ports on the wall and doors along it (R9 D3)', () => {
  const L = [2, 2, 10, 2, 10, 4, 4, 4, 4, 10, 2, 10], ell: D.Room = { id: 'a', shape: 'poly', points: L, ...D.polyBox(L) };
  const far: D.Room = { id: 'c', shape: 'rect', x: 14, y: 8, w: 4, h: 4 };
  const s = (over: Partial<D.DungeonSpec>) => D.newDungeon('p', { cols: 24, rows: 16, rooms: [ell, far], ...over });

  test('a port on the far arm of an L: the corridor starts on that wall, no passage over rock, and the room is still the corridor\'s end', () => {
    const sp = s({ corridors: [{ from: { room: 'a', port: [4.3, 9.5] }, to: { room: 'c' }, doors: ['door', null] }] });
    const l = D.layoutDungeon(sp);
    expect(l.corridors[0]!.pts.slice(0, 2)).toEqual([4, 9.5]);   // moved onto the outline
    expect(l.corridors[0]!.ends[0]).toEqual({ x: 4, y: 9.5, angle: 0, along: 0 });
    expect(D.lintDungeon(sp)).toEqual([]);
    const f = D.dungeonFacts(sp);
    expect(f.rooms[0]!.doors).toEqual([{ kind: 'door', at: [4, 9.5], corridor: 0, to: 'c' }]);
    expect(f.doors[0]!.on).toBe('wall');
    expect(f.unreached).toEqual([]);
    // render --room still crops round the room and the start of its corridor
    const [x, y, w, h] = D.roomCrop(sp, ['a'], 2);
    expect(x + w).toBeGreaterThanOrEqual(6);
    expect([x, y, h]).toEqual([1.5, 1.5, 9]);
    expect(D.validateDungeon({ ...sp, corridors: [{ from: { room: 'a', port: [4, 9.5], side: 'e' }, to: { room: 'c' } }] })).toEqual(['corridors[0].from.port: a port or a side, not both']);
  });

  test('a door on a round wall is set along the wall, whatever angle the path meets it at', () => {
    const round: D.Room = { id: 'r', shape: 'circle', x: 2, y: 2, w: 8, h: 8 }, box: D.Room = { id: 'b', shape: 'rect', x: 16, y: 10, w: 4, h: 4 };
    // from an anchor off the centre (4, 7) to a bend east of the room: the path meets the wall at a slant, the door faces out along the radius
    const sp = D.newDungeon('o', { cols: 24, rows: 16, rooms: [{ ...round, anchor: [4, 7] }, box], corridors: [{ from: { room: 'r' }, to: { room: 'b' }, via: [12, 5, 12, 12] }] });
    const e = D.layoutDungeon(sp).corridors[0]!.ends[0]!, radial = (Math.atan2(e.y - 6, e.x - 6) * 180) / Math.PI;
    expect(Math.abs(e.angle - radial)).toBeLessThan(1e-6);
    expect(Math.abs(e.angle - (Math.atan2(-2, 8) * 180) / Math.PI)).toBeGreaterThan(1);   // not the path's own heading
    // a port on the round wall: the door faces out along the radius at the port
    const ported = D.layoutDungeon({ ...sp, corridors: [{ from: { room: 'r', port: [6 + 4 * Math.SQRT1_2, 6 + 4 * Math.SQRT1_2] }, to: { room: 'b' }, via: [12, 12] }] }).corridors[0]!.ends[0]!;
    expect(Math.round(ported.angle)).toBe(45);
    // a corridor that runs square into a straight wall keeps its heading exactly
    const square = D.layoutDungeon(D.newDungeon('q', { cols: 24, rows: 16, rooms: [{ id: 'a', shape: 'rect', x: 2, y: 2, w: 4, h: 4 }, box], corridors: [{ from: { room: 'a' }, to: { room: 'b' } }] }));
    expect(square.corridors[0]!.ends.map(x => x!.angle)).toEqual([0, -90]);
  });

  test('a room\'s anchor: where its {room} corridors start and its badge sits', () => {
    const sp = s({ rooms: [{ ...ell, anchor: [3, 9] }, far], corridors: [{ from: { room: 'a' }, to: { room: 'c' } }] });
    const l = D.layoutDungeon(sp);
    expect([l.rooms[0]!.cx, l.rooms[0]!.cy]).toEqual([3, 9]);
    expect(l.corridors[0]!.pts.slice(0, 2)).toEqual([3, 9.5]);   // the anchor's column, on the row the rooms share
    expect(D.lintDungeon(sp)).toEqual([]);
    expect(D.validateDungeon({ ...sp, rooms: [{ ...ell, anchor: [3] as unknown as [number, number] }, far] })).toEqual(['rooms[0].anchor: [x, y] in cells']);
  });
});

describe('room labels that move and are checked (R9 D4)', () => {
  const over = (a: { x: number; y: number; w: number; h: number }, b: typeof a) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  const boxes = (s: D.DungeonSpec) => D.roomLabelLayout(s, D.layoutDungeon(s)).map(r => [r.badge, r.name].filter(Boolean) as { x: number; y: number; w: number; h: number }[]);

  test('two adjacent 10 ft halls: the second hall\'s label moves along its hall, clear of the first\'s', () => {
    // at 10 ft a cell, each hall one cell wide and side by side: labels wider than a hall overlap at the anchors
    const halls: D.Room[] = [{ id: 'a', shape: 'rect', x: 2, y: 2, w: 1, h: 8, label: 'G.12 Hall', number: false }, { id: 'b', shape: 'rect', x: 3, y: 2, w: 1, h: 8, label: 'G.13 Hall', number: false }];
    const s = D.newDungeon('h', { cols: 8, rows: 12, scale: { perCell: 10, unit: 'ft' }, rooms: halls, corridors: [], connections: [{ a: 'a', b: 'b' }] });
    const [a, b] = boxes(s);
    expect(a!.some(p => b!.some(q => over(p, q)))).toBe(false);
    expect(D.lintDungeon(s).filter(f => f.id === 'label-overlap')).toEqual([]);
    // held at the anchor, they overlap, and check says so
    const held = { ...s, rooms: halls.map(r => ({ ...r, labelAt: 'c' as const })) };
    expect(D.lintDungeon(held).filter(f => f.id === 'label-overlap').map(f => f.path)).toEqual(['rooms[1]']);
  });

  test('a stair in a 10 x 20 ft room: the room\'s label moves off the stair to a wall of its own room', () => {
    const s = D.newDungeon('st', { cols: 10, rows: 10, rooms: [{ id: 'r', shape: 'rect', x: 3, y: 2, w: 2, h: 4, label: 'G.3', number: false }], corridors: [], overlay: { labels: [], symbols: [{ kind: 'stairs-down', x: 4, y: 4 }] } });
    const l = D.roomLabelLayout(s, D.layoutDungeon(s))[0];
    expect(l).toMatchObject({ placed: true, moved: true });
    expect(l!.name!.y).toBeGreaterThanOrEqual(2);
    expect(l!.name!.y + l!.name!.h).toBeLessThanOrEqual(6);
    expect(over(l!.name!, { x: 3.55, y: 3.55, w: 0.9, h: 0.9 })).toBe(false);
  });

  test('labelAt puts a label by a wall or at an offset, and it stays there; render --json lists a room label with no clear spot', () => {
    const s = D.newDungeon('la', { cols: 12, rows: 10, rooms: [{ id: 'r', shape: 'rect', x: 2, y: 2, w: 8, h: 6, label: 'Hall', labelAt: 's' }], corridors: [] });
    const r = D.roomLabelLayout(s, D.layoutDungeon(s))[0];
    expect(r!.y).toBeLessThan(8);
    expect(r!.name!.y + r!.name!.h).toBeCloseTo(8 - 0.2, 5);
    const moved = { ...s, rooms: [{ ...s.rooms[0]!, labelAt: [1, -2] as [number, number] }] }, off = D.roomLabelLayout(moved, D.layoutDungeon(moved))[0];
    expect([off!.x, off!.y]).toEqual([7, 3]);
    expect(D.validateDungeon({ ...s, rooms: [{ ...s.rooms[0], labelAt: 'x' as 'n' }] })).toEqual(['rooms[0].labelAt: n, s, w, e, c or [dx, dy] cells from the anchor']);
  });
});

describe('smaller drawing options (R9 D7)', () => {
  const room = (over: Partial<D.Room> = {}): D.Room => ({ id: 'r', shape: 'rect', x: 2, y: 2, w: 6, h: 4, label: 'G.3', ...over });
  const one = (over: Partial<D.DungeonSpec> = {}) => D.newDungeon('o', { cols: 12, rows: 10, rooms: [room()], corridors: [], ...over });

  test('a room\'s exit: the mark by its wall, turned toward it, and its note; facts list it; check holds it to the sheet', () => {
    const s = one({ rooms: [room({ exits: [{ kind: 'stairs-up', side: 'n', text: 'Up to F.2' }, { kind: 'arrow', at: [7, 5], text: 'To G.9' }] })] });
    const m = D.fileMarks(s, D.layoutDungeon(s));
    expect(m.symbols.map(x => x.mark)).toEqual([{ kind: 'stairs-up', x: 5, y: 2.9, angle: -90 }, { kind: 'arrow', x: 7, y: 5, angle: -90 }]);
    expect(m.labels.map(x => [x.mark.text, x.mark.y, x.source])).toEqual([['Up to F.2', 4, 'rooms[0].exits[0]'], ['To G.9', 6.1, 'rooms[0].exits[1]']]);
    expect(D.dungeonFacts(s).rooms[0]!.exits).toEqual([{ kind: 'stairs-up', at: [5, 2.9], text: 'Up to F.2' }, { kind: 'arrow', at: [7, 5], text: 'To G.9' }]);
    const svg = D.renderDungeonSvg(s);
    expect(svg).toContain('Up to F.2');
    expect(svg.match(/<g id="symbols">/g)).toHaveLength(1);
    expect(D.validateDungeon({ ...s, rooms: [room({ exits: [{ kind: 'ladder' as 'arrow' }] })] })).toEqual(['rooms[0].exits[0].kind: stairs-up, stairs-down, shaft-up, shaft-down, arrow', 'rooms[0].exits[0]: a side or a point (at)']);
    expect(D.lintDungeon({ ...s, rooms: [room({ exits: [{ kind: 'arrow', at: [40, 5] }] })] }).map(f => `${f.id} ${f.path}`)).toContain('off-sheet rooms[0].exits[0]');
  });

  test('rock: solid in a colour, or none; the walls between floors have a weight of their own', () => {
    const s = one({ style: { ...D.DEFAULTS.style, rock: 'solid', rockColor: '#a0a0a0', partition: 2.5 }, rooms: [room(), room({ id: 'b', x: 8, label: 'G.4' })] });
    const svg = D.renderDungeonSvg(s);
    expect(svg).toMatch(/<g id="rock"><rect width="480" height="400" fill="#a0a0a0"\/>/);
    expect(svg).not.toContain('url(#hatch)');
    expect(svg).toMatch(/id="partitions"[^>]*stroke-width="15\.4"/);   // 0.14 x 40 x 2.5 x 1.1
    expect(D.renderDungeonSvg({ ...s, style: { ...s.style, rock: 'none' } })).not.toContain('<g id="rock">');
    expect(D.validateDungeon({ ...s, style: { ...s.style, rock: 'stone' as 'solid', rockColor: 'grey', partition: 9 } })).toEqual(['style.rock: hatch, solid, none, water', 'style.rockColor: a colour #rrggbb', 'style.partition: 0.2..4']);
  });

  test('a corridor\'s span in the scale unit; a hexagon flat or pointy; an octagon\'s cut as a share of its side', () => {
    const spanned = one({ rooms: [room(), room({ id: 'b', x: 2, y: 8, h: 2 })], rows: 12, corridors: [{ from: { room: 'r' }, to: { room: 'b' }, span: 10 }] });
    expect(D.layoutDungeon(spanned).corridors[0]!.width).toBe(2);
    expect(D.validateDungeon({ ...spanned, corridors: [{ from: { room: 'r' }, to: { room: 'b' }, span: 10, width: 1 }] })).toEqual(['corridors[0].span: a span or a width, not both']);
    expect(D.roomOutline(room({ shape: 'hexagon', x: 0, y: 0, w: 8, h: 4 }))).toEqual([2, 0, 6, 0, 8, 2, 6, 4, 2, 4, 0, 2]);
    expect(D.roomOutline(room({ shape: 'hexagon', orient: 'pointy', x: 0, y: 0, w: 4, h: 8 }))).toEqual([2, 0, 4, 2, 4, 6, 2, 8, 0, 6, 0, 2]);
    // a cut of 1/(2 + √2) of the side makes a regular octagon, at any size and any cell
    const c = 1 / (2 + Math.SQRT2), oct = D.roomOutline(room({ shape: 'octagon', x: 0, y: 0, w: 7, h: 7, cut: c }));
    const sides = oct.map((_, i) => i % 2 ? 0 : Math.hypot(oct[(i + 2) % 16]! - oct[i]!, oct[(i + 3) % 16]! - oct[i + 1]!)).filter((_, i) => i % 2 === 0);
    for (const s of sides) expect(s).toBeCloseTo(sides[0]!, 9);
    expect(D.validateDungeon({ ...spanned, rooms: [room({ shape: 'octagon', cut: 0.6 }), room({ id: 'b', shape: 'hexagon', orient: 'up' as 'flat' })] })).toEqual(expect.arrayContaining(['rooms[0].cut: a share of the shorter side, above 0 and below 0.5', 'rooms[1].orient: flat or pointy']));
  });

  test('bounds and areas: rock and grid inside the level, its edge drawn; a void and rock inside; check keeps floor off them', () => {
    const s = one({
      style: { ...D.DEFAULTS.style, hatch: 'full' }, bounds: [1, 1, 11, 1, 11, 9, 1, 9],
      areas: [{ points: [9, 6, 11, 6, 11, 9, 9, 9], kind: 'void', label: 'Shaft' }, { points: [3, 3, 5, 3, 5, 5, 3, 5], kind: 'rock' }],
    });
    const svg = D.renderDungeonSvg(s);
    expect(svg).toContain('<clipPath id="bounds-clip">');
    expect(svg).toContain('<path id="bounds"');
    expect(svg).toContain('stroke-dasharray');
    expect(svg).toContain('Shaft');
    expect(D.lintDungeon(s).map(f => `${f.id} ${f.path}`)).toEqual(['in-keep-out rooms[0]']);
    expect(D.lintDungeon({ ...s, areas: [], bounds: [4, 1, 11, 1, 11, 9, 4, 9] }).map(f => f.id)).toEqual(['outside-bounds']);
    expect(D.validateDungeon({ ...s, bounds: [1, 1], areas: [{ points: [1, 1, 2, 2, 3, 1], kind: 'lava' as 'rock' }] })).toEqual(['bounds: at least 3 x,y pairs (cells)', 'areas[0].kind: rock or void']);
  });
});

describe('the maze router and the layout from a graph (R9 D6)', () => {
  const rect = (id: string, x: number, y: number, w: number, h: number): D.Room => ({ id, shape: 'rect', x, y, w, h });

  test('a maze corridor goes round the room in the way on its lattice, with doors on the walls, and check finds nothing', () => {
    const s = D.newDungeon('m', { cols: 40, rows: 24, rooms: [rect('a', 2, 8, 6, 6), rect('m', 14, 6, 8, 10), rect('b', 28, 8, 6, 6)], corridors: [{ from: { room: 'a' }, to: { room: 'b' }, route: 'maze', width: 2, doors: ['door', 'door'] }] });
    const l = D.layoutDungeon(s), pts = l.corridors[0]!.pts;
    expect(l.corridors[0]!.unrouted).toBeUndefined();
    for (let i = 2; i < pts.length; i += 2) expect(pts[i] === pts[i - 2] || pts[i + 1] === pts[i - 1]).toBe(true);   // on the lattice
    expect(D.lintDungeon(s)).toEqual([]);
    expect(D.dungeonFacts(s).doors.map(d => d.on)).toEqual(['wall', 'wall']);
  });

  test('maze corridors from one room may join; they keep off an unrelated corridor, the bounds and a keep-out area', () => {
    const rooms = [rect('a', 4, 4, 6, 6), rect('b', 30, 4, 6, 6), rect('c', 30, 24, 6, 6), rect('d', 4, 24, 6, 6)];
    const s = D.newDungeon('j', {
      cols: 42, rows: 34, rooms, bounds: [2, 2, 40, 2, 40, 32, 2, 32], areas: [{ points: [14, 12, 26, 12, 26, 20, 14, 20], kind: 'void', label: 'Pit' }],
      corridors: [{ from: { room: 'a' }, to: { room: 'b' }, route: 'maze', width: 2 }, { from: { room: 'a' }, to: { room: 'c' }, route: 'maze', width: 2 }, { from: { room: 'd' }, to: { room: 'c' }, width: 2 }],
    });
    expect(D.layoutDungeon(s).corridors.map(c => c.unrouted ?? false)).toEqual([false, false, false]);
    // the two from a share their first run: allowed, and reported as passages that read as one
    expect(D.lintDungeon(s).map(f => f.id)).toEqual(['passages-tangle']);
    // rooms that touch get no maze corridor: a connection joins them
    const touching = D.newDungeon('t', { cols: 20, rows: 12, rooms: [rect('a', 2, 2, 6, 6), rect('b', 8, 2, 6, 6)], corridors: [{ from: { room: 'a' }, to: { room: 'b' }, route: 'maze', width: 2 }] });
    expect(D.lintDungeon(touching).map(f => f.id)).toContain('maze-no-route');
  });

  test('a graph laid out: every way a door through a shared wall or a routed passage, inside the footprint, the same for the same seed', () => {
    const g: D.Graph = {
      id: 'g', width: 2, seed: 3, tries: 2, footprint: 30, passages: 0.4,
      rooms: [{ id: 'X.1', w: 6, h: 4 }, { id: 'X.2', w: 4, h: 4 }, { id: 'X.3', w: 8, h: 6, shape: 'round' }, { id: 'X.4', w: 4, h: 8, turns: true }, { id: 'X.5', w: 6, h: 6, shape: 'octagon' }],
      ways: [{ a: 'X.1', b: 'X.2', doors: ['door', null] }, { a: 'X.2', b: 'X.3' }, { a: 'X.3', b: 'X.4', doors: ['secret', null] }, { a: 'X.4', b: 'X.5' }, { a: 'X.5', b: 'X.1', bearing: 90 }],
    };
    const { spec, report } = D.layoutGraph(g);
    expect(report.left).toEqual([]);
    expect(spec.connections!.length + spec.corridors.length).toBe(5);
    const f = D.dungeonFacts(spec);
    expect(f.unreached).toEqual([]);
    expect(f.overlaps).toEqual([]);
    expect(D.lintDungeon(spec).filter(x => x.severity === 'error')).toEqual([]);
    expect(D.lintDungeon(spec).map(x => x.id).filter(id => ['door-off-wall', 'through-room', 'outside-bounds', 'corridors-cross', 'way-no-passage'].includes(id))).toEqual([]);
    expect(spec.rooms.find(r => r.id === 'X-5')).toMatchObject({ shape: 'octagon', cut: 1 / (2 + Math.SQRT2) });
    expect(JSON.stringify(D.layoutGraph(g).spec)).toBe(JSON.stringify(spec));
    expect(D.validateGraph({ ...g, rooms: [...g.rooms, { id: 'X.1', w: 0, h: 2 }], ways: [{ a: 'X.1', b: 'nope' }] })).toEqual(['rooms[5].id: X.1 is used twice', 'rooms[5].w: cells, above 0', 'ways[0].b: no room "nope"']);
  }, 60_000);
});
