import { describe, expect, it } from 'vitest';
import { Quaternion, Vector2, Vector3 } from 'three';
import { createData, defineComponent, defineKind, defineResource, kebab, loadData, saveData, t } from './schema.ts';

const Everything = defineComponent('Everything', {
  num: t.num(1.5),
  int: t.int(3),
  bool: t.bool(true),
  str: t.str('door'),
  one: t.oneOf('open', 'shut'),
  angle: t.angle(Math.PI / 2),
  color: t.color('#ff8000'),
  v2: t.vec2(1, 2),
  v3: t.vec3(1, 2, 3),
  rot: t.rot(0, Math.PI / 2, 0),
  who: t.entity(),
  cue: t.ref('cue', 'grunt'),
  tags: t.list(t.str(), { value: ['a', 'b'] }),
  slots: t.list(t.struct({ name: t.str(), at: t.vec3() }), { each: 'slot' }),
  inner: t.struct({ hp: t.num(10), pos: t.vec2(4, 5) }),
  maybe: t.maybe(t.vec3()),
  maybeSet: t.maybe(t.num(), 7),
});

describe('value types', () => {
  it('give defaults of the right shape, in memory units', () => {
    const d = Everything.create();
    expect(d.num).toBe(1.5);
    expect(d.int).toBe(3);
    expect(d.bool).toBe(true);
    expect(d.one).toBe('open');
    expect(d.color).toBe(0xff8000);
    expect(d.v3).toBeInstanceOf(Vector3);
    expect(d.v2).toBeInstanceOf(Vector2);
    expect(d.rot).toBeInstanceOf(Quaternion);
    expect(d.rot.y).toBeCloseTo(Math.SQRT1_2);
    expect(d.who).toBe(0);
    expect(d.cue).toBe('grunt');
    expect(d.tags).toEqual(['a', 'b']);
    expect(d.inner.pos.x).toBe(4);
    expect(d.maybe).toBeNull();
    expect(d.maybeSet).toBe(7);
  });

  it('each round-trip through a save, and loaded vectors and lists are new objects (7.1 test 1)', () => {
    const d = Everything.create();
    d.slots.push({ name: 'hand', at: new Vector3(1, 2, 3) });
    d.maybe = new Vector3(9, 8, 7);
    const json = JSON.parse(JSON.stringify(saveData(Everything.schema, d, 'x')));
    const back = loadData(Everything.schema, json, 'x');
    expect(back).toEqual(d);
    expect(back.v3).not.toBe(d.v3);
    expect(back.tags).not.toBe(d.tags);
    expect(back.slots[0]!.at).not.toBe(d.slots[0]!.at);
    expect(back.inner).not.toBe(d.inner);
  });

  it('never share default objects between two creations', () => {
    const a = Everything.create();
    const b = Everything.create();
    a.v3.x = 99;
    a.tags.push('c');
    a.inner.pos.y = 50;
    expect(b.v3.x).toBe(1);
    expect(b.tags).toEqual(['a', 'b']);
    expect(b.inner.pos.y).toBe(5);
  });

  it('copy overrides rather than keep them', () => {
    const v = new Vector3(5, 5, 5);
    const d = Everything.create({ v3: v });
    expect(d.v3).toEqual(v);
    expect(d.v3).not.toBe(v);
  });

  it('save NaN as an error naming the component and field (7.1 test 12)', () => {
    const d = Everything.create();
    d.num = Number.NaN;
    expect(() => saveData(Everything.schema, d, 'entity 5 Everything')).toThrow(/entity 5 Everything\.num/);
    const e = Everything.create();
    e.v3.y = Infinity;
    expect(() => saveData(Everything.schema, e, 'entity 5 Everything')).toThrow(/Everything\.v3\.y/);
  });

  it('save negative zero as zero, and reject a fractional whole number', () => {
    const d = Everything.create({ num: -0 });
    expect(Object.is(saveData(Everything.schema, d, 'x').num, 0)).toBe(true);
    expect(() => saveData(Everything.schema, Everything.create({ int: 1.5 }), 'x')).toThrow(/whole number/);
  });

  it('fill a field missing from a save with its default', () => {
    expect(loadData(Everything.schema, {}, 'x')).toEqual(Everything.create());
  });
});

describe('field kinds', () => {
  it('make entity fields state and other fields config unless marked', () => {
    const s = { a: t.num(), b: t.num().state(), c: t.entity() };
    expect(s.a.isState).toBe(false);
    expect(s.b.isState).toBe(true);
    expect(s.c.isState).toBe(true);
  });

  it('check that args name fields', () => {
    expect(() => defineComponent('Team', { id: t.str() }, { args: ['name'] })).toThrow(/args names "name"/);
    expect(() => defineKind('cue', { bus: t.str() }, { args: ['nope'] })).toThrow(/kind cue/);
  });

  it('build resources from a schema or a function', () => {
    const Score = defineResource('Score', { kills: t.int(0).state() });
    expect(Score.create()).toEqual({ kills: 0 });
    expect(Score.schema).toBeDefined();
    const Cache = defineResource('Cache', () => new Map<string, number>());
    expect(Cache.create()).toBeInstanceOf(Map);
    expect(Cache.schema).toBeUndefined();
  });

  it('name KDL nodes and properties in kebab case', () => {
    expect(kebab('CharacterBody')).toBe('character-body');
    expect(kebab('stepHeight')).toBe('step-height');
    expect(kebab('Health')).toBe('health');
    expect(kebab('HUDLayer')).toBe('hud-layer');
  });

  it('reject a colour that is not #rrggbb', () => {
    expect(() => t.color('red')).toThrow(/#rrggbb/);
    expect(createData({ c: t.color(0x123456) }).c).toBe(0x123456);
  });
});
