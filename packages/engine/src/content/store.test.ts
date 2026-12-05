import { describe, expect, it } from 'vitest';
import { compileOrThrow, Cue } from './fixtures.ts';

describe('the content store', () => {
  const content = compileOrThrow({
    'game.kdl': 'game title="Store" language="en"',
    'cues.kdl': 'cue "grunt" bus="effects" spatial=#true\ncue "click" bus="interface"',
    'en.kdl': 'language "en" {\n  text "ammo-left" "{count} rounds left"\n  text "hello" "Hello"\n}',
    'fr.kdl': 'language "fr" {\n  text "ammo-left" "{count} balles"\n}',
  });

  it('returns frozen records and lists ids', () => {
    const grunt = content.get(Cue, 'grunt');
    expect(grunt.spatial).toBe(true);
    expect(Object.isFrozen(grunt)).toBe(true);
    expect(Object.isFrozen(grunt.synth)).toBe(true);
    expect(content.get(Cue, 'grunt')).toBe(grunt);
    expect(content.ids(Cue)).toEqual(['click', 'grunt']);
    expect(() => content.get(Cue, 'nope')).toThrow(/no cue "nope".*Known: click, grunt/);
  });

  it('reads game settings', () => {
    expect(content.game.title).toBe('Store');
    expect(content.game.tickRate).toBe(60);
  });

  it('fills texts and falls back to the default language', () => {
    expect(content.text('ammo-left', { count: 3 })).toBe('3 rounds left');
    expect(content.text('ammo-left', { count: 3 }, 'fr')).toBe('3 balles');
    expect(content.text('hello', {}, 'fr')).toBe('Hello');
  });
});
