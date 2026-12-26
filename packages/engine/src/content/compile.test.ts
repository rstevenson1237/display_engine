import { describe, expect, it } from 'vitest';
import { compileContent, contentJson, contentTs, plural } from './compile.ts';
import { formatError, type ErrorCode } from './errors.ts';
import { APPENDIX_B, gameLayer, standIns } from './fixtures.ts';
import { type CompiledContent } from './kinds.ts';
import { loadContent } from './plugin.ts';

describe('compileContent', () => {
  it('checks and compiles the five files of Appendix B (test 1)', () => {
    const result = compileContent([{ name: 'game', files: APPENDIX_B }], [standIns]);
    expect(result.errors.map(formatError)).toEqual([]);
    const c = result.content!;
    expect(c.format).toBe(1);
    expect(c.hash).toMatch(/^[0-9a-f]{16}$/);
    const warden = c.kinds['prefab']!['warden'] as { components: Record<string, unknown> };
    expect(warden.components['Health']).toEqual({ hp: 60, max: 60 });
    expect(warden.components['ArtModel']).toEqual({ model: 'warden', bake: 'load', vary: true, params: [{ name: 'height', value: 1.7 }] });
    expect(warden.components['SoundOn']).toEqual({ event: 'damaged', cue: 'grunt' });
    const level = c.kinds['level']!['crypt-1'] as { blocks: Record<string, unknown>; generate: unknown[]; rules: { actions: unknown[] }[] };
    expect(level.blocks['environment']).toEqual({
      fog: { color: 0x06070c, near: 2.5, far: 9 }, ambient: { color: 0x8090b0, intensity: 0.35 },
    });
    expect(level.generate).toEqual([{ generator: 'dungeon', settings: { seed: 42, rooms: 8, theme: 'crypt' } }]);
    expect(level.rules[0]!.actions).toHaveLength(3);
    expect(c.kinds['cue']!['grunt']).toMatchObject({ bus: 'effects', spatial: true, synth: { wave: 'noise', slide: -60 } });
    expect(c.kinds['axis2']!['move']).toEqual({ keys: ['KeyW', 'KeyS', 'KeyA', 'KeyD'], pad: ['LeftStick'] });
    expect(c.text['en']!['vault-alarm']).toBe('The vault is open. Something heard it.');
  });

  it('gives the same hash for the same content', () => {
    const a = compileContent([{ name: 'game', files: APPENDIX_B }], [standIns]).content!;
    const b = compileContent([{ name: 'game', files: [...APPENDIX_B].reverse() }], [standIns]).content!;
    expect(a.hash).toBe(b.hash);
  });

  it('leaves the hash out of content.gen.json, and loading works out the same one (issue 43)', () => {
    const c = compileContent([{ name: 'game', files: APPENDIX_B }], [standIns]).content!;
    const saved = JSON.parse(contentJson(c)) as CompiledContent;
    expect(saved).not.toHaveProperty('hash');
    expect(loadContent(saved).hash).toBe(c.hash);
    const other = structuredClone(saved);
    other.text['en']!['vault-alarm'] = 'Changed.';
    expect(loadContent(other).hash).not.toBe(c.hash);
  });

  it('reads only the kinds that it is asked for, and lets their references to others be (E27)', () => {
    const files = [{ path: 'a.kdl', text: 'prefab "a" {\n    no-such-component\n}\ncue "bell" bus="effects"\n' }];
    const result = compileContent([{ name: 'game', files }], [standIns], { only: new Set(['cue']) });
    expect(result.errors).toEqual([]);
    expect(Object.keys(result.content!.kinds['cue']!)).toEqual(['bell']);
    expect(compileContent([{ name: 'game', files }], [standIns]).errors).not.toEqual([]);
  });

  it('writes typed ids per kind', () => {
    const ts = contentTs(compileContent([{ name: 'game', files: APPENDIX_B }], [standIns]).content!);
    expect(ts).toContain('export const Prefabs = {\n  "warden": "warden",\n} as const;');
    expect(ts).toContain('export type LevelId = keyof typeof Levels;');
    expect(ts).toContain('"vault-alarm": "vault-alarm"');
  });

  it('names each kind\'s ids with an English plural (E6)', () => {
    expect(['Prefab', 'Axis', 'Axis2', 'Quality', 'CameraSettings', 'Key', 'Text'].map(plural))
      .toEqual(['Prefabs', 'Axes', 'Axis2s', 'Qualities', 'CameraSettings', 'Keys', 'Texts']);
  });
});

/** A broken file, the error it must raise, and where. Line and column count from 1. */
interface Broken { name: string; text: string; code: ErrorCode; line: number; column: number; says?: string }

const BROKEN: Broken[] = [
  { name: 'not KDL', text: 'prefab "a" {\n  health hp=60\n', code: 'E-SYNTAX', line: 3, column: 1 },
  { name: 'bad keyword', text: 'prefab "a" {\n  team #maybe\n}\n', code: 'E-SYNTAX', line: 2, column: 8 },
  { name: 'unknown kind', text: 'prefib "a" {}\n', code: 'E-UNKNOWN-KIND', line: 1, column: 1, says: 'Did you mean "prefab"?' },
  { name: 'unknown node in prefab', text: 'prefab "a" {\n  helth hp=1\n}\n', code: 'E-UNKNOWN-NODE', line: 2, column: 3, says: 'Did you mean "health"?' },
  { name: 'unknown node in level', text: 'level "l" {\n  enviroment {}\n}\n', code: 'E-UNKNOWN-NODE', line: 2, column: 3, says: 'Did you mean "environment"?' },
  { name: 'unknown property', text: 'prefab "a" {\n   health hp-max=3\n}\n', code: 'E-UNKNOWN-PROP', line: 2, column: 11, says: 'Known: hp, max.' },
  { name: 'unknown child field', text: 'cue "c" {\n  synht wave="sine"\n}\n', code: 'E-UNKNOWN-FIELD', line: 2, column: 3, says: 'Did you mean "synth"?' },
  { name: 'text for a number', text: 'prefab "a" {\n  health hp="lots"\n}\n', code: 'E-TYPE', line: 2, column: 13, says: 'must be a number' },
  { name: 'fraction for a whole number', text: 'level "l" {\n  generate "dungeon" rooms=1.5\n}\n', code: 'E-TYPE', line: 2, column: 28 },
  { name: 'value not in the set', text: 'cue "c" bus="efects"\n', code: 'E-TYPE', line: 1, column: 13, says: 'Did you mean "effects"?' },
  { name: 'bad colour', text: 'prefab "a" {\n  look tint="red"\n}\n', code: 'E-TYPE', line: 2, column: 13 },
  { name: 'vector too short', text: 'level "l" {\n  spawn "a" {\n    at 1 2\n  }\n}\nprefab "a" {}\n', code: 'E-ARITY', line: 3, column: 5 },
  { name: 'vector in a child node too long', text: 'prefab "a" {\n  look {\n    size 1 2 3\n  }\n}\n', code: 'E-ARITY', line: 3, column: 14 },
  { name: 'extra argument', text: 'prefab "a" {\n  team "x" "y"\n}\n', code: 'E-EXTRA-ARG', line: 2, column: 12 },
  { name: 'vector as a property', text: 'prefab "a" {\n  look size=2\n}\n', code: 'E-NOT-PROP', line: 2, column: 8 },
  { name: 'same id twice in a layer', text: 'cue "c"\ncue "c"\n', code: 'E-DUPLICATE', line: 2, column: 1 },
  { name: 'same node twice in a body', text: 'prefab "a" {\n  health\n  health\n}\n', code: 'E-DUPLICATE', line: 3, column: 3 },
  { name: 'bad id', text: 'prefab "Big_Rat" {}\n', code: 'E-ID', line: 1, column: 8, says: 'Try "big-rat"' },
  { name: 'missing content reference', text: 'prefab "a" {\n  sound-on "hit" cue="grnt"\n}\ncue "grunt"\n', code: 'E-MISSING-REF', line: 2, column: 22, says: 'Did you mean "grunt"?' },
  { name: 'use of a missing prefab', text: 'prefab "a" {\n  use "bse"\n}\nprefab "base" {}\n', code: 'E-MISSING-REF', line: 2, column: 7 },
  { name: 'missing text', text: 'level "l" {\n  on "boss-angry" {\n    show-text "nope"\n  }\n}\n', code: 'E-MISSING-REF', line: 3, column: 15 },
  { name: 'use cycle', text: 'prefab "a" {\n  use "b"\n}\nprefab "b" {\n  use "a"\n}\n', code: 'E-CYCLE', line: 5, column: 7, says: '"a" uses "b" uses "a"' },
  { name: 'unknown event', text: 'level "l" {\n  on "damagd" {}\n}\n', code: 'E-UNKNOWN-EVENT', line: 2, column: 6, says: 'Did you mean "damaged"?' },
  { name: 'unknown action', text: 'level "l" {\n  on "damaged" {\n    play-sond "x"\n  }\n}\n', code: 'E-UNKNOWN-ACTION', line: 3, column: 5, says: 'Did you mean "play-sound"?' },
  { name: 'filter on a missing field', text: 'level "l" {\n  on "damaged" amount=3 targit="boss" {}\n}\n', code: 'E-FILTER', line: 2, column: 25, says: 'Did you mean "target"?' },
  { name: '@field the event lacks', text: 'level "l" {\n  on "damaged" {\n    despawn "@bye"\n  }\n}\n', code: 'E-FILTER', line: 3, column: 13, says: 'Did you mean "by"?' },
  { name: 'enable of a missing rule', text: 'level "l" {\n  on "damaged" name="hurt" {}\n  on "boss-angry" {\n    enable "hrt"\n  }\n}\n', code: 'E-MISSING-REF', line: 4, column: 5 },
  { name: 'single value as a child node', text: 'prefab "a" {\n  health {\n    hp 3\n  }\n}\n', code: 'E-TYPE', line: 3, column: 5, says: 'write it as a property' },
];

describe('broken files (test 3)', () => {
  it('has at least twenty broken files', () => {
    expect(BROKEN.length).toBeGreaterThanOrEqual(20);
    const codes = new Set(BROKEN.map((b) => b.code));
    for (const code of ['E-SYNTAX', 'E-UNKNOWN-KIND', 'E-UNKNOWN-NODE', 'E-UNKNOWN-PROP', 'E-UNKNOWN-FIELD', 'E-TYPE',
      'E-ARITY', 'E-EXTRA-ARG', 'E-NOT-PROP', 'E-DUPLICATE', 'E-ID', 'E-MISSING-REF', 'E-CYCLE', 'E-UNKNOWN-EVENT',
      'E-UNKNOWN-ACTION', 'E-FILTER'] as ErrorCode[]) {
      expect(codes, code).toContain(code);
    }
  });

  for (const b of BROKEN) {
    it(`${b.name}: ${b.code} at ${b.line}:${b.column}`, () => {
      const result = compileContent(gameLayer({ 'content/broken.kdl': b.text }), [standIns]);
      expect(result.content).toBeUndefined();
      const first = result.errors[0]!;
      expect(formatError(first)).toMatch(new RegExp(`^content/broken\\.kdl:${b.line}:${b.column} ${b.code} `));
      if (b.says !== undefined) expect(first.message).toContain(b.says);
      expect(result.errors).toHaveLength(1);
    });
  }
});

describe('several errors (test 4)', () => {
  it('reports errors from several files in one run', () => {
    const result = compileContent(gameLayer({
      'content/a.kdl': 'prefab "a" {\n  helth\n  health hp="x"\n}\n',
      'content/b.kdl': 'cue "b" bus="nope"\nprefib "c"\n',
    }), [standIns]);
    expect(result.errors.map((e) => `${e.file}:${e.line} ${e.code}`)).toEqual([
      'content/a.kdl:2 E-UNKNOWN-NODE', 'content/a.kdl:3 E-TYPE', 'content/b.kdl:1 E-TYPE', 'content/b.kdl:2 E-UNKNOWN-KIND',
    ]);
  });

  it('stops collecting at fifty', () => {
    const text = Array.from({ length: 80 }, (_, i) => `prefib "p${i}"`).join('\n');
    expect(compileContent(gameLayer({ 'x.kdl': text }), [standIns]).errors).toHaveLength(50);
  });
});

describe('layers (test 11)', () => {
  it('a record in a later layer replaces the earlier record of the same kind and id, whole', () => {
    const result = compileContent([
      { name: 'engine', files: [{ path: 'engine/cues.kdl', text: 'cue "click" bus="interface" spatial=#true\ncue "keep"\n' }] },
      { name: 'game', files: [{ path: 'game/cues.kdl', text: 'cue "click" bus="effects"\n' }] },
    ], [standIns]);
    expect(result.errors).toEqual([]);
    expect(result.content!.kinds['cue']!['click']).toMatchObject({ bus: 'effects', spatial: false });
    expect(result.content!.kinds['cue']!['keep']).toBeDefined();
  });

  it('the same id in two layers is not a duplicate', () => {
    const result = compileContent([
      { name: 'engine', files: [{ path: 'a.kdl', text: 'game title="Engine"' }] },
      { name: 'game', files: [{ path: 'b.kdl', text: 'game title="Crypt"' }] },
    ], [standIns]);
    expect(result.errors).toEqual([]);
    expect(result.content!.kinds['game']!['']).toMatchObject({ title: 'Crypt' });
  });

  it('a later layer\'s language adds to the earlier one, replacing only the texts it names', () => {
    const result = compileContent([
      { name: 'kit', files: [{ path: 'kit/en.kdl', text: 'language "en" {\n  text "action-fire" "Fire"\n  text "action-jump" "Jump"\n}\n' }] },
      { name: 'game', files: [{ path: 'game/en.kdl', text: 'language "en" {\n  text "action-fire" "Cast"\n  text "title" "Crypt"\n}\n' }] },
    ], [standIns]);
    expect(result.errors).toEqual([]);
    expect(result.content!.text['en']).toEqual({ 'action-fire': 'Cast', 'action-jump': 'Jump', title: 'Crypt' });
  });
});

describe('languages', () => {
  it('warns when a second language lacks a text of the default one', () => {
    const result = compileContent(gameLayer({
      'en.kdl': 'language "en" {\n  text "a" "A"\n  text "b" "B"\n}\n',
      'fr.kdl': 'language "fr" {\n  text "a" "À"\n}\n',
    }), [standIns]);
    expect(result.errors).toEqual([]);
    expect(result.warnings.map((w) => w.message)).toEqual([expect.stringContaining('lacks 1 text(s) of "en"')]);
  });
});
