// Turned grids (#104, from setting_builder): squares that turn with a group of rooms set at an angle.
import { describe, expect, test } from 'vitest';
import * as D from './index.ts';

const ANGLE = 30, A = (ANGLE * Math.PI) / 180, AT: [number, number] = [14, 4];
/** A point `u` cells along and `v` across the turned group. */
const at = (u: number, v: number): [number, number] => [AT[0] + u * Math.cos(A) - v * Math.sin(A), AT[1] + u * Math.sin(A) + v * Math.cos(A)];
/** A rectangle of the turned group as a poly room. */
const turned = (id: string, u: number, v: number, w: number, h: number): D.Room => {
  const points = [at(u, v), at(u + w, v), at(u + w, v + h), at(u, v + h)].flat(), xs = points.filter((_, i) => i % 2 === 0), ys = points.filter((_, i) => i % 2);
  return { id, shape: 'poly', points, x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
};
const make = (over: Partial<D.DungeonSpec> = {}) => D.parseDungeon({
  ...D.newDungeon('t', { cols: 34, rows: 26, numbers: false }),
  rooms: [{ id: 'a', shape: 'rect', x: 2, y: 2, w: 6, h: 6 }, turned('g1', 0, 0, 6, 4), turned('g2', 10, 0, 4, 6)],
  corridors: [
    { from: { room: 'g1', port: at(6, 1) }, to: { room: 'g2', port: at(10, 1) }, width: 2 },
    { from: { room: 'a', side: 's' }, to: { room: 'g1' }, width: 2 },
  ],
  grids: [{ rooms: ['g1', 'g2'], angle: ANGLE }], ...over,
});
const group = (svg: string, id: string) => { const i = svg.indexOf(`<g id="${id}"`); return i < 0 ? '' : svg.slice(i, svg.indexOf('</g>', i)); };

describe('#104 a grid that turns with a group of rooms', () => {
  test('its lines run along the rooms\' walls, on whole squares from their corner', () => {
    const s = make(), [g] = D.turnedGrids(s, D.layoutDungeon(s)), lines = g!.lines(2);
    for (const [x0, y0, x1, y1] of lines) {
      const turn = ((Math.atan2(y1 - y0, x1 - x0) * 180) / Math.PI + 360) % 90;
      expect(turn).toBeCloseTo(ANGLE, 6);
    }
    // every wall of both rooms (all an even number of cells from the corner) lies on a line
    for (const [u, v] of [[0, 0], [6, 4], [10, 0], [14, 6]]) {
      const [x, y] = at(u!, v!), on = lines.filter(([x0, y0, x1, y1]) => D.geom.segmentDistance(x, y, [x0, y0], [x1, y1]) < 1e-6);
      expect(on).toHaveLength(2);
    }
  });
  test('it covers its rooms and the corridor between them, not a corridor that leaves the group', () => {
    const s = make(), l = D.layoutDungeon(s), [g] = D.turnedGrids(s, l), on = (x: number, y: number) => g!.floor.some(p => D.inPolygon(p, x, y));
    expect([at(3, 2), at(12, 3), at(8, 1)].map(p => on(...p))).toEqual([true, true, true]);
    expect(on(5, 9)).toBe(false);
    expect(on(4, 4)).toBe(false);
  });
  test('a render draws it apart from the level\'s grid, which leaves those rooms out', () => {
    const s = make(), svg = D.renderDungeonSvg(s), plain = D.renderDungeonSvg(make({ grids: undefined } as object));
    expect(group(svg, 'grid-turned-0')).toContain('mask="url(#turned-mask-0)"');
    // the level's own lines, and north, are unchanged
    expect(group(svg, 'grid')).toBe(group(plain, 'grid'));
    expect(group(svg, 'compass')).toBe(group(plain, 'compass'));
    expect(svg).toMatch(/<mask id="floor-mask"[^>]*>.*?fill="#000000".*?<\/mask>/);
    expect(plain).not.toContain('grid-turned');
    // a grid over the rock too still leaves the group's floor to the turned one
    expect(D.renderDungeonSvg(make({ grid: { ...s.grid, clip: 'all' } }))).toMatch(/<mask id="floor-mask"[^>]*><rect[^>]*fill="#ffffff"\/><path[^>]*fill="#000000"/);
    expect(D.renderDungeonSvg(make({ grid: { ...s.grid, show: false } }))).not.toContain('grid-turned');
  });
  test('a file states it plainly: known rooms, one grid a room, an angle', () => {
    const bad = (grids: unknown) => { try { make({ grids: grids as D.TurnedGrid[] }); return ''; } catch (e) { return String(e); } };
    expect(bad([{ rooms: ['zz'], angle: 10 }])).toContain('grids[0].rooms: no room "zz"');
    expect(bad([{ rooms: ['g1'], angle: 10 }, { rooms: ['g1'], angle: 20 }])).toContain('grids[1].rooms: g1 has a turned grid already');
    expect(bad([{ rooms: ['g1'] }])).toContain('grids[0].angle');
    expect(bad([{ rooms: [], angle: 1 }])).toContain('grids[0].rooms: room ids');
  });
  test('it follows its rooms: moved by fit, dropped with them', () => {
    const s = make({ grids: [{ rooms: ['g1', 'g2'], angle: ANGLE, at: AT }] }), f = D.fitDungeon(s, 5), g = f.rooms.find(r => r.id === 'g1')!;
    expect(f.grids![0]!.at![0] - g.x).toBeCloseTo(AT[0] - s.rooms[1]!.x, 9);
    D.removeRoom(s, 'g1');
    expect(s.grids).toEqual([{ rooms: ['g2'], angle: ANGLE, at: AT }]);
    D.removeRoom(s, 'g2');
    expect(s.grids).toBeUndefined();
    expect(D.generateDungeon(make()).grids).toBeUndefined();
  });
});
