import { describe, expect, it } from 'vitest';
import { Quaternion, Euler } from 'three';
import { compileContent } from './compile.ts';
import { gameLayer, standIns } from './fixtures.ts';
import { editDistance, nearest } from './errors.ts';

/** Compiles one prefab body and returns its components as partial JSON. */
function decode(body: string, extra = ''): Record<string, unknown> {
  const result = compileContent(gameLayer({ 'p.kdl': `prefab "p" {\n${body}\n}\n${extra}` }), [standIns]);
  expect(result.errors.map((e) => `${e.line}:${e.column} ${e.code} ${e.message}`)).toEqual([]);
  return (result.content!.kinds['prefab']!['p'] as { components: Record<string, unknown> }).components;
}

describe('the rules of data contract 5.2 (test 2)', () => {
  it('rule 1: one value is a property', () => {
    expect(decode('health hp=60 max=60')['Health']).toEqual({ hp: 60, max: 60 });
  });

  it('rule 2: more than one value is a child node named after the field', () => {
    const tr = decode('transform {\n position 1 0 3\n rotation 0 90 0\n}')['Transform'] as Record<string, number[]>;
    expect(tr['position']).toEqual([1, 0, 3]);
    const q = new Quaternion().setFromEuler(new Euler(0, Math.PI / 2, 0, 'YXZ'));
    expect(tr['rotation']![1]).toBeCloseTo(q.y);
    expect(tr['rotation']![3]).toBeCloseTo(q.w);
  });

  it('rule 3: fields in args may be arguments; a list last in args takes the rest', () => {
    const c = decode('team "wardens"\ntags "guard" "night"');
    expect(c['Team']).toEqual({ id: 'wardens' });
    expect(c['Tags']).toEqual({ list: ['guard', 'night'] });
  });

  it('rule 4: a list of structs is one child node per item, named by `each`', () => {
    expect(decode('loadout {\n slot "hand" item="keys"\n slot "belt" item="lamp" count=2\n}')['Loadout']).toEqual({
      slots: [{ place: 'hand', item: 'keys' }, { place: 'belt', item: 'lamp', count: 2 }],
    });
  });

  it('rule 5: an entity field is a name, kept until the entity is created', () => {
    expect(decode('follow target="leader" distance=3')['Follow']).toEqual({ target: 'leader', distance: 3 });
  });

  it('rule 6: a content reference is an id that must exist', () => {
    expect(decode('sound-on "damaged" cue="grunt"', 'cue "grunt"\n')['SoundOn']).toEqual({ event: 'damaged', cue: 'grunt' });
  });

  it('rule 7: a missing field is left out, so it takes its default', () => {
    expect(decode('health max=5')['Health']).toEqual({ max: 5 });
  });

  it('rule 8: nothing is converted', () => {
    const r = compileContent(gameLayer({ 'p.kdl': 'prefab "p" {\n  health hp="60"\n  door open=1\n}' }), [standIns]);
    expect(r.errors.map((e) => e.code)).toEqual(['E-TYPE', 'E-TYPE']);
  });

  it('rule 9: a node may appear once in a body', () => {
    const r = compileContent(gameLayer({ 'p.kdl': 'prefab "p" {\n  regen\n  regen rate=2\n}' }), [standIns]);
    expect(r.errors.map((e) => e.code)).toEqual(['E-DUPLICATE']);
  });

  it('reads angles in degrees, colours, optional values and vectors in a struct-less component', () => {
    const look = decode('look tint="#ff8000" turn=180 label=#null {\n size 2 3\n offset 0 1 0\n}')['Look'];
    expect(look).toEqual({ tint: 0xff8000, turn: Math.PI, label: null, size: [2, 3], offset: [0, 1, 0] });
  });
});

describe('suggestions', () => {
  it('finds the nearest known name within three edits', () => {
    expect(editDistance('kitten', 'sitting')).toBe(3);
    expect(nearest('hp-max', ['hp', 'max'])).toBe('max');
    expect(nearest('zzzzzz', ['hp', 'max'])).toBeUndefined();
  });
});
